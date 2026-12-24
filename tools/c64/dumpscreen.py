#!/usr/bin/env python3
"""Data obrazovek mimo hru verze C64 → `data/c64/screen.json`.

    tools/c64/tracescreen.py && tools/c64/dumpscreen.py

Úseky paměti originálu, nad kterými běží převod `app/c64/screenComposer.js`:
tabulky adres (ověřené vzorcem), písmo, úvodní obrázek, texty úvodu a menu
ovládání, jména kláves. Čísla úvodu (rámeček, barva výplně, kde je text,
odkud a kam se kopíruje obrázek) se čtou **z operandů** `$5076` a `$4B5C`.
Nástroj zkontroluje, že úseky pokrývají všechno, co kreslení obrazovek
četlo (`build/c64/screen/reads.json`) – kromě hudby z přerušení (M6)
a sprajtů, které si start programu chystá (`data/c64/sprites.json`, M2).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
L = S.L

PARTS = [
    (0x4235, 0x423C, 'controls'),  # ovládání: joystick (1) / klávesy (0), řada a sloupec kláves vlevo, vpravo, skok
    (0x495E, 0x4975, 'introText'),  # text úvodu `PRESS A KEY FOR MENU`
    (0x521F, 0x525F, 'keyNames'),  # jména kláves: znak pro řadu × 8 + sloupec matice
    (0x525F, 0x5312, 'menuTexts'),  # texty menu ovládání a předefinování kláves
    (0x5647, 0x5677, 'spriteBlockHigh'),  # vyšší bajty adres 48 bloků sprajtů ($C000 + 64 n)
    (0x5677, 0x56A7, 'spriteBlockLow'),  # nižší bajty: bloky sprajtů i řádky bitmapy (64 n = 320 n mod 256)
    (0x56A7, 0x56C0, 'bitmapLineHigh'),  # vyšší bajty adres 25 řádků bitmapy ($E000 + 320 n)
    (0x56C0, 0x5710, 'columnTimes8'),  # sloupec × 8: 40 nižších a 40 vyšších bajtů
    (0x5710, 0x5742, 'colourLineTable'),  # adresy 25 řádků matice barev ($CC00 + 40 n): nižší a vyšší bajty
    (0x5AAE, 0x5DAE, 'font'),  # písmo 8 × 8, znaky $00–$5F
    (0x8F67, 0x9267, 'titleColours'),  # úvodní obrázek: barvy 24 × 32 buněk
    (0x9267, 0xAA67, 'titleBitmap'),  # úvodní obrázek: bitmapa 24 řádků po 256 bajtech (32 buněk × 8)
]
# co obrazovky čtou a tady není
ELSEWHERE = [(0x0000, 0x0100, 'nulová stránka'), (0x0B82, 0x0D47, 'hudba z přerušení (M6)'),
             (0x2397, 0x3D37, 'sprity (M2)')]


def tables_by_formula(m):
    """Tabulky adres proti vzorci – nesedí-li, není to ta tabulka."""
    bad = []
    for n in range(48):
        a = 0xC000 + 64 * n
        if (m[0x5647 + n], m[0x5677 + n]) != (a >> 8, a & 255):
            bad.append('blok %d' % n)
    for n in range(25):
        a = 0xE000 + 320 * n
        if (m[0x56A7 + n], m[0x5677 + n]) != (a >> 8, a & 255):
            bad.append('řádek bitmapy %d' % n)
        a = 0xCC00 + 40 * n
        if (m[0x5729 + n], m[0x5710 + n]) != (a >> 8, a & 255):
            bad.append('řádek matice %d' % n)
    for n in range(40):
        if (m[0x56E8 + n], m[0x56C0 + n]) != ((8 * n) >> 8, (8 * n) & 255):
            bad.append('sloupec %d' % n)
    if bad:
        raise SystemExit('tabulky adres nesedí na vzorec: %s' % ', '.join(bad))


def title_numbers(m):
    e = L._expect
    border, = e(m, 0x507B, [0xA9, None, 0x8D, 0x20, 0xD0], 'LDA #: STA $D020')
    fill, = e(m, 0x5080, [0xA9, None, 0x85, 0x5D, 0x20, 0xC1, 0x41, 0x20, 0x5C, 0x4B], 'LDA #: STA $5D: JSR $41C1: JSR $4B5C')
    col, row, lo, hi = e(m, 0x508A, [0xA2, None, 0xA0, None, 0xA9, None, 0x85, 0x0B, 0xA9, None, 0x85, 0x0C,
                                     0x20, 0xB5, 0x3D], 'LDX #: LDY #: text: JSR $3DB5')
    c = e(m, 0x4B5C, [0xA9, None, 0x85, 0x02, 0xA9, None, 0x85, 0x03, 0xA9, None, 0x85, 0x25, 0xA9, None,
                      0x85, 0x26, 0xA2, None], 'barvy obrázku')
    b = e(m, 0x4B96, [0xA9, None, 0x85, 0x02, 0xA9, None, 0x85, 0x03, 0xA9, None, 0x85, 0x25, 0xA9, None,
                      0x85, 0x26, 0xA2, None], 'bitmapa obrázku')
    text = lo | hi << 8
    end = m.index(0xFF, text)
    return {'border': border, 'fill': fill, 'col': col, 'row': row, 'text': text,
            'string': bytes(m[text:end]).hex(),
            'colors': {'from': c[0] | c[1] << 8, 'to': c[2] | c[3] << 8, 'rows': c[4], 'cols': 32},
            'bitmap': {'from': b[0] | b[1] << 8, 'to': b[2] | b[3] << 8, 'rows': b[4], 'bytes': 256}}


def main():
    m = L.memory_image()
    tables_by_formula(m)
    reads = json.load(open(os.path.join(L.BUILD, 'screen', 'reads.json')))
    covered = [(a, b) for a, b, _ in PARTS] + [(a, b) for a, b, _ in ELSEWHERE]
    missing = [a for a in reads if not any(lo <= a < hi for lo, hi in covered)]
    if missing:
        raise SystemExit('kreslení četlo adresy mimo úseky: %s'
                         % ', '.join('$%04X-$%04X' % (a, b - 1) for a, b in S.segments(missing)))
    S.data_file(os.path.join(L.DATA, 'screen.json'),
                PARTS, extra={'title': title_numbers(m),
                              'menu': {'text': 0x525F, 'col': 3, 'row': 3,
                                       'define': [{'text': 0x52CC, 'row': 6}, {'text': 0x52E3, 'row': 11},
                                                  {'text': 0x52FB, 'row': 16}]}},
                table=S.SCREEN_MEMORY)


if __name__ == '__main__':
    main()
