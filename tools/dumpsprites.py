#!/usr/bin/env python3
"""Sprity a tabulka řádků obrazovky z programu → `data/zx/sprites.json`.

    ./tools/dumpsprites.py [--dir data/zx]

- tabulka `$906B`: 192 adres řádků videopaměti **+ 2** (rutiny od nich
  odečítají a kreslí zprava) – čte ji kresba spritu `$AAF2`, znaku `$C100`
  i panelu
- sprity `$91EB`: 200 fází po 32 B (16 řádků po dvou bajtech), číslo
  spritu = registr A rutiny `$AAF2`; sprite předmětu n je `$50` + n

`state` je výchozí hodnota stavového bajtu, který rutina čte a program ho
nikdy nezapisuje (horní bajt řádku `($AAEC)`).

Počet spritů je dán místem: tabulka končí na `$AAEA`, hned za ní jsou
proměnné rutiny `$AAEB`. Tabulka řádků se ověří proti vzorci adresy řádku.
Vstupem je obraz paměti po rozpletení, bez simulace.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

LINES, SPRITES, END = 0x906B, 0x91EB, 0xAAEB


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = S.L.memory_image()
    for y in range(192):
        want = 0x4000 | (y & 0xC0) << 5 | (y & 7) << 8 | (y & 0x38) << 2
        got = M[LINES + 2 * y] | M[LINES + 2 * y + 1] << 8
        if got != want + 2:
            raise SystemExit('radek %d: tabulka $%04X, cekam $%04X' % (y, got, want + 2))
    count = (END - SPRITES) // 32
    assert SPRITES + 32 * count == END
    S.data_file(os.path.join(args.dir, 'sprites.json'),
                'tabulka řádků a sprity originálu (tools/dumpsprites.py)',
                [(LINES, SPRITES, 'adresy 192 řádků videopaměti + 2'),
                 (SPRITES, END, '%d spritů 16 × 16, 32 B na sprite' % count)],
                {'lines': LINES, 'sprites': SPRITES, 'count': count, 'objectBase': 0x50,
                 # ★ řádek spritu je slovo ($AAEC); horní bajt program nikdy nezapisuje
                 'state': [[0xAAED, M[0xAAED]]]})


if __name__ == '__main__':
    main()
