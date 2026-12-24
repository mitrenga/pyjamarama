#!/usr/bin/env python3
"""Co čte hlavní smyčka → `data/zx/game.json`.

    ./tools/tracephysics.py && ./tools/dumpgame.py [--dir data/zx]

Co hra bez nepřátel (M3) potřebuje navíc k místnostem, spritům a panelu:

- `$82C6`: 30 ukazatelů na skripty místností a skripty samy
  (`$858F`–`$898E`, 115 pravidel – `tools/dumpscripts.py`)
- `$AF7B`: tabulka skoku, 12 × (dx, dy, fáze)
- `$8362`: prázdná sklenice mléka, 32 řádků po 3 bajtech
- `$C032`, `$C058`: dno místnosti a místo, kde se Wally po ztrátě života
  objeví (38 položek)
- `$BF52`: místnost hlídače východu, ukazatel do kruhu místností a kruh
- **proměnné, které program čte dřív, než je zapíše** – výchozí hodnoty
  z programu (počítadlo energie `$FC60`, mrkání `$AD80`, směr `$AC49` …)

Tabulky se berou celé. Proměnné jsou to, co originál ve všech záznamech
`tools/tracephysics.py` četl (`build/physics/reads.json`) a není v tabulkách
ani v `rooms.json`, `sprites.json`, `panel.json`; nástroj je vypíše.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

TABLES = [(0x82C6, 0x8302, 'roomScriptPointers'),  # ukazatele na skripty 30 místností
          (0x858F, 0x898F, 'roomScripts'),  # skripty místností: podmínky $FD akce $FE, konec $FF
          (0x8362, 0x83C2, 'emptyGlassOfMilk'),  # prázdná sklenice mléka, 32 řádků po 3 bajtech
          (0xAF7B, 0xAF9F, 'jumpTable'),  # skok: 12 × (dx, dy, fáze)
          (0xBF52, 0xBF5D, 'exitGuard'),  # hlídač východu: místnost, ukazatel, kruh místností
          (0xC032, 0xC07E, 'roomFloorsAndReturns')]  # dno místnosti a místo návratu Wallyho, 2 × 38

# M4 – celé, i když je záznamy nepřečtou do posledního bajtu
TABLES += [(0x8491, 0x84D1, 'collectedObjects'),  # sebrané předměty: 32 × (značka, cena v procentech)
           (0xAFE0, 0xAFE2, 'noisePointer'),  # ukazatel šumu výbuchu
           (0xB00E, 0xB1A3, 'endTexts'),  # texty konce hry: CONGRATULATIONS, YOU DIPSTICK
           (0xB1C6, 0xB210, 'statsText'),  # text konce hry: kroky a procenta; příznak úvodních nul
           (0xB706, 0xBDA0, 'finale'),  # závěr: 10 položek, jejich seznamy znaků a řetězec hodin
           (0xC28B, 0xC463, 'textFont'),  # písmo textu, znaky $20–$5A
           (0xE1F5, 0xE21B, 'wipeColours'),  # barva stírání, 38 místností
           (0xE745, 0xE746, 'magneticLockDirection'),  # směr magnetického zámku
           (0xE814, 0xE823, 'room28Drops'),  # místnost 28: pět kapek (x, y, rychlost)
           (0xE89A, 0xE89B, 'room28FirePhase'),  # místnost 28: fáze ohně
           (0xE8C6, 0xE98E, 'balloonChars'),  # balon místnosti 0: znaky a jejich rozložení
           (0xE9B5, 0xE9B6, 'balloonCountdown'),  # balon místnosti 0: odpočet
           (0xEB08, 0xEB12, 'verticalEnemies'),  # tři svislí nepřátelé (x, y, dy) a fáze
           (0xEBA6, 0xEBA7, 'flytrapPhase'),  # mucholapky: fáze
           (0xEC2E, 0xEC30, 'room15Positions'),  # místnost 15: dvě polohy
           (0xECC3, 0xECCA, 'room3Runners'),  # místnost 3: fáze a dva běžci (x, y, směr)
           (0xEDE9, 0xEDEB, 'pistons'),  # místnosti 26 a 27: poloha a odpočet
           (0xEE4D, 0xEE7A, 'foodList'),  # jídlo: seznam (místnost, x, sprite) dokola a ukazatel
           (0xEEEF, 0xEEF2, 'room1And7State'),  # místnosti 1 a 7: fáze a poloha
           (0xEF56, 0xEF5C, 'walkers'),  # dva chodci (x, y), fáze a počítadlo
           (0xEFD2, 0xEFDF, 'flyers'),  # tři letci (x, y, dx, dy) a fáze
           (0xF085, 0xF0AA, 'moonEnemies'),  # měsíc: šest nepřátel (x, dx, řada), výchozí stav a fáze
           (0xF1C5, 0xF1C9, 'ball'),  # míč: x, y, dy, fáze
           (0xF23C, 0xF258, 'popUpEnemy'),  # vyskakující nepřítel: odpočet, místa (místnost, x, y), fáze
           (0xF2B8, 0xF2EB, 'arcadeEnemies'),  # vložená hra: 24 nepřátel (x, y), směr
           (0xF38B, 0xF392, 'arcadeEnemyState'),  # vložená hra: fáze nepřátel, ukazatel, posun dolů
           (0xF448, 0xF45A, 'arcadeWaves'),  # vložená hra: sprite bomby, sedm vln (fáze od–do), ukazatel vlny
           (0xF4E0, 0xF4E1, 'arcadeEnemiesLeft'),  # vložená hra: zbývá nepřátel
           (0xF503, 0xF505, 'arcadeShot'),  # vložená hra: střela
           (0xF5A9, 0xF5BC, 'arcadeExplosions'),  # vložená hra: šest výbuchů
           (0xF61E, 0xF627, 'arcadeBombs')]  # vložená hra: tři bomby

# ukázková hra originálu `$F80E` (tools/tracedemo.py)
TABLES += [(0x820E, 0x8211, 'demoState'),  # ukázková hra: ukazatel do skriptu a příznak
           (0xF905, 0xFC60, 'demoScript')]  # ukázková hra: skript – 0 vlevo, 1 vpravo, $FE / $FD raketa, jinak skok; $FF místnost x y; $FF $FF konec

# proměnné hry mimo tabulky, které program čte dřív, než je zapíše (výchozí
# hodnoty z programu): klíč podle adresy, kde úsek začíná
VARIABLES = {0x84EF: 'stepCounter',            # kroky, osm číslic BCD
             0x89D0: 'pockets',                # dva nesené předměty
             0xAC49: 'lastDirection',          # poslední směr chůze, pro skok na místě
             0xAD80: 'blinkCounter',           # mrkání
             0xAEB6: 'stepCounted',            # krok už započítaný
             0xE616: 'roomRoutines1',          # tabulka rutin místností
             0xE65E: 'roomRoutines2',
             0xF164: 'objectFlags',            # nabitá pistole, zalité květiny
             0xFC60: 'energyCounter'}          # odpočet do ztráty dílku energie

# co hra čte a převod ne: operandy smyčky rakety (zapisuje je akce 16 / 17
# dřív, než je čte), příznak ukázkové hry čte jen `$8BFE`
NOT_READ = [(0x8000, 0x8200)]

# ★ `$8211`, `$8223`: adresy rutin podmínek a akcí (převod je má jako větve),
# `$AE25`: klávesy, `$AF9F`: Kempston – ovládání je remaku
NOT_NEEDED = [(0x8211, 0x824D), (0xAE25, 0xAE2B), (0xAF9F, 0xAFA0)]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(S.L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    reads = set(json.load(open(os.path.join(S.L.BUILD, 'physics', 'reads.json'))))
    # M4: celé partie bez záplat kódu (tools/tracerules.py)
    rules = os.path.join(S.L.BUILD, 'rules', 'reads.json')
    if os.path.exists(rules):
        reads |= set(json.load(open(rules)))
    # ukázková hra originálu (tools/tracedemo.py)
    demo = os.path.join(S.L.BUILD, 'demo', 'reads.json')
    if os.path.exists(demo):
        reads |= set(json.load(open(demo)))
    reads -= {a for lo, hi in NOT_READ for a in range(lo, hi)}
    have = set()
    for name in ('rooms', 'sprites', 'panel'):
        d = json.load(open(os.path.join(args.dir, name + '.json')))
        for seg in d['segments']:
            have.update(range(*S.segment_range(seg)))
        have.update(S.value_addresses(d))
    for lo, hi, _ in TABLES:
        have.update(range(lo, hi))
    # co převod nečte: tabulky adres rutin skriptů, klávesy a volba joysticku
    for lo, hi in NOT_NEEDED:
        have.update(range(lo, hi))
    parts = list(TABLES)
    rest = S.segments(reads - have)
    for lo, hi in rest:
        if lo not in VARIABLES:
            raise SystemExit('promenna $%04X-$%04X nema klic: doplnit do VARIABLES' % (lo, hi - 1))
        parts.append((lo, hi, VARIABLES[lo]))
    S.data_file(os.path.join(args.dir, 'game.json'), parts)
    print('promenne: ' + ' '.join('$%04X' % lo if hi == lo + 1 else '$%04X-$%04X' % (lo, hi - 1)
                                  for lo, hi in rest))


if __name__ == '__main__':
    main()
