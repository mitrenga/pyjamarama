#!/usr/bin/env python3
"""Co čte hlavní smyčka originálu C64 → `data/c64/game.json`.

    ./tools/c64/tracephysics.py && ./tools/c64/tracerules.py && ./tools/c64/dumpgame.py [--dir data/c64]

Co hra potřebuje navíc k místnostem, sprajtům a panelu:

- `$0D83` / `$0DA1`: 30 ukazatelů na skripty místností a skripty samy
  (`$1A3A`–`$1E39`, 115 pravidel – `tools/c64/dumpscripts.py`)
- `$468A`: skok, 12 × posun y a 12 × fáze
- `$434A`, `$4370`: dno místnosti a místo, kde se Wally po ztrátě života
  objeví (2 × 38)
- `$815E`: místnost hlídače východu, ukazatel do seznamu místností a seznam
- **proměnné, které program čte dřív, než je zapíše** – výchozí hodnoty
  z programu (odpočet kroků `$51B6`, mrkání `$4788`, kroky `$4C48` …)
- `state`: ★ co stroj má v nulové stránce po nahrání a kazeta ne – bajty
  `$15` (počitadlo náhody) a `$FF` (čte ho hlídač), hodnoty z VICE
  (`tools/c64/tracephysics.py`)

Tabulky se berou celé. Proměnné jsou to, co originál ve všech záznamech
`tools/c64/tracephysics.py` a `tools/c64/tracerules.py` četl
(`build/c64/physics/reads.json`, `build/c64/rules/reads.json` – celá hra,
`build/c64/entities/reads.json` – nepřátelé po druzích a celá hra od startu,
`build/c64/demo/reads.json` – ukázková hra,
C64-M4: tabulky nepřátel, jídla, vložené hry, závěru a texty konce) a není
v tabulkách ani v `rooms.json`, `sprites.json`, `panel.json`; nástroj je
vypíše. Úsek nesmí zasahovat do instrukcí (`simlib.data_file`).
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

TABLES = [(0x0D83, 0x0DBF, 'roomScriptPointers'),  # ukazatele na skripty 30 místností
          (0x1A3A, 0x1E3A, 'roomScripts'),  # skripty místností: podmínky $FD akce $FE, konec $FF
          (0x434A, 0x4396, 'roomFloorsAndReturns'),  # dno místnosti a místo návratu Wallyho, 2 × 38
          (0x468A, 0x46A2, 'jumpTable'),  # skok: 12 × posun y, 12 × fáze
          (0x815E, 0x8167, 'exitGuard')]  # hlídač východu: místnost, ukazatel, seznam místností

# ★ `$0D47`–`$0D82`: adresy rutin podmínek a akcí – převod je má jako větve,
# do operandů skoků `$108A`, `$10AB` je ale zapisuje jako originál;
# `$4235`–`$423B`: joystick a klávesy – ovládání je remaku
TABLES += [(0x0D47, 0x0D83, 'scriptRoutines')]  # adresy rutin 9 podmínek a 21 akcí skriptů
# celá hra (C64-M4): tabulky, ze kterých záznamy nepřečtou každý bajt
TABLES += [(0x7EA4, 0x7EEE, 'roomRoutines'),  # adresy rutin 37 místností (30 a 7 obrazovek vložené hry)
           (0x8789, 0x87B3, 'foodList'),  # jídlo: 2 × 7 místností, sloupců a tvarů
           (0x5C2E, 0x5C7E, 'digits')]  # číslice 0–9 písma $5AAE (kroky a procenta konce hry)
# ukázková hra (tools/c64/tracedemo.py): adresy deseti úseků skriptu a skript
TABLES += [(0x5057, 0x506B, 'demoScriptParts'),  # ukázková hra: adresy 10 úseků skriptu, 2 × 10
           (0x4CFD, 0x5057, 'demoScript')]  # ukázková hra: skript – místnost, x, y a bajt na průchod; $FF konec úseku
NOT_NEEDED = [(0x4235, 0x423C)]
# nulová stránka a zásobník jsou stav stroje, ne data z kazety
MACHINE = (0x0000, 0x0200)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=S.L.DATA)
    args = ap.parse_args()
    reads = set(json.load(open(os.path.join(S.L.BUILD, 'physics', 'reads.json'))))
    # celá hra (C64-M4): co navíc čtou rutiny místností, jídlo, raketa,
    # vložená hra, závěr a obrazovky konce
    rules = os.path.join(S.L.BUILD, 'rules', 'reads.json')
    if os.path.exists(rules):
        reads |= set(json.load(open(rules)))
    # nepřátelé po druzích a celá hra od startu (C64-M5)
    entities = os.path.join(S.L.BUILD, 'entities', 'reads.json')
    if os.path.exists(entities):
        reads |= set(json.load(open(entities)))
    # ukázková hra originálu `$50B3` (tools/c64/tracedemo.py)
    demo = os.path.join(S.L.BUILD, 'demo', 'reads.json')
    if os.path.exists(demo):
        reads |= set(json.load(open(demo)))
    index = json.load(open(os.path.join(S.L.BUILD, 'physics', 'index.json')))
    have = set()
    for name in ('rooms', 'sprites', 'panel'):
        d = json.load(open(os.path.join(args.dir, name + '.json')))
        for seg in d['segments']:
            have.update(range(*S.MEMORY.range(seg)))
        have.update(S.MEMORY.value_addresses(d))
    for lo, hi, _ in TABLES:
        have.update(range(lo, hi))
    for lo, hi in NOT_NEEDED:
        have.update(range(lo, hi))
    zero = sorted(a for a in reads if MACHINE[0] <= a < MACHINE[1])
    state = dict(map(tuple, index['state']))
    unknown = [a for a in zero if a not in state]
    reads = {a for a in reads if not MACHINE[0] <= a < MACHINE[1]}
    parts = list(TABLES)
    rest = S.segments(reads - have)
    for lo, hi in rest:
        # proměnné hry: výchozí hodnoty
        parts.append((lo, hi, 'gameVariables'))
    # nulová stránka, jak ji hra najde na stroji: klíč nese adresu bajtu
    zero_page = [('zeroPage%02X' % a, a) for a in sorted(state)]
    S.data_file(os.path.join(args.dir, 'game.json'), parts,
                {'state': S.MEMORY.values(zero_page, state)})
    print('promenne: ' + ' '.join('$%04X' % lo if hi == lo + 1 else '$%04X-$%04X' % (lo, hi - 1)
                                  for lo, hi in rest))
    print('nulova stranka ctena driv nez zapsana: ' + ' '.join('$%02X' % a for a in zero))
    # `$51` a `$56` nuluje `$4AD8` před menu (převod `game4AD8`)
    # `$1C` čte `$41C9` (`LDX $1C` a hned `LDX #`) – hodnota se nepoužije
    unknown = [a for a in unknown if a not in (0x51, 0x56, 0x1C)]
    if unknown:
        raise SystemExit('★ bez hodnoty ze stroje (simulator ma nulu): '
                         + ' '.join('$%02X' % a for a in unknown))


if __name__ == '__main__':
    main()
