#!/usr/bin/env python3
"""Stavba místností originálu v simulátoru → `build/rooms/rooms.json`.

    ./tools/tracerooms.py

Rutiny originálu se volají po jedné nad obrazem paměti (`tools/simlib.py`),
kód se nezáplatuje – místnost a příznaky se nastaví zápisem do dat:

- **start hry v místnosti n** (`$B301`–`$B333`, všech 30 místností): na
  `$B321` (před `CALL $E539`) se přepíše `($E538)`; videopaměť po stavbě
  místnosti (`$B324`) a po panelu (`$B336`), a všechno, co program zapsal
- **varianty s příznakem**: seznam místnosti s kódem `$DE adr` končí, je-li
  bajt na adrese 0 – každá taková místnost i s bajtem 1
- **přechod do další místnosti** (`$E21B` stírání, `$E539`, `$E4DF`):
  z obrazovky místnosti n do místnosti n + 1, videopaměť po každém z osmi
  kroků stírání (`$E261`), po stavbě a po panelu

Vedle toho zapíše `build/rooms/reads.json`: adresy dat, která stavba četla
(vstup `tools/dumprooms.py`).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rooms')
ROOMS = 30
ROOM = 0xE538
LISTS = 0x8D2E
START, BUILD_CALL, BUILT, WALLY = 0xB301, 0xB321, 0xB324, 0xB336
WIPE, WIPE_STEP, BUILD, OBJECTS = 0xE21B, 0xE261, 0xE539, 0xE4DF


def flags_of(room):
    """Adresy příznaků `$DE adr` v seznamu místnosti."""
    M = S.L.memory_image()
    p = M[LISTS + 2 * room] | M[LISTS + 2 * room + 1] << 8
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


def start(room, flags):
    sim, mem = S.machine()
    shots = {}

    def before_build(sim, mem):
        mem.poke(ROOM, room)
        for a, v in flags.items():
            mem.poke(a, v)

    def built(sim, mem):
        shots['room'] = S.b64(mem.screen())

    S.call(sim, mem, START, stops={BUILD_CALL: before_build, BUILT: built}, until=WALLY)
    return sim, mem, shots


def writes(mem):
    return [[a, v] for a, v in S.writes(mem).items()]


def main():
    os.makedirs(OUT, exist_ok=True)
    reads = set()
    cases = []
    for room in range(ROOMS):
        variants = [{}] + [{a: 1} for a in flags_of(room)]
        for flags in variants:
            sim, mem, shots = start(room, flags)
            cases.append({'kind': 'start', 'room': room,
                          'flags': [[a, v] for a, v in flags.items()],
                          'roomScreen': shots['room'], 'screen': S.b64(mem.screen()),
                          'writes': writes(mem)})
            reads |= mem.data_reads()
            if flags:
                continue
            # přechod do další místnosti z téhle obrazovky
            nxt = (room + 1) % ROOMS
            mem.written.clear()
            mem.poke(ROOM, nxt)
            steps = []
            S.call(sim, mem, WIPE, stops={WIPE_STEP: lambda s, m: steps.append(S.b64(m.screen()))})
            S.call(sim, mem, BUILD)
            built = S.b64(mem.screen())
            S.call(sim, mem, OBJECTS)
            cases.append({'kind': 'change', 'from': room, 'room': nxt,
                          'wipe': steps, 'roomScreen': built, 'screen': S.b64(mem.screen()),
                          'writes': writes(mem)})
            reads |= mem.data_reads()
        print('mistnost %2d: %d variant' % (room, len(variants)))
    json.dump({'cases': cases}, open(os.path.join(OUT, 'rooms.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    print('%d pripadu -> build/rooms/rooms.json, %d ctenych adres -> reads.json'
          % (len(cases), len(reads)))


if __name__ == '__main__':
    main()
