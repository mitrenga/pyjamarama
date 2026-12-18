#!/usr/bin/env python3
"""Data obrazovky hry z programu CPC → `data/cpc/rooms.json`,
`sprites.json`, `panel.json`.

    ./tools/cpc/tracerooms.py && ./tools/cpc/tracepanel.py && \\
        ./tools/cpc/tracesprites.py && ./tools/cpc/dumprooms.py [--dir data/cpc]

Do dat jde to, co rutiny obrazovky originálu **četly** (`reads.json` tří
nástrojů `trace*`), a u tabulek s pevnou délkou tabulka celá. Rozdělení do
souborů je podle adres:

- **`sprites.json`**: 131 tvarů 16 × 16 (`$737C`, 32 B) a zabalená tabulka
  `$60E3`, kterou si program na startu rozbalí na `$0041`
- **`panel.json`**: sklenice mléka (`$2259`), jména předmětů (`$41EF`,
  ukazatele `$4386`), `ENERGY` (`$444F`), `FULL` / `EMPTY` (`$44EA`), písmo
  `$83DC` – jen znaky, které se opravdu tisknou
- **`rooms.json`**: pera (`$2047`), předměty místností (`$24FB`), znaky
  rámu (`$2C3C`), ukazatele na 74 prvků (`$2CB6`) a na seznamy 30 místností
  (`$2D4A`), seznamy, řetězce prvků a jejich znakové sady – co se tiskne,
  tabulka adres 200 řádků (`$A2D5`), proměnné s hodnotou z kazety;
  `operands` = stav v operandech instrukcí, jak ho má hra na startu `$33D0`

Úsek nesmí zasahovat do instrukcí (`simlib.data_file`).
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

SPRITES = [(0x60E3, 0x7043, 'zabalená tabulka, na startu rozbalená na $0041'),
           (0x737C, 0x83DC, '131 tvarů 16 × 16')]
PANEL = [(0x2259, 0x22B9, 'sklenice mléka, 32 × 3 B'),
         (0x4386, 0x43C6, 'ukazatele na jména 32 předmětů'),
         (0x444F, 0x4457, 'ENERGY'), (0x44EA, 0x44F5, 'FULL / EMPTY')]
PANEL_READS = [(0x41EF, 0x4386, 'jména předmětů'), (0x83DC, 0x87DC, 'písmo $83DC – co se tiskne')]
WHOLE = [(0x2047, 0x2057, 'barvy 16 per'),
         (0x24FB, 0x2555, 'předměty 30 místností: x, y, tvar'),
         (0x2C3C, 0x2C5C, 'čtyři znaky rámu'),
         (0x2CB6, 0x2D86, 'ukazatele na 74 prvků a na seznamy 30 místností'),
         (0xA2D5, 0xA465, 'adresy 200 řádků obrazovky')]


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
    reads -= set(S.OPERANDS)
    missing = sorted(a for a in reads if not S.PROGRAM[0] <= a < S.PROGRAM[1])
    if missing:
        raise SystemExit('čtená adresa mimo program: $%04X' % missing[0])

    S.data_file(os.path.join(args.dir, 'sprites.json'),
                'sprity: tvary a zabalená tabulka (tools/cpc/dumprooms.py)', SPRITES,
                {'shapes': 0x737C, 'count': 131})
    done = {a for lo, hi, _ in SPRITES for a in range(lo, hi)}

    parts = list(PANEL)
    done.update(a for lo, hi, _ in PANEL for a in range(lo, hi))
    for lo, hi, what in PANEL_READS:
        for a, b in S.segments({x for x in reads - done if lo <= x < hi}):
            parts.append((a, b, what))
            done.update(range(a, b))
    S.data_file(os.path.join(args.dir, 'panel.json'),
                'panel: sklenice, jména předmětů, písmo (tools/cpc/dumprooms.py)', parts,
                {'names': 0x4386, 'font': 0x83DC})

    parts = list(WHOLE)
    done.update(a for lo, hi, _ in WHOLE for a in range(lo, hi))
    for lo, hi in S.segments(reads - done):
        what = ('proměnná s hodnotou z kazety' if hi - lo < 4 and lo < 0x7000 else
                'seznamy místností' if lo < 0x3200 else
                'znakové sady a řetězce prvků – co se tiskne')
        parts.append((lo, hi, what))
    game = S.at_game().mem.ram
    S.data_file(os.path.join(args.dir, 'rooms.json'),
                'místnosti: seznamy, prvky, znaky, předměty (tools/cpc/dumprooms.py)', parts,
                {'lists': 0x2D4A, 'elements': 0x2CB6, 'objects': 0x24FB, 'rooms': 30,
                 'operands': [[a, game[a]] for a in S.OPERANDS]})
    print('operandy čtené: %s' % ' '.join('$%04X' % a for a in operands))


if __name__ == '__main__':
    main()
