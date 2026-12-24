#!/usr/bin/env python3
"""Data obrazovek mimo hru z kazety CPC → `data/cpc/screen.json`.

    ./tools/cpc/tracescreen.py && ./tools/cpc/dumpscreen.py [--dir data/cpc]

Úseky paměti originálu pro `app/cpc/screenComposer.js`:

- **titulka programu** (`segments`): co četla (`build/cpc/screen/reads.json`)
  – seznam `$3C5D` s řetězci a díly kresleného nápisu, znaky písma `$83DC`,
  které se tisknou – a celé tabulky: 16 per `$2047` a adresy 200 řádků
  obrazu `$A2D5`. `title` nese čísla přečtená z operandů kódu (režim,
  rámeček, dvě pera přepsaná titulkou, adresa seznamu)
- **obrazovka při nahrávání** (`loading.segments`): data prvního bloku
  kazety na `$2000` – jeho seznam `$2710`, písma, díly nápisu a tabulka
  řádků `$23BD`. Kód bloku v datech není. `loading.before` je obrazovka,
  kterou blok najde: režim 0 a pera, která nastavil BASIC

Hudba titulky (`$A465`, přerušení) je věc CPC-M6 a v datech není.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

L = S.L
SOUND = (0xA465, 0xA8A0)
INKS, LINES, LINES_END = 0x2047, 0xA2D5, 0xA465
TAPE_LINES, TAPE_LINES_END = 0x23BD, 0x254D


def lines_by_formula(m, table, what):
    for y in range(200):
        a = 0xC000 + (y >> 3) * 80 + (y & 7) * 0x800
        if m[table + 2 * y] | m[table + 2 * y + 1] << 8 != a:
            raise SystemExit('%s: řádek %d nesedí na vzorec' % (what, y))


def title_numbers(m):
    e = L._expect
    e(m, 0x2057, [0xAF, 0xCD, 0x0E, 0xBC], 'XOR A: CALL SCR SET MODE')
    b, c = e(m, 0x205B, [0x01, None, None, 0xCD, 0x38, 0xBC], 'LD BC: CALL SCR SET BORDER')
    lo, hi = e(m, 0x2067, [0xAF, 0x21, None, None, 0x46, 0x48], 'XOR A: LD HL,pera')
    p1, p1b, p1c = e(m, 0x34E5, [0x3E, None, 0x32, 0xE1, 0x34, 0x01, None, None, 0xCD, 0x32, 0xBC], 'pero 1')
    p2, p2b, p2c = e(m, 0x34F0, [0x3E, None, 0x01, None, None, 0xCD, 0x32, 0xBC], 'pero 2')
    e(m, 0x34F8, [0xCD, 0x42, 0x31, 0xCD, 0x1A, 0x3A], 'CALL $3142: CALL $3A1A')
    l0, l1 = e(m, 0x3A1A, [0x21, None, None, 0x7E, 0xFE, 0xFF], 'LD HL,seznam')
    if (lo | hi << 8) != INKS or b != c or p1b != p1c or p2b != p2c:
        raise SystemExit('start programu nenastavuje pera, jak čekám')
    return {'mode': 0, 'border': b, 'inks': INKS, 'set': [[p1, p1b], [p2, p2b]], 'list': l0 | l1 << 8}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    reads = json.load(open(os.path.join(L.BUILD, 'screen', 'reads.json')))
    shots = json.load(open(os.path.join(L.BUILD, 'screen', 'screens.json')))
    m = L.memory_image()
    lines_by_formula(m, LINES, 'tabulka řádků programu')

    title = {a for a in reads['title'] if not SOUND[0] <= a < SOUND[1] and not LINES <= a < LINES_END}
    parts = [(INKS, INKS + 16, 'inks'),                 # 16 per hry (čísla barev firmwaru)
             (LINES, LINES_END, 'screenLineTable')]     # adresy 200 řádků obrazu
    for lo, hi in S.segments(title):
        # seznam titulky, řetězce a díly nápisu / písmo $83DC: znaky titulky
        parts.append((lo, hi, 'titleList' if lo < 0x8000 else 'titleFont'))

    block = L.memory_image('screen')
    lines_by_formula(block, TAPE_LINES, 'tabulka řádků prvního bloku')
    code = set(reads['loadingCode'])
    wanted = set(reads['loading']) | set(range(TAPE_LINES, TAPE_LINES_END))
    if wanted & code:
        raise SystemExit('data prvního bloku zasahují do jeho kódu')
    # první blok kazety je program sám pro sebe: vlastní paměť, vlastní tabulka klíčů
    loading_parts = [(lo, hi, 'loadingData') for lo, hi in S.segments(wanted)]
    loading = S.TAPE_MEMORY.segments(loading_parts, block)
    e = L._expect
    l0, l1 = e(block, 0x2000, [0x21, None, None, 0x7E, 0xFE, 0xFF], 'LD HL,seznam')
    f0, f1 = e(block, 0x204E, [0x01, None, None, 0x09], 'LD BC,písmo')
    before = shots['loading']['before']
    if any(S.base64.b64decode(before['video'])):
        raise SystemExit('obrazovka před prvním blokem není prázdná')
    S.data_file(os.path.join(args.dir, 'screen.json'), parts,
                extra={'title': title_numbers(m),
                       'loading': {'list': l0 | l1 << 8, 'mode': before['mode'], 'inks': before['inks'],
                                   'border': before['border'],
                                   # operand `LD BC,písmo` prvního bloku
                                   'operands': S.TAPE_MEMORY.values([('fontLow', 0x204F), ('fontHigh', 0x2050)], block),
                                   'segments': loading}},
                table=S.SCREEN_MEMORY)
    print('obrazovka při nahrávání: %d úseků, %d B' % (len(loading), sum(hi - lo for lo, hi, _ in loading_parts)))


if __name__ == '__main__':
    main()
