#!/usr/bin/env python3
"""Panel originálu C64 v simulátoru → `build/c64/panel/panel.json`.

    ./tools/c64/tracepanel.py

Rutiny se volají po jedné nad stavem hry na začátku hlavní smyčky
(místnost 1), kód se nezáplatuje – nesené předměty a příznaky se nastaví
zápisem do dat:

- **`$7DF8`**: dva nesené předměty (`$23`, `$24`) – všech 32 × 32 dvojic;
  jména tiskne `$7E5D`, kód `$FA adr` za jménem přidá `FULL` / `EMPTY`
  podle bajtu na adrese (kanystr `$8A77`, laser `$8A72`, kbelík `$8A73`) –
  ty i s příznakem 1
- **`$8ABB`**: tři životy
- **sklenice mléka**: `$192C` prázdná, `$1937` dolití o A (zvuk na hlasu 2),
  `$1997` upití o A – řady volání od prázdné po plnou a zpět

U každého volání celá bitmapa a barvy, zápisy do SID a všechno, co program
zapsal jinam. Čtené adresy → `build/c64/panel/reads.json`.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'panel')
OBJECTS = 32
FLAGS = {8: 0x8A77, 13: 0x8A72, 16: 0x8A73}
LEVEL, FULL = 0x8A78, 0x8A79


def main():
    os.makedirs(OUT, exist_ok=True)
    m = S.at_game()
    reads = set()
    base = m.save()
    cases = []

    def record(kind, inputs, pokes):
        item = {'kind': kind, 'pokes': [list(p) for p in pokes],
                'screen': S.b64(m.screen()), 'sid': [[r, v] for _, r, v in m.sid_log],
                'writes': [[a, v] for a, v in m.writes().items()]}
        item.update(inputs)
        cases.append(item)
        reads.update(m.data_reads() | (m.cpu.reads & set(S.OPERANDS)))

    def case(kind, inputs, pokes, address, a=None):
        m.load(base)
        for adr, v in pokes:
            m.poke(adr, v)
        m.call(address, a=a)
        record(kind, inputs, pokes)

    for first in range(OBJECTS):
        for second in range(OBJECTS):
            case('objects', {'first': first, 'second': second},
                 [(0x23, first), (0x24, second)], 0x7DF8)
    for obj, flag in FLAGS.items():
        for other in (0, 31):
            case('objects', {'first': obj, 'second': other},
                 [(0x23, obj), (0x24, other), (flag, 1)], 0x7DF8)
            case('objects', {'first': other, 'second': obj},
                 [(0x23, other), (0x24, obj), (flag, 1)], 0x7DF8)
    case('lives', {}, [], 0x8ABB)
    # sklenice: řada volání nad jedním stavem
    for amount in (1, 2, 3, 5, 7, 32, 40):
        m.load(base)
        m.poke(LEVEL, 0)
        m.poke(FULL, 0)
        m.call(0x192C)
        record('glassEmpty', {'step': 0, 'amount': amount, 'first': True}, [(LEVEL, 0), (FULL, 0)])
        step = 0
        while not m.peek(FULL) and step < 40:
            m.cpu.writes.clear()
            del m.sid_log[:]
            m.call(0x1937, a=amount)
            step += 1
            record('glassFill', {'step': step, 'amount': amount}, [])
        while m.peek(LEVEL) and step < 90:
            m.cpu.writes.clear()
            del m.sid_log[:]
            m.call(0x1997, a=amount)
            step += 1
            record('glassDrink', {'step': step, 'amount': amount}, [])
    json.dump({'cases': cases}, open(os.path.join(OUT, 'panel.json'), 'w'))
    S.reads_file('panel', reads, S.at_start().mem)
    kinds = {}
    for c in cases:
        kinds[c['kind']] = kinds.get(c['kind'], 0) + 1
    print('%d pripadu %s -> build/c64/panel/panel.json, %d ctenych adres' % (len(cases), kinds, len(reads)))


if __name__ == '__main__':
    main()
