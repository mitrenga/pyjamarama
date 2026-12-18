#!/usr/bin/env python3
"""Panel originálu v simulátoru → `build/panel/panel.json`.

    ./tools/tracepanel.py

Rutiny panelu se volají nad obrazem paměti (`tools/simlib.py`) z obrazovky
po startu hry (`$B301`–`$B333`); stav se nastaví zápisem do dat:

- **nesené předměty** `$E4DF`: všech 32 × 32 dvojic v kapsách `($89D0)`,
  `($89D1)`
- **nádoby** (`FULL` / `EMPTY` za jménem): předměty `$08`, `$0D`, `$10`
  a jeden obyčejný ve všech dvojicích a ve všech osmi kombinacích příznaků
  `($F164)`, `($F165)`, `($F169)`
- **životy**: `$AB6A` (tři) a `$AB56` pro `($AB55)` = 1 až 3 (postavička
  se kreslí XOR – nakreslí se, nebo zmizí)
- **sklenice mléka** `$83C2` přes vymazané místo
- **text panelu** `$826C` rutinou `$E18F` na prázdnou obrazovku

Zaznamená se celá videopaměť po volání a co rutina zapsala jinam.
"""
import itertools, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'panel')
START, WALLY = 0xB301, 0xB336
OBJECTS, LIFE, LIVES, GLASS, PRINT, CLEAR = 0xE4DF, 0xAB56, 0xAB6A, 0x83C2, 0xE18F, 0xAFA0
POCKETS, FLAGS, LIVES_AT, TEXT = 0x89D0, (0xF164, 0xF165, 0xF169), 0xAB55, 0x826C
VESSELS = (0x08, 0x0D, 0x10, 0x03)


def started():
    sim, mem = S.machine()
    S.call(sim, mem, START, until=WALLY)
    mem.written.clear()
    return sim, mem


def record(kind, mem, **extra):
    out = {'kind': kind, 'screen': S.b64(mem.screen()),
           'writes': [[a, v] for a, v in S.writes(mem).items()]}
    out.update(extra)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    cases = []
    sim, mem = started()
    base = bytes(mem)
    pairs = [(a, b, (0, 0, 0)) for a in range(32) for b in range(32)]
    pairs += [(a, b, f) for a in VESSELS for b in VESSELS
              for f in itertools.product((0, 1), repeat=3) if any(f)]
    for a, b, flags in pairs:
        mem[:] = base
        mem.written.clear()
        mem.poke(POCKETS, a)
        mem.poke(POCKETS + 1, b)
        for address, value in zip(FLAGS, flags):
            mem.poke(address, value)
        S.call(sim, mem, OBJECTS)
        cases.append(record('objects', mem, pockets=[a, b],
                            flags=[[address, value] for address, value in zip(FLAGS, flags)]))
    # životy: postavičky po jedné pryč a zase zpátky
    mem[:] = base
    for lives in (3, 2, 1, 1, 2, 3):
        mem.written.clear()
        mem.poke(LIVES_AT, lives)
        S.call(sim, mem, LIFE)
        cases.append(record('life', mem, lives=lives))
    mem.written.clear()
    S.call(sim, mem, LIVES)
    cases.append(record('lives', mem))
    # sklenice přes vymazané místo
    mem[:] = base
    for i in range(0x4000, 0x5800):
        mem.poke(i, 0)
    mem.written.clear()
    S.call(sim, mem, GLASS)
    cases.append(record('glass', mem))
    # text panelu na prázdnou obrazovku
    mem[:] = base
    mem.written.clear()
    S.call(sim, mem, CLEAR)
    S.call(sim, mem, PRINT, {'HL': TEXT, 'DE': 0x0001})
    cases.append(record('text', mem))
    json.dump({'base': S.b64(base[0x4000:0x5B00]), 'cases': cases},
              open(os.path.join(OUT, 'panel.json'), 'w'))
    print('%d pripadu -> build/panel/panel.json' % len(cases))


if __name__ == '__main__':
    main()
