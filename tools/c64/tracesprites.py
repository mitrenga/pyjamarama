#!/usr/bin/env python3
"""Sprity originálu C64 v simulátoru → `build/c64/sprites/sprites.json`.

    ./tools/c64/tracesprites.py

Rutiny se volají po jedné nad stavem hry na začátku hlavní smyčky
(místnost 1), kód se nezáplatuje:

- **`$542D`**: kopie tvaru 16 × 16 (`$2397` + 32·n) do bloku sprajtu –
  všech 205 tvarů, bloky hry (9, `$13`–`$16`) a ostatní po řadě; celá
  oblast bloků `$C000`–`$CBFF`
- **`$57B8`**: tvar 16 × 16 rovnou do bitmapy (panel) – všech 205 tvarů na
  měnících se místech; celá bitmapa a barvy
- **`$3DF6`**, **`$3E46`**: poloha sprajtu – osm sprajtů × všech 256
  vodorovných poloh (tabulky `$3E80` / `$3F83`, devátý bit v `$D010`);
  registry VIC
- **`$42E4`**: Wally (sprajty 5 a 6) – všechny fáze `$12`, oba směry
  skoku `$8A81`, obě dvojice bloků `$4349`, polohy po obrazovce

U každého volání i všechno, co program zapsal jinam. Čtené adresy jdou do
`build/c64/sprites/reads.json` (vstup `tools/c64/dumpsprites.py`).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sprites')
SHAPES = 205
BLOCKS = (0xC000, 0xCC00)
GAME_BLOCKS = (9, 0x13, 0x14, 0x15, 0x16)


def main():
    os.makedirs(OUT, exist_ok=True)
    m = S.at_game()
    reads = set()
    base = m.save()
    cases = []

    def case(kind, inputs, pokes, address, a=None, x=None, y=None, want=()):
        m.load(base)
        for adr, v in pokes:
            m.poke(adr, v)
        m.call(address, a=a, x=x, y=y)
        item = {'kind': kind, 'pokes': [list(p) for p in pokes], 'a': a, 'x': x, 'y': y,
                'registers': [m.cpu.a, m.cpu.x, m.cpu.y],
                'writes': [[adr, v] for adr, v in m.writes().items()
                           if not BLOCKS[0] <= adr < BLOCKS[1]],
                'sprites': S.b64(m.sprites())}
        item.update(inputs)
        if 'blocks' in want:
            item['blocks'] = S.b64(m.peek(BLOCKS[0], BLOCKS[1] - BLOCKS[0]))
        if 'screen' in want:
            item['screen'] = S.b64(m.screen())
        cases.append(item)
        reads.update(m.data_reads() | (m.cpu.reads & set(S.OPERANDS)))

    for n in range(SHAPES):
        block = GAME_BLOCKS[n % 5] if n % 3 else n % 48
        case('copy', {'shape': n, 'block': block}, [], 0x542D, a=n, x=block, y=n & 0xFF, want=('blocks',))
    for n in range(SHAPES):
        col, row = (n * 7) % 39, (n * 5) % 24
        case('draw', {'shape': n, 'col': col, 'row': row}, [], 0x57B8, a=n, x=col, y=row, want=('screen',))
    for sprite in range(8):
        for x in range(256):
            y = (x * 3 + sprite * 17) & 0xFF
            # devátý bit polohy před voláním střídavě nastavený
            m.load(base)
            m.vic[0x10] = 0xFF if x & 1 else 0x00
            m.call(0x3DF6, a=sprite, x=x, y=y)
            cases.append({'kind': 'position', 'sprite': sprite, 'px': x, 'py': y,
                          'msb': 0xFF if x & 1 else 0x00,
                          'registers': [m.cpu.a, m.cpu.x, m.cpu.y],
                          'writes': [[adr, v] for adr, v in m.writes().items()],
                          'sprites': S.b64(m.sprites())})
            reads.update(m.data_reads())
            m.load(base)
            m.vic[0x10] = 0xFF if x & 1 else 0x00
            m.call(0x3E46, a=sprite, x=x, y=y)
            cases.append({'kind': 'position2', 'sprite': sprite, 'px': x, 'py': y,
                          'msb': 0xFF if x & 1 else 0x00,
                          'registers': [m.cpu.a, m.cpu.x, m.cpu.y],
                          'writes': [[adr, v] for adr, v in m.writes().items()],
                          'sprites': S.b64(m.sprites())})
            reads.update(m.data_reads())
    for phase in range(32):
        for jump in (0, 1):
            for blocks in (0x13, 0x15):
                x, y = (phase * 37 + jump * 11) & 0xFF, 0x30 + (phase * 5) % 0x70
                case('wally', {'phase': phase, 'jump': jump, 'pair': blocks, 'px': x, 'py': y},
                     [(0x12, phase), (0x8A81, jump), (0x4349, blocks), (0x13, x), (0x14, y)],
                     0x42E4, x=phase, want=('blocks',))
    json.dump({'cases': cases}, open(os.path.join(OUT, 'sprites.json'), 'w'))
    changed = S.reads_file('sprites', reads, S.at_start().mem)
    kinds = {}
    for c in cases:
        kinds[c['kind']] = kinds.get(c['kind'], 0) + 1
    print('%d pripadu %s -> build/c64/sprites/sprites.json, %d ctenych adres' % (len(cases), kinds, len(reads)))


if __name__ == '__main__':
    main()
