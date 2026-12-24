#!/usr/bin/env python3
"""Místnosti z programu → `data/zx/rooms.json`.

    ./tools/tracerooms.py && ./tools/dumprooms.py [--dir data/zx]

Co stavba místnosti `$E539` potřebuje (`sources/docs/disasm_notes.md` §4):

- `$8D2E`: 30 ukazatelů na seznamy místností; seznam = trojice (x, y,
  prvek) a kódy `$F5` rám, `$F4` / `$F3` znaky vzhůru nohama a zpět,
  `$DE adr` podmíněný konec, `$FF` konec
- `$8CAA`: 66 ukazatelů na prvky – řetězce pro tiskovou rutinu `$E18F`
- znakové sady, na které řetězce přepínají kódem `$FB`, a tři znaky rámu
  `$8C4D`
- `$8535`: předmět místnosti, 30 × (x, y, předmět) – výchozí stav
- `$E1F5`: barva místnosti při stírání (`$E21B`), 30 bajtů
- **stav v operandech instrukcí** (`operands`): znaková sada `$C131`
  a cíle volání `$E1C3`, `$E1CB` – výchozí hodnoty z programu

Tabulky a seznamy se berou průchodem dat. Řetězce prvků a **znaky, které se
z každé sady opravdu tisknou**, jsou to, co originál při stavbě všech 30
místností (ve všech variantách příznaků a při přechodech) četl –
`build/rooms/reads.json` z `tools/tracerooms.py`; průchod seznamů a řetězců
tu jen kontroluje, že v přečteném nic nechybí. Sprity a tabulka řádků jsou
v `sprites.json`, panel v `panel.json`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

LISTS, ROOMS, ELEMENTS, ELEMENT_COUNT = 0x8D2E, 30, 0x8CAA, 66
OBJECTS, COLOURS, FRAME = 0x8535, 0xE1F5, 0x8C4D
OPERANDS = [('charsetLow', 0xC131), ('charsetHigh', 0xC132),
            ('repeatedCharRoutineLow', 0xE1C3), ('repeatedCharRoutineHigh', 0xE1C4),
            ('charRoutineLow', 0xE1CB), ('charRoutineHigh', 0xE1CC)]
# co patří do sprites.json a panel.json, nebo je stav hry, ne data
ELSEWHERE = [(0x906B, 0xAAEB), (0x826C, 0x82C6), (0x8302, 0x8362), (0xE268, 0xE4B9),
             (0xE5B6, 0xE5C1), (0x89D0, 0x89D2), (0xAAEB, 0xAAF2), (0xF162, 0xF178),
             (0xE538, 0xE539)]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = S.L.memory_image()
    word = lambda a: M[a] | M[a + 1] << 8
    reads = set(json.load(open(os.path.join(S.L.BUILD, 'rooms', 'reads.json'))))
    reads = {a for a in reads if not any(lo <= a < hi for lo, hi in ELSEWHERE)}

    # průchod seznamů: co musí být přečtené
    need, used, flags, rooms = set(), set(), {}, []
    for room in range(ROOMS):
        p = word(LISTS + 2 * room)
        start, items, codes = p, 0, []
        if M[p] == 0xF5:
            codes.append('frame')
            p += 1
        while M[p] != 0xFF:
            if M[p] in (0xF3, 0xF4):
                codes.append('upsideDown' if M[p] == 0xF4 else 'upright')
                p += 1
            elif M[p] == 0xDE:
                flags.setdefault(word(p + 1), []).append(room)
                codes.append('endIfZero $%04X' % word(p + 1))
                p += 3
            else:
                used.add(M[p + 2])
                items += 1
                p += 3
        need.update(range(start, p + 1))
        rooms.append({'room': room, 'list': start, 'items': items, 'codes': codes,
                      'object': list(M[OBJECTS + 3 * room:OBJECTS + 3 * room + 3])})
    for n in sorted(used):
        p = word(ELEMENTS + 2 * n)
        need.update((ELEMENTS + 2 * n, ELEMENTS + 2 * n + 1))
        while M[p] != 0xFF:
            need.add(p)
            code = M[p]
            size = 1 if code < 0x80 else {0xFE: 2, 0xFC: 3, 0xFB: 3}.get(code, 3)
            need.update(range(p, p + size))
            p += size
        need.add(p)
    missing = need - reads
    if missing:
        raise SystemExit('stavba necetla %d bajtu seznamu a prvku, napr. $%04X'
                         % (len(missing), min(missing)))

    whole = [(LISTS, LISTS + 2 * ROOMS, 'roomListPointers'),            # ukazatele na seznamy 30 místností
             (ELEMENTS, ELEMENTS + 2 * ELEMENT_COUNT, 'elementPointers'),  # ukazatele na 66 prvků
             (OBJECTS, OBJECTS + 3 * ROOMS, 'roomObjects'),               # předměty místností: x, y, předmět
             (COLOURS, COLOURS + ROOMS, 'roomColours'),                   # barva místnosti při stírání
             (FRAME, FRAME + 24, 'roomFrameChars')]                       # tři znaky rámu místnosti
    covered = set()
    for lo, hi, _ in whole:
        covered.update(range(lo, hi))
    # zbytek, co stavba čte: seznamy místností a řetězce prvků se znaky,
    # které tisknou; sousední úseky téhož druhu se spojí
    rest = []
    for lo, hi in S.segments(reads - covered):
        kind = 'roomLists' if lo < 0x906B else 'elementStrings'
        if rest and rest[-1][1] == lo and rest[-1][2] == kind:
            rest[-1] = (rest[-1][0], hi, kind)
        else:
            rest.append((lo, hi, kind))
    # úseků jednoho druhu je víc: klíč dostane pořadí (`tools/datakeys.py`)
    parts = list(whole) + rest
    S.data_file(os.path.join(args.dir, 'rooms.json'), parts,
                {'operands': S.values(OPERANDS)})
    print('%d mistnosti, %d pouzitych prvku z %d, priznaky %s'
          % (ROOMS, len(used), ELEMENT_COUNT, ['$%04X' % a for a in sorted(flags)]))


if __name__ == '__main__':
    main()
