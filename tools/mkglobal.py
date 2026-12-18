#!/usr/bin/env python3
"""Výchozí stav hry z programu → `data/global.json`.

    ./tools/mkglobal.py [data/global.json]

Vstupem je obraz paměti po rozpletení (`pyjlib.memory_image()`), bez
simulace. Co se bere ze startu hry `$B2FB` (`sources/docs/disasm_notes.md`):

- `lives` – **operand** `LD A,$03` na `$AB6A` → `($AB55)`, počet životů
- `room`  – operand `LD A,$01` na `$B301` → `($E538)`, startovní místnost
- `x`, `y` – operand `LD HL,$9858` na `$B336` → `($AB7A)`, poloha Wallyho
- `border` – `XOR A` / `OUT ($FE),A` na `$B2FB`, rámeček hry

Nic se neopisuje z popisů. `global.json` je společný všem verzím hry
(R-065): je to stav verze ZX, podle které se dělá.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L                                                # noqa: E402

MEM = L.memory_image()
LIVES, START, ROOM, POSITION = 0xAB6A, 0xB2FB, 0xB301, 0xB336


def expect(a, *opcodes):
    got = tuple(MEM[a + i] for i in range(len(opcodes)))
    if got != opcodes:
        raise SystemExit('$%04X: cekam %s, je %s' % (a, opcodes, got))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('dst', nargs='?', default=os.path.join(L.ROOT, 'data', 'global.json'))
    args = ap.parse_args()
    expect(LIVES, 0x3E)                         # LD A,n
    expect(LIVES + 2, 0x32, 0x55, 0xAB)         # LD ($AB55),A
    expect(START, 0xAF, 0xD3, 0xFE)             # XOR A / OUT ($FE),A
    expect(ROOM, 0x3E)
    expect(ROOM + 2, 0x32, 0x38, 0xE5)          # LD ($E538),A
    expect(POSITION, 0x21)                      # LD HL,nn
    expect(POSITION + 3, 0x22, 0x7A, 0xAB)      # LD ($AB7A),HL
    result = {
        'note': 'výchozí stav hry ze startu $B2FB (tools/mkglobal.py)',
        'lives': MEM[LIVES + 1],
        'room': MEM[ROOM + 1],
        'x': MEM[POSITION + 1],
        'y': MEM[POSITION + 2],
        'border': 0,
    }
    with open(args.dst, 'w') as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('lives %d, room %d, x $%02X, y $%02X -> %s'
          % (result['lives'], result['room'], result['x'], result['y'], args.dst))


if __name__ == '__main__':
    main()
