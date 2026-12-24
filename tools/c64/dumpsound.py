#!/usr/bin/env python3
"""Data zvuku verze C64 z programu → `data/c64/sound.json` (C64-M6).

    ./tools/c64/dumpsound.py [--dir data/c64]

**Hudba úvodu** (`tune`), kterou hraje obsluha IRQ `$0AB4`:

- `frequencies`: tabulka kmitočtů SID – dolní bajty `$0B82` a hned za nimi
  horní `$0BA5`, 35 not (nota 0 = kmitočet 0, pomlka)
- `tracks`: tři seznamy dvojic nota – délka v přerušeních (`$0BC8` hlas 1,
  `$0BE9` hlas 2, `$0CCA` hlas 3), každý včetně koncového `$FF`
- `period`: cyklů mezi dvěma přerušeními – časovač A CIA 1 má v záchytném
  registru `$4025` (16 421, hodnota KERNALu pro PAL) a podteče jednou za
  16 422 cyklů (★ změřeno ve VICE: `tools/c64/tracesound.py --vice`)

Efekty hry v datech nejsou: jsou to konstanty v instrukcích (`LDA #` /
`STA $D4xx`) a převod je má v kódu (`app/c64/gameLogic.js`, `gameRules.js`).

Vstupem je obraz paměti po rozpletení, bez simulace.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

LOW, HIGH = 0x0B82, 0x0BA5
TRACKS = (0x0BC8, 0x0BE9, 0x0CCA)
END = 0x0D47


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'c64'))
    args = ap.parse_args()
    M = S.L.memory_image()
    code = S.code_bytes()
    notes = HIGH - LOW
    assert HIGH + notes == TRACKS[0]
    tracks, top = [], 0
    for n, start in enumerate(TRACKS):
        end = start
        while M[end] != 0xFF:
            # ★ `$FE` (bajt pro řídicí registr hlasu) žádný seznam nemá
            assert M[end] != 0xFE
            top = max(top, M[end])
            end += 2
        end += 1
        assert end == (TRACKS[n + 1] if n < 2 else END), hex(end)
        tracks.append({'key': 'tuneTrack%d' % (n + 1), 'notes': (end - 1 - start) // 2,
                       'ticks': sum(M[a] for a in range(start + 1, end - 1, 2)),
                       'bytes': S.b64(M[start:end])})
    assert top < notes
    assert not any(a in code for a in range(LOW, END))
    # hudba úvodu, kterou hraje obsluha IRQ $0AB4: tabulka kmitočtů $0B82 /
    # $0BA5 a tři seznamy not (jejich adresy drží `TitleTune.MEMORY`); efekty
    # hry jsou konstanty v kódu
    S.TUNE_MEMORY.check([('tuneTrack%d' % (n + 1), start) for n, start in enumerate(TRACKS)])
    result = {'tune': {'period': S.TIMER_A + 1,
                       'frequencies': {'count': notes, 'bytes': S.b64(M[LOW:LOW + 2 * notes])},
                       'tracks': tracks}}
    path = os.path.join(args.dir, 'sound.json')
    with open(path, 'w') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('hudba: %d not v tabulce, hlasy %s not, %s přerušení; %d B -> %s'
          % (notes, ' / '.join(str(t['notes']) for t in tracks), ' / '.join(str(t['ticks']) for t in tracks),
             END - LOW, os.path.relpath(path, S.L.ROOT)))


if __name__ == '__main__':
    main()
