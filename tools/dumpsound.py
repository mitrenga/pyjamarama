#!/usr/bin/env python3
"""Data zvuku z programu → `data/zx/sound.json` (M6).

    ./tools/dumpsound.py [--dir data/zx]

- **šum `$AFE2`** vložené hry bere délky pulzů z bajtů programu
  `$8000`–`$9C31` (ukazatel `($AFE0)` jde po 50 bajtech od `$8000`, na
  `$80xx` se vrací, až když volání skončí ve stránce `$9C`). Většinu těch
  bajtů hra má – jsou to data ostatních souborů `data/zx/` a její stav.
  Tady je zbytek:
  - `segments`: **data**, která hra sama nečte dřív, než je zapíše
    (výchozí hodnoty proměnných a nepoužitá místa) – úseky paměti jako
    v ostatních souborech
  - `filler`: úseky, kde jsou **instrukce programu** – jen adresy, bajty
    žádné (v datech program není, `data/README.md`). Remake tam má
    vlastní výplň (`GameRules.fillNoise`), nástrojům bajty originálu dodá
    `tools/matchsound.mjs` z obrazu paměti
- **úvodní melodie `$F678`** (`tune`): noty `$F6F7` (délka, tón; délka 0 =
  konec) a tabulka tónů `$F7AD` (čtyři bajty na tón: půlperioda a počet vln
  na jednotku délky; tón 0 = pomlka), jen po poslední použitý tón

Vstupem je obraz paměti po rozpletení a ostatní soubory `data/zx/`, bez
simulace – pouští se po `tools/dumpgame.py`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

NOISE, NOISE_END = 0x8000, 0x9C32
NOTES, TABLE = 0xF6F7, 0xF7AD
OTHERS = ('rooms', 'sprites', 'panel', 'game')


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = S.L.memory_image()
    code = S.code_bytes()
    covered = set()
    for name in OTHERS:
        for segment in json.load(open(os.path.join(args.dir, name + '.json')))['segments']:
            covered.update(range(segment['address'], segment['address'] + segment['length']))
    rest = [a for a in range(NOISE, NOISE_END) if a not in covered]
    data = S.segments(a for a in rest if a not in code)
    filler = S.segments(a for a in rest if a in code)

    # melodie: noty po dvojicích do délky 0, tabulka po nejvyšší použitý tón
    end, top = NOTES, 0
    while M[end]:
        top = max(top, M[end + 1])
        end += 2
    end += 1
    table_end = TABLE + 4 * (top + 1)
    assert end <= TABLE and not any(a in code for a in range(NOTES, table_end))
    notes = (end - 1 - NOTES) // 2

    S.data_file(os.path.join(args.dir, 'sound.json'),
                'Zvuk hry (M6): bajty $8000-$9C31, ze kterých šum $AFE2 bere délky pulzů a které '
                'ostatní soubory data/zx/ nemají (segments = data; filler = úseky instrukcí programu, '
                'jen adresy), a úvodní melodie $F678 (tune). tools/dumpsound.py',
                [(lo, hi, 'šum $AFE2: data, která hra nečte') for lo, hi in data],
                {'noise': {'address': NOISE, 'end': NOISE_END, 'step': 0x32},
                 'filler': [[lo, hi] for lo, hi in filler],
                 'tune': {'notes': {'address': NOTES, 'count': notes, 'bytes': S.b64(M[NOTES:end])},
                          'table': {'address': TABLE, 'count': top + 1, 'bytes': S.b64(M[TABLE:table_end])}}})
    print('šum: %d B dat v %d úsecích, %d B instrukcí v %d úsecích (bez bajtů), ostatní soubory %d B'
          % (sum(hi - lo for lo, hi in data), len(data), sum(hi - lo for lo, hi in filler), len(filler),
             NOISE_END - NOISE - len(rest)))
    print('melodie: %d not, %d tónů' % (notes, top + 1))


if __name__ == '__main__':
    main()
