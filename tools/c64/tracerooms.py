#!/usr/bin/env python3
"""Stavba místností originálu C64 v simulátoru → `build/c64/rooms/rooms.json`.

    ./tools/c64/tracerooms.py

Originál běží nad obrazem paměti (`tools/c64/simlib.py`), kód se
nezáplatuje – místnost a příznaky se nastaví zápisem do dat:

- **start hry v místnosti n** (`$4B09`–`$4B3E`, všech 30 místností): na
  `$4B33` (před `JSR $458D`) se přepíše `$1C`; bitmapa a barvy po stavbě
  místnosti (`$4586`) a na začátku hlavní smyčky, registry VIC, ukazatele
  sprajtů a všechno, co program zapsal
- **varianty s příznakem**: seznam místnosti s kódem `$DE adr` končí, je-li
  bajt na adrese 0 – každá taková místnost i s bajtem 1
- **přechod do další místnosti** (akce skriptu `$0EC1`: `$458D`, `$4558`):
  z obrazovky místnosti n do místnosti n + 1; originál nestírá

Vedle toho `build/c64/rooms/reads.json`: adresy, které start četl dřív,
než je zapsal (vstup `tools/c64/dumprooms.py`), a `start.json`: stav stroje
na `$4B09`.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rooms')
ROOMS = 30
ROOM, LISTS_LO, LISTS_HI = 0x1C, 0x1EBE, 0x1EDC
ENTER_CALL, BUILT, ENTER, ROOM_ENTRY = 0x4B33, 0x4586, 0x458D, 0x4558


def flags_of(room):
    """Adresy příznaků `$DE adr` v seznamu místnosti."""
    M = S.L.memory_image()
    p = M[LISTS_LO + room] | M[LISTS_HI + room] << 8
    out = []
    if M[p] == 0xF5:
        p += 1
    while M[p] != 0xFF:
        if M[p] in (0xF3, 0xF4):
            p += 1
        elif M[p] == 0xDE:
            out.append(M[p + 1] | M[p + 2] << 8)
            p += 3
        else:
            p += 3
    return out


def shot(m):
    return {'screen': S.b64(m.screen()), 'sprites': S.b64(m.sprites())}


def writes(m):
    return [[a, v] for a, v in m.writes().items()]


def main():
    os.makedirs(OUT, exist_ok=True)
    first = S.at_start()
    start = S.start_state(first)
    state = bytes(first.mem)
    reads, cases = set(), []
    for room in range(ROOMS):
        variants = [{}] + [{a: 1} for a in flags_of(room)]
        for flags in variants:
            m = S.at_start()
            m.run(stop={ENTER_CALL})
            m.poke(ROOM, room)
            for a, v in flags.items():
                m.poke(a, v)
            m.run(stop={BUILT})
            built = shot(m)
            m.run(stop={S.MAIN_LOOP})
            cases.append({'kind': 'start', 'room': room,
                          'flags': [[a, v] for a, v in flags.items()],
                          'built': built, 'end': shot(m), 'writes': writes(m)})
            reads |= m.data_reads() | (m.cpu.reads & set(S.OPERANDS))
            if flags:
                continue
            nxt = (room + 1) % ROOMS
            m.cpu.writes.clear()
            m.poke(ROOM, nxt)
            m.call(ENTER)
            m.call(ROOM_ENTRY, stop={BUILT})
            built = shot(m)
            m.run(stop={S.CPU.RETURN})
            cases.append({'kind': 'change', 'from': room, 'room': nxt,
                          'built': built, 'end': shot(m), 'writes': writes(m)})
            reads |= m.data_reads() | (m.cpu.reads & set(S.OPERANDS))
        print('mistnost %2d: %d variant' % (room, len(variants)))
    json.dump({'cases': cases}, open(os.path.join(OUT, 'rooms.json'), 'w'))
    json.dump(start, open(os.path.join(OUT, 'start.json'), 'w'))
    changed = S.reads_file('rooms', reads, state)
    print('%d pripadu -> build/c64/rooms/rooms.json, %d ctenych adres, %d z nich jinych nez na kazete'
          % (len(cases), len(reads), len(changed)))
    print(' '.join('$%04X=%02X' % (a, v) for a, v in changed))


if __name__ == '__main__':
    main()
