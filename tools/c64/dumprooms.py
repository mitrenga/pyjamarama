#!/usr/bin/env python3
"""Data obrazovky hry z programu C64 → `data/c64/rooms.json`,
`sprites.json`, `panel.json`.

    ./tools/c64/tracerooms.py && ./tools/c64/tracesprites.py && \\
        ./tools/c64/tracepanel.py && ./tools/c64/dumprooms.py [--dir data/c64]

Do dat jde to, co rutiny obrazovky originálu **četly** (`reads.json` tří
nástrojů `trace*`), a u tabulek s pevnou délkou tabulka celá. Rozdělení do
souborů je podle adres:

- **`sprites.json`**: 205 tvarů 16 × 16 (`$2397`, 32 B), tabulky vodorovné
  polohy sprajtu (`$3E80`, `$3F83`) a bitů devátého bitu (`$3E70`), adresy
  bloků sprajtů (`$5647` / `$5677`), dvojice bloků Wallyho (`$4349`)
- **`panel.json`**: sklenice mléka (`$186C`), adresy bodových řádků
  bitmapy (`$548D` / `$556D`), jména předmětů (`$7B54`, ukazatele `$7D6B` /
  `$7D8B`), pruh panelu (`$7DAB`), `FULL` / `EMPTY` (`$7E4E`)
- **`rooms.json`**: seznamy 30 místností (ukazatele `$1EBE` / `$1EDC`),
  66 prvků (`$1E3A` / `$1E7C`), předměty a jejich polohy (`$1A1C`, `$19E0`,
  `$19FE`), barvy sprajtů (`$1EFA`) a místností (`$7B2F`), tabulky řádků
  a sloupců (`$56A7`–`$5740`), znakové sady a řetězce prvků – jen znaky,
  které se opravdu tisknou; `operands` = stav v operandech instrukcí

Úsek nesmí zasahovat do instrukcí (`simlib.data_file`).
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

SPRITES = [(0x2397, 0x3D37, 'spriteShapes'),            # 205 tvarů 16 × 16
           (0x3E70, 0x3E80, 'spriteHighBitMasks'),      # bity sprajtů pro devátý bit polohy
           (0x3E80, 0x3F80, 'spriteXLow'),              # vodorovná poloha sprajtu, dolních 8 bitů
           (0x3F83, 0x4083, 'spriteXHigh'),             # vodorovná poloha sprajtu, devátý bit
           (0x4349, 0x434A, 'wallyFirstBlock'),         # první blok dvojice Wallyho
           (0x5647, 0x5677, 'spriteBlockHigh'),         # adresy bloků sprajtů, horní bajt
           (0x5677, 0x56A7, 'spriteBlockLow')]          # adresy bloků sprajtů a řádků bitmapy, dolní bajt
PANEL = [(0x186C, 0x192C, 'glassesOfMilk'),             # sklenice mléka: prázdná a plná, 3 × 32 B
         (0x548D, 0x5647, None), (0x7B54, 0x7DF8, None),
         (0x7E4E, 0x7E5D, 'fullAndEmptyWords')]         # FULL / EMPTY
PANEL_KEY = {0x548D: 'bitmapLineLow',                   # adresy bodových řádků bitmapy, dolní bajt
             0x556D: 'bitmapLineHigh',                  # adresy bodových řádků bitmapy, horní bajt
             0x7B54: 'objectNamesAndPanelStrip'}        # jména předmětů, ukazatele na ně a pruh panelu
# stav hry, ne data: nulová stránka, příznaky a proměnné
STATE = [(0x0000, 0x0200), (0x8A70, 0x8A89)]
WHOLE = [(0x19E0, 0x1A3A, 'roomObjects'),               # polohy předmětů místností a předměty
         # ukazatele na 66 prvků a na seznamy 30 místností, barvy sprajtů
         (0x1E3A, 0x1F18, 'elementAndListPointers'),
         (0x56A7, 0x5741, 'lineAndColumnTables'),       # adresy řádků bitmapy a barev, sloupec × 8
         (0x7B2F, 0x7B4D, 'roomColours')]               # barva místnosti


def inside(a, ranges):
    return any(r[0] <= a < r[1] for r in ranges)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=S.L.DATA)
    args = ap.parse_args()
    reads = set()
    for name in ('rooms', 'sprites', 'panel'):
        j = json.load(open(os.path.join(S.L.BUILD, name, 'reads.json')))
        if j['state']:
            raise SystemExit('%s: čtené bajty jiné než na kazetě: %s' % (name, j['state'][:8]))
        reads.update(j['reads'])
    operands = sorted(reads & set(S.OPERANDS))
    reads = {a for a in reads if not inside(a, STATE)} - set(S.OPERANDS)

    # sprites.json: tabulky celé, a nic jiného se z jejich rozsahu nečte
    S.data_file(os.path.join(args.dir, 'sprites.json'), SPRITES)
    done = set()
    for lo, hi, _ in SPRITES:
        done.update(range(lo, hi))

    parts = [PANEL[0], PANEL[3]]
    for lo, hi in S.segments({a for a in reads if inside(a, PANEL[1:3])}):
        parts.append((lo, hi, PANEL_KEY.get(lo, 'bitmapLines')))
    S.data_file(os.path.join(args.dir, 'panel.json'), parts)
    for lo, hi, _ in parts:
        done.update(range(lo, hi))
    done.update(a for a in reads if inside(a, PANEL))

    parts = [w for w in WHOLE]
    covered = set()
    for lo, hi, _ in WHOLE:
        covered.update(range(lo, hi))
    for lo, hi in S.segments(reads - done - covered):
        # seznamy místností / tabulka čtená stavbou místnosti / znakové sady
        # a řetězce prvků – co se tiskne
        key = ('roomLists' if lo < 0x2397 else
               'roomBuildTable' if lo < 0x5AAE else
               'elementStrings')
        parts.append((lo, hi, key))
    state = S.at_start().mem
    S.data_file(os.path.join(args.dir, 'rooms.json'), parts,
                {'operands': S.MEMORY.values(S.OPERAND_KEYS, state)})
    print('operandy čtené: %s' % ' '.join('$%04X' % a for a in operands))


if __name__ == '__main__':
    main()
