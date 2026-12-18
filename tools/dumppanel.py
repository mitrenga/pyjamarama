#!/usr/bin/env python3
"""Panel hry z programu → `data/zx/panel.json`.

    ./tools/dumppanel.py [--dir data/zx]

- text panelu `$826C` (řetězec pro `$E18F`: `LIFE`, `SNOOZE ENERGY`, mazání
  místa pro jména) – adresa z operandu `LD HL,nn` na `$B324`
- plná sklenice mléka `$8302`: 32 řádků po třech bajtech (`$83C2`)
- jména 32 předmětů: ukazatele `$E479` a řetězce pro `$E5C1` (konec `$FF`,
  `$FF $FA` = nádoba, za jménem `FULL` / `EMPTY`)
- `FULL` a `EMPTY` na `$E5B6` a `$E5BB`
- písmo textů `$C18B`, znaky `$1F`–`$5F` (`$1F` je mazací znak textu panelu)

Úseky se počítají průchodem dat (ukazatele, konce řetězců), ne z hlavy.
Vstupem je obraz paměti po rozpletení, bez simulace.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

TEXT_LOAD, GLASS, NAMES, OBJECTS, WORDS = 0xB324, 0x8302, 0xE479, 32, 0xE5B6
FONT, FONT_FIRST, FONT_LAST = 0xC18B, 0x1F, 0x5F


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    M = S.L.memory_image()
    assert M[TEXT_LOAD] == 0x21, 'LD HL,nn na $B324'
    text = M[TEXT_LOAD + 1] | M[TEXT_LOAD + 2] << 8
    end = text
    while M[end] != 0xFF:
        # ★ kódy $FE a, $FC dx dy, $FB lo hi, jiný kód >= $80: počet a znak
        code = M[end]
        end += 1 if code < 0x80 else {0xFE: 2, 0xFC: 3, 0xFB: 3}.get(code, 3)
    end += 1
    names, vessels, lo, hi = [], [], 0xFFFF, 0
    for n in range(OBJECTS):
        p = M[NAMES + 2 * n] | M[NAMES + 2 * n + 1] << 8
        q, name = p, ''
        while M[q] != 0xFF:
            if M[q] == 0xFC:
                q += 3
                name += ' '
            else:
                name += chr(M[q])
                q += 1
        q += 1
        if M[q] == 0xFA:
            vessels.append(n)
            q += 1
        names.append(name)
        lo, hi = min(lo, p), max(hi, q)
    assert hi <= NAMES, 'jmena lezi pred tabulkou ukazatelu'
    words_end = WORDS
    for _ in range(2):
        while M[words_end] != 0xFF:
            words_end += 1
        words_end += 1
    S.data_file(os.path.join(args.dir, 'panel.json'),
                'panel hry: text, sklenice mléka, jména předmětů (tools/dumppanel.py)',
                [(text, end, 'text panelu pro $E18F'),
                 (GLASS, GLASS + 96, 'plná sklenice mléka, 32 řádků po 3 B'),
                 (lo, hi, 'jména 32 předmětů pro $E5C1'),
                 (NAMES, NAMES + 2 * OBJECTS, 'ukazatele na jména předmětů'),
                 (WORDS, words_end, 'FULL, EMPTY'),
                 (FONT + 8 * FONT_FIRST, FONT + 8 * (FONT_LAST + 1), 'písmo textů, znaky $1F–$5F')],
                {'text': text, 'glass': GLASS, 'names': NAMES, 'font': FONT, 'objects': names,
                 'vessels': vessels})
    print('nadoby:', vessels, [names[n] for n in vessels])


if __name__ == '__main__':
    main()
