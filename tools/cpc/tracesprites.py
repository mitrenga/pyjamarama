#!/usr/bin/env python3
"""Sprity a znaky originálu CPC v simulátoru → `build/cpc/sprites/sprites.json`.

    ./tools/cpc/tracerooms.py && ./tools/cpc/tracepanel.py && ./tools/cpc/tracesprites.py

Rutiny se volají po jedné nad stavem hry před kreslením Wallyho (`$341C`,
místnost 1 – kreslí se XOR přes to, co na obrazovce je), kód se nezáplatuje:

- **`$213F`**: sprite 16 řádků – všech 131 tvarů (`$737C` + 32·n) na sudém
  i lichém x, s šířkou 6 i 8 bajtů (operandy `$2186`, `$21C6`), v pěti
  maskách barvy (`$21E9`), na měnících se místech; každý čtvrtý tvar
  i s oběma operandy různými
- **`$5E5D`**, **`$5C68`**: znak 8 × 8 a znak vzhůru nohama – každý znak
  každé sady, který se při stavbě místností a panelu opravdu tiskne
  (`build/cpc/rooms/reads.json`, `build/cpc/panel/reads.json`), oběma
  rutinami, na sudém i lichém x, v měnících se barvách

U každého volání celá videopaměť a všechno, co program zapsal jinam. Čtené
adresy → `build/cpc/sprites/reads.json`.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

SHAPES = 131
MASKS = (0x82, 0x88, 0x20, 0xA8, 0x08)
X, Y, MASK, WIDTHS = 0x5C23, 0x5C24, 0x21E9, (0x2186, 0x21C6)
FONT = 0x5E79


def main():
    rec = S.Recorder(S.at_loop)
    for n in range(SHAPES):
        for k, (odd, width) in enumerate(((0, 6), (1, 6), (0, 8), (1, 8))):
            x = ((n * 7 + k * 31) % 70) * 2 + odd
            y = (n * 13 + k * 47) % 184
            mask = MASKS[(n + k) % len(MASKS)]
            rec.case('sprite', {'shape': n, 'x': x, 'y': y, 'mask': mask, 'width': width},
                     [(X, x), (Y, y), (MASK, mask), (WIDTHS[0], width), (WIDTHS[1], width)],
                     0x213F, regs={'A': 0x4C + n})
    # šířka v obou operandech různá: sudé x čte `$2186`, liché `$21C6`
    for n in range(0, SHAPES, 4):
        for k, (odd, even_width, odd_width) in enumerate(((0, 6, 8), (1, 6, 8), (0, 8, 6), (1, 8, 6))):
            x = ((n * 5 + k * 23) % 70) * 2 + odd
            y = (n * 11 + k * 41) % 184
            rec.case('sprite', {'shape': n, 'x': x, 'y': y, 'mask': 0x82, 'width': [even_width, odd_width]},
                     [(X, x), (Y, y), (MASK, 0x82), (WIDTHS[0], even_width), (WIDTHS[1], odd_width)],
                     0x213F, regs={'A': 0x4C + n})
    chars = set()
    for name in ('rooms', 'panel'):
        for routine, font, code in json.load(open(os.path.join(S.L.BUILD, name, 'reads.json')))['chars']:
            chars.add((font, code))
    for i, (font, code) in enumerate(sorted(chars)):
        for k, routine in enumerate(S.CHAR_ROUTINES):
            for odd in (0, 1):
                x = ((i * 5 + k * 17 + odd * 9) % 76) * 2 + odd
                # `$5C68` kreslí na řádek `$E0` − y
                y = 0x30 + (i * 11 + k * 3 + odd * 7) % 0x80
                c = MASKS[(i + k + odd) % len(MASKS)]
                rec.case('char', {'routine': routine, 'font': font, 'code': code, 'x': x, 'y': y, 'c': c},
                         [(FONT, font & 255), (FONT + 1, font >> 8)], routine,
                         regs={'A': code, 'C': c, 'D': y, 'E': x})
    rec.save('sprites')


if __name__ == '__main__':
    main()
