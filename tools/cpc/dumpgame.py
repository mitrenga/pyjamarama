#!/usr/bin/env python3
"""Data hry z kazety CPC → `data/cpc/game.json`.

    ./tools/cpc/tracedemo.py && ./tools/cpc/tracephysics.py && ./tools/cpc/tracerules.py \
        && ./tools/cpc/traceentities.py && ./tools/cpc/dumpgame.py [--dir data/cpc]

Úseky paměti originálu pro `app/cpc/gameLogic.js` a `gameRules.js` – to, co
čte **ukázková hra** (`build/cpc/demo/reads.json`), **hra bez nepřátel**
(`build/cpc/physics/reads.json`, CPC-M3), **celá hra**
(`build/cpc/rules/reads.json`, CPC-M4) a **nepřátelé po druzích se ztrátou
života v každé místnosti** (`build/cpc/entities/reads.json`, CPC-M5) a co nemají soubory `rooms.json`,
`sprites.json` a `panel.json`: skripty místností `$2555` a jejich tabulky,
skript ukázky `$3609`, seznam hlídače `$4018`, tabulka rutin místností
`$452C`, proměnné a seznamy nepřátel, jídlo `$4E11`, vložená hra (seznamy
`$5381`, `$554C`, `$56FE`, `$578C`), tabulka skoku `$584C`, místa návratu po
ztrátě života `$4146` / `$416C`, obrázek plné sklenice `$22B9`, tvary
nepřátel a hlídače, texty konce `$3156` a běžící text závěru `$60B2`
/ `$7043`, blok zvuku závěru `$A858`.

Kontroluje, že ukázka nečte nic, co by se od kazety lišilo jinak než
příznakem ukázky `$34E1`, který nastavuje titulka, a hra na startu nic.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

L = S.L
OTHERS = ('rooms.json', 'sprites.json', 'panel.json')
WHAT = ((0x2000, 0x2457, 'sklenice: obrázky a proměnné'),
        (0x2457, 0x3142, 'předměty, skripty místností, panel'),
        (0x3142, 0x3609, 'texty obrazovek konce, kroky a procenta'),
        (0x3609, 0x3A1A, 'skript ukázkové hry'),
        (0x3A1A, 0x4E00, 'místnosti: návrat po ztrátě života, tabulka rutin, nepřátelé'),
        (0x4E00, 0x5381, 'nepřátelé a zařízení místností, jídlo: proměnné a seznamy'),
        (0x5381, 0x5800, 'vložená hra: nepřátelé, vlny, výbuchy, pumy'),
        (0x5800, 0x5FC7, 'Wally: tabulka skoku a proměnné'),
        (0x5FC7, 0x7000, 'závěr: řádky běžícího textu a barvy'),
        (0x7000, 0xA8A0, 'tvary spritů, řetězce, tabulka řádků, příznak kroku'))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    demo = json.load(open(os.path.join(L.BUILD, 'demo', 'reads.json')))
    index = json.load(open(os.path.join(L.BUILD, 'demo', 'index.json')))
    state = [s for s in demo['state'] if s[0] >= S.PROGRAM[0]]
    if state != [[0x34E1, 1]] or demo['operands']:
        raise SystemExit('ukázka čte stav, který nečekám: %s %s' % (state, demo['operands']))
    have = set()
    for name in OTHERS:
        for seg in json.load(open(os.path.join(args.dir, name)))['segments']:
            have.update(range(seg['address'], seg['address'] + seg['length']))
    physics = json.load(open(os.path.join(L.BUILD, 'physics', 'reads.json')))
    if physics['state'] or physics['operands']:
        raise SystemExit('hra čte stav, který nečekám: %s %s' % (physics['state'], physics['operands']))
    rules = json.load(open(os.path.join(L.BUILD, 'rules', 'reads.json')))
    if rules['state'] or rules['operands']:
        raise SystemExit('celá hra čte stav, který nečekám: %s %s' % (rules['state'], rules['operands']))
    entities = json.load(open(os.path.join(L.BUILD, 'entities', 'reads.json')))
    if entities['state'] or entities['operands']:
        raise SystemExit('záznamy nepřátel čtou stav, který nečekám: %s %s' % (entities['state'], entities['operands']))
    reads = {a for a in demo['reads'] + physics['reads'] + rules['reads'] + entities['reads']
             if a >= S.PROGRAM[0]} - have
    parts = []
    for lo, hi in S.segments(reads):
        what = [w for a, b, w in WHAT if a <= lo < b]
        parts.append((lo, hi, what[0]))
    S.data_file(os.path.join(args.dir, 'game.json'),
                'Pyjamarama (CPC): hra – úseky paměti originálu pro app/cpc/gameLogic.js a gameRules.js, '
                'co čte ukázková hra, hra bez nepřátel, celá hra a nepřátelé po druzích (tools/cpc/dumpgame.py)',
                parts, extra={'demo': {'passes': index['passes'], 'titleUs': index['titleUs'],
                                       'demoUs': index['demoUs'], 'passUsMedian': index['passUsMedian'],
                                       'frames': index['frames'], 'waits': index['waits']}})


if __name__ == '__main__':
    main()
