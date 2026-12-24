#!/usr/bin/env python3
"""Z programu na kazetě vytáhne obrazovky mimo hru verze ZX → `data/zx/screen.json`.

    ./tools/dumpscreen.py [--dir data/zx]

Co v souboru je (`sources/docs/disasm_notes.md` §2):

- `title`    – text, který titulka `$B2C5` tiskne přes úvodní obrázek:
               řetězec pro tiskovou rutinu `$E18F` (hex, i s řídicími kódy
               a koncovým `$FF`), řádek a sloupec
- `charsets` – znakové sady, na které se řetězce odkazují kódem `$FB adr`:
               adresa → první kód a 8 bajtů na znak (base64). Sada `$C18B`
               je písmo textů (kódy `$20`–`$5F`)

Adresa řetězce a poloha se **čtou z operandů instrukcí** (`LD DE,nn` /
`LD HL,nn` před `CALL $E18F`), ne z hlavy. Úvodní obrázek tu není – je
v `loading.json` (`tools/mktape.py`), titulka ho bere odtud.

Vstupem je obraz paměti po rozpletení (`pyjlib.memory_image()`), bez simulace.
"""
import argparse, base64, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L                                                # noqa: E402

MEM = L.memory_image()
TITLE = 0xB2C5          # titulka
PRINT = 0xE18F          # tisk řetězce
FONT_FIRST, FONT_LAST = 0x20, 0x5F


def word(a):
    return MEM[a] | (MEM[a + 1] << 8)


def expect(a, *opcodes):
    got = tuple(MEM[a + i] for i in range(len(opcodes)))
    if got != opcodes:
        raise SystemExit('$%04X: cekam %s, je %s' % (a, opcodes, got))


def string(a):
    """Řetězec pro `$E18F` od adresy `a` po koncový `$FF`, a znakové sady,
    které volí (`$FB lo hi`). Prochází ho stejně jako rutina."""
    out, sets, i = [], [], a
    while True:
        c = MEM[i]
        out.append(c)
        i += 1
        if c == 0xFF:
            break
        if c < 0x80:
            continue
        n = {0xFE: 1, 0xFC: 2, 0xFB: 2}.get(c, 2)      # ostatní: počet, znak
        if c == 0xFB:
            sets.append(word(i))
        out += MEM[i:i + n]
        i += n
    return bytes(out), sets


def printed(a):
    """`LD DE,poloha` / `LD HL,text` / `CALL $E18F` na adrese `a` → záznam."""
    expect(a, 0x11)
    expect(a + 3, 0x21)
    expect(a + 6, 0xCD, PRINT & 0xFF, PRINT >> 8)
    pos, src = word(a + 1), word(a + 4)
    raw, sets = string(src)
    return {'row': pos >> 8, 'col': pos & 0xFF, 'string': raw.hex()}, sets, src


# klíč sady → adresa, pod kterou ji řetězce volají (`$FB adr`); totéž drží
# aplikace v `ScreenComposer.CHARSETS` (app/zx/screenComposer.js)
CHARSETS = {0xC18B: 'titleFont'}


def charset(address):
    a = address + 8 * FONT_FIRST
    n = 8 * (FONT_LAST - FONT_FIRST + 1)
    return {'key': CHARSETS[address], 'first': FONT_FIRST,
            'glyphs': base64.b64encode(bytes(MEM[a:a + n])).decode('ascii')}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    os.makedirs(args.dir, exist_ok=True)

    # $B2C5: LD SP,0 / LD HL,$64FF / LD DE,$4000 / LD BC,$1B00 / LDIR /
    # LD A,7 / OUT ($FE),A / LD DE,pos / LD HL,text / CALL $E18F
    expect(TITLE + 3, 0x21)
    expect(TITLE + 6, 0x11, 0x00, 0x40, 0x01, 0x00, 0x1B, 0xED, 0xB0, 0x3E)
    expect(TITLE + 16, 0xD3, 0xFE)
    title, sets, source = printed(TITLE + 18)
    title['border'] = MEM[TITLE + 15]
    # sada platná při vstupu do rutiny: operand `LD DE,nn` na $C130
    expect(0xC130, 0x11)
    default = word(0xC131)
    result = {'title': title, 'defaultCharset': default,
              'charsets': [charset(a) for a in sorted(set(sets))]}

    dst = os.path.join(args.dir, 'screen.json')
    with open(dst, 'w') as f:
        json.dump(result, f, indent=1)
        f.write('\n')
    print('titulka: text $%04X na radku %d, sloupci %d, %d B; sady %s'
          % (source, title['row'], title['col'], len(title['string']) // 2,
             ', '.join('$%04X' % a for a in sorted(set(sets)))))
    print('-> %s' % dst)


if __name__ == '__main__':
    main()
