#!/usr/bin/env python3
"""Nepřátelé a zařízení originálu **po druzích** → `build/entities/*.json`.

    ./tools/traceentities.py [--list] [--keep] [záznam …]

`--keep` nahraje jen záznamy, které v `build/entities/` ještě nejsou (po
přidání scénáře nebo po `tools/mkfullgame.py`); ostatní vezme z disku.

Nadstavba `tools/tracerules.py`: originál běží v simulátoru sám, **bez
záplat kódu**, záznam má stejný tvar (průchod po průchodu: klávesy, události
v pořadí, všechny zápisy) a přehrává ho `tools/matchentities.mjs`. Jiné jsou
scénáře – M5 dokládá každý druh zvlášť:

- **druh × místnost × vchod**: hráč `seeker` jde za nepřítelem toho druhu
  (polohy bere z volání kolize `$8470` minulého průchodu – podle toho, která
  rutina kolizi volala) a nechá se zasahovat; totéž s málem energie (ztráta
  života tím druhem) a s posledním životem (konec hry tím druhem)
- **stavy, které druh čte** (zápisy do dat před stavbou místnosti): helma
  u pístů, nůžky a vypínač u balonu místnosti 9, zalité pasti, hasicí
  přístroj u plamene, magnet u zámku, nabitá pistole na Měsíci,
  ovladač pásu
- **každá místnost**: stání a dvě náhodné procházky
- **vložená hra**: každá ze sedmi vln s hráčem, který střílí a bombám
  neuhýbá, a s hráčem, který jen uhýbá
- **místa mimo dosah běžné hry** (zápis do dat uprostřed záznamu,
  `pokes_at`): vetřelec vložené hry na y `$A0` (`$F3FA`), ztráta života
  s Wallym vlevo od meze (`$BDB4`)
- **celá dohraná hra od startu originálu** (`fullgame`): klávesy z
  `tools/fullgame.json`, které našel `tools/mkfullgame.py` – bez jediného
  zápisu do dat

Vypíše **pokrytí instrukcí kódu nepřátel po rutinách** – u každého druhu
z jeho vlastních záznamů – a kolik volání kolize a dotyků každý druh měl.
`build/entities/index.json` je vstup `tools/matchentities.mjs`.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as T                                            # noqa: E402

OUT = os.path.join(S.L.BUILD, 'entities')
FULL_GAME = os.path.join(HERE, 'fullgame.json')

# druh → rutiny (od, do) a místnosti, ve kterých ho rutina místnosti volá
# (tabulka `$E616`, `app/zx/gameRules.js` `roomRoutineE735`)
KINDS = {
    'balon':            {'code': [(0xE98E, 0xE9F5)], 'rooms': [0]},
    'lezec':            {'code': [(0xEEF2, 0xEF56)], 'rooms': [1, 7]},
    'skákající':        {'code': [(0xEB12, 0xEBA6)], 'rooms': [2, 11, 12, 14, 17]},
    'vyskakující':      {'code': [(0xF258, 0xF2B8)], 'rooms': [2, 9, 12, 13, 16, 20, 24, 27]},
    'běžci':            {'code': [(0xECCA, 0xED7F)], 'rooms': [3]},
    'chodci':           {'code': [(0xEF5C, 0xEFD2)], 'rooms': [4, 8, 19]},
    'míč':              {'code': [(0xF1C9, 0xF23C)], 'rooms': [5, 10, 18, 21, 29]},
    'pasti':            {'code': [(0xEBA7, 0xEC2E)], 'rooms': [6]},
    'balon s výtahem':  {'code': [(0xEA4B, 0xEAD7)], 'rooms': [9]},
    'písty':            {'code': [(0xEC30, 0xECC3)], 'rooms': [15]},
    'pás':              {'code': [(0xE7E9, 0xE814), (0xEAD7, 0xEB08)], 'rooms': [16]},
    'šikmo létající':   {'code': [(0xEFDF, 0xF085)], 'rooms': [22, 23]},
    'vetřelci Měsíce':  {'code': [(0xF0AA, 0xF178)], 'rooms': [25]},
    'shazující':        {'code': [(0xEDEB, 0xEE4D)], 'rooms': [26, 27]},
    'kapky':            {'code': [(0xE823, 0xE89A)], 'rooms': [28]},
    'plamen':           {'code': [(0xE89B, 0xE8C6)], 'rooms': [28]},
    'zámek':            {'code': [(0xE746, 0xE799)], 'rooms': [29]},
    'vložená hra':      {'code': [(0xF2EB, 0xF38F), (0xF392, 0xF448), (0xF45A, 0xF4E0), (0xF4E1, 0xF503),
                                  (0xF505, 0xF5A9), (0xF5BC, 0xF61E), (0xF627, 0xF678)], 'rooms': []},
}
# společné všem: kolize, rozcestník rutin místností, zvuk nepřátel
SHARED = {
    'kolize $8470':     [(0x8470, 0x8491)],
    'rutiny místností': [(0xE662, 0xE745)],
    'zvuk $F1B0':       [(0xF1B0, 0xF1C5)],
}
# místa, která běžná hra nedosáhne a M5 je dokládá ze zápisu do dat
OUT_OF_REACH = {0xF3FA: 'vetřelec vložené hry na y $A0', 0xBDB4: 'ztráta života vlevo od meze x 8'}

# stavy, které rutiny čtou: místnost → [(přípona, zápisy)]
STATES = {
    6: [('w', [[0xF165, 1], [0x89D0, 0x10]]), ('p', [[0xF165, 1], [0x8549, 0x10]]), ('f', [[0xF165, 1]]),
        ('b', [[0x89D1, 0x10]])],
    9: [('s', [[0x89D0, 0x11], [0xF163, 1]]), ('t', [[0x89D1, 0x11], [0xF163, 1]]), ('h', [[0xF163, 1]]),
        ('c', [[0x89D0, 0x11]])],
    15: [('h', [[0x89D0, 0x0F]]), ('i', [[0x89D1, 0x0F]])],
    16: [('c', [[0x89D0, 0x12]]), ('d', [[0x89D1, 0x12]])],
    25: [('g', [[0x89D0, 0x0D], [0xF164, 1]]), ('e', [[0x89D0, 0x0D]]), ('h', [[0x89D1, 0x0D], [0xF164, 1]])],
    28: [('x', [[0x89D0, 0x0A]]), ('y', [[0x89D1, 0x0A]])],
    29: [('m', [[0x89D0, 0x04]]), ('n', [[0x89D1, 0x04]])],
}


def seeker(ranges):
    """Hráč, který jde za nejbližším nepřítelem z rutin `ranges` (bez nich
    za kterýmkoli) a nechá se zasahovat; bez nepřátel přechází sem a tam."""
    def bot(mem, index, state):
        wx, wy = mem.peek(0xAB7A), mem.peek(0xAB7B)
        if mem.peek(0xF172):
            return ''
        seen = state.get('enemies') or []
        mine = [(x, y) for x, y, caller in seen if any(lo <= caller < hi for lo, hi in ranges)]
        if not mine:
            mine = [(x, y) for x, y, caller in seen]
        if not mine:
            return 'R' if (index // 48) % 2 == 0 else 'L'
        tx, ty = min(mine, key=lambda p: abs(p[0] - wx))
        jump = 'J' if ty < wy - 0x14 and index % 24 == 0 else ''
        if abs(tx - wx) <= 2:
            return jump
        return ('R' if tx > wx else 'L') + (jump if abs(tx - wx) < 0x20 else '')
    return bot


def dodger(mem, index, state):
    """Hráč vložené hry, který nestřílí: jde ke vchodu a pak jen uhýbá bombám."""
    held = T.shooter(mem, index, state)
    if not mem.peek(0xF172):
        return held
    return held.replace('J', '')


def brave(mem, index, state):
    """Hráč vložené hry, který střílí a bombám neuhýbá."""
    if not mem.peek(0xF172):
        return T.shooter(mem, index, state)
    wx = mem.peek(0xAB7A)
    invaders = [(mem.peek(a), mem.peek(a + 1)) for a in range(0xF2B8, 0xF2E8, 2) if mem.peek(a) != 0xFE]
    if not invaders:
        return ''
    low = max(y for x, y in invaders)
    tx = min((x for x, y in invaders if y == low), key=lambda x: abs(x - wx))
    if abs(tx - wx) <= 6:
        return 'J'
    return 'RJ' if tx > wx else 'LJ'


def low_invaders(mem):
    """Zápis do dat: živí vetřelci vložené hry daleko od Wallyho na y `$A0`."""
    wx = mem.peek(0xAB7A)
    out = []
    for a in range(0xF2B8, 0xF2E8, 2):
        x = mem.peek(a)
        if x == 0xFF:
            break
        if x != 0xFE and abs(x - wx) > 0x30:
            out.append([a + 1, 0xA0])
    return out


BOTS = {}


def kind_rooms():
    """místnost → druhy, které v ní jsou"""
    out = {}
    for kind, spec in KINDS.items():
        for room in spec['rooms']:
            out.setdefault(room, []).append(kind)
    return out


def full_game_keys():
    if not os.path.exists(FULL_GAME):
        return None
    return [(count, held) for count, held in json.load(open(FULL_GAME))['keys']]


def scenarios():
    """Záznamy: jméno → scénář `tracerules.record` + `kinds` (čí jsou)."""
    out = {}
    ways = P.entries()
    rooms = kind_rooms()

    def add(name, kinds, keys=None, room=1, x=None, y=None, pokes=None, bot=None, passes=None, leave=None,
            pokes_at=None):
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [], 'keys': keys, 'bot': bot,
                     'passes': passes, 'leave': leave, 'pokes_at': pokes_at, 'kinds': kinds}

    low = [[0xF16A, 0x1A]]
    last = [[0xF16A, 0x1A], [0xAB55, 1]]
    number = 0
    for kind, spec in KINDS.items():
        number += 1
        tag = 'k%02d' % number
        BOTS[tag] = seeker(spec['code'])
        for room in spec['rooms']:
            entries = ways.get(room, [(0x58, 0x98)])[:2]
            for n, (x, y) in enumerate(entries):
                name = '%s_%02d%s' % (tag, room, 'ab'[n])
                add(name, [kind], room=room, x=x, y=y, bot=tag, passes=400)
                for suffix, pokes in STATES.get(room, []):
                    add(name + suffix, [kind], room=room, x=x, y=y, bot=tag, passes=400, pokes=pokes)
            # ztráta života tím druhem a konec hry tím druhem
            x, y = entries[0]
            add('%s_%02dlow' % (tag, room), [kind], room=room, x=x, y=y, bot=tag, passes=500, pokes=low)
            add('%s_%02dlast' % (tag, room), [kind], room=room, x=x, y=y, bot=tag, passes=700, pokes=last)
    # každá místnost: stání a dvě procházky – patří všem druhům místnosti
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x58, 0x98)])[-1]
        add('room%02didle' % room, rooms.get(room, []), [(400, '')], room=room, x=x, y=y)
        for seed in range(2):
            add('room%02dwalk%d' % (room, seed), rooms.get(room, []), P.walk(5000 + room * 4 + seed, 500),
                room=room, x=x, y=y)
    # vložená hra: sedm vln, střílející hráč, který bombám neuhýbá, a hráč,
    # který jen uhýbá (nepřátelé dojdou dolů)
    arcade = ['vložená hra']
    BOTS['brave'], BOTS['dodger'] = brave, dodger
    waves = [(0x75, 0x7A), (0x7B, 0x7F), (0x93, 0x99), (0x99, 0x9B), (0xAD, 0xB3), (0xB3, 0xBB), (0xBB, 0xBF)]
    for n, (first, end) in enumerate(waves):
        pointer = 0xF449 + 2 * (n + 1)
        pokes = [[0xF458, pointer & 255], [0xF459, pointer >> 8], [0xF38B, first], [0xF38C, first + 1],
                 [0xF38D, first], [0xF38E, end]]
        add('arcade%dbrave' % (n + 1), arcade, room=0x15, x=0xB0, y=0x98, pokes=pokes, bot='brave', passes=2500)
        add('arcade%ddodge' % (n + 1), arcade, room=0x15, x=0xB0, y=0x98, pokes=pokes, bot='dodger', passes=1200)
    # vyčištěná vlna a další, život navíc po sedmé, odchod vlevo: hráč M4,
    # který střílí a uhýbá
    BOTS['shooter'] = T.shooter
    for n in (1, 4, 7):
        first, end = waves[n - 1]
        pointer = 0xF449 + 2 * n
        pokes = [[0xF458, pointer & 255], [0xF459, pointer >> 8], [0xF38B, first], [0xF38C, first + 1],
                 [0xF38D, first], [0xF38E, end]]
        add('arcade%dclear' % n, arcade, room=0x15, x=0xB0, y=0x98, pokes=pokes + ([[0xAB55, 2]] if n == 7 else []),
            bot='shooter', passes=4000)
    add('arcadeleave', arcade, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=900, leave=500)
    # pás místnosti 16 donese Wallyho až na mez x `$E8`
    for n, x in enumerate((0xE6, 0xE7, 0xD0)):
        add('beltedge%d' % n, ['pás'], [(120, '')], room=0x10, x=x, y=0x98)
    # zámek místnosti 29: magnet ho odemkne (akce 13 skriptu) a rutina pak
    # běží nad odemčeným
    for n, pokes in enumerate(([[0x89D0, 0x04]], [[0x89D1, 0x04]])):
        add('lockopen%d' % n, ['zámek'],
            [(10, ''), (20, 'R'), (14, 'RJ'), (300, ''), (150, 'R'), (60, 'RJ'), (200, 'L')],
            room=0x1D, x=0x10, y=0x98, pokes=pokes)
    # mimo dosah běžné hry: vetřelci na y `$A0` (zápis do dat v průchodu 60)
    add('arcadelow', arcade, [(5, ''), (14, 'RJ'), (400, '')], room=0x15, x=0xCC, y=0x98,
        pokes_at={60: low_invaders})
    add('arcadelowlast', arcade, [(5, ''), (14, 'RJ'), (400, '')], room=0x15, x=0xCC, y=0x98,
        pokes=[[0xAB55, 1]], pokes_at={60: low_invaders})
    # mimo dosah běžné hry: ztráta života s Wallym vlevo od meze x 8
    for n, x in enumerate((0x00, 0x04, 0x06)):
        add('lifeleft%d' % n, [], [(10, ''), (3, 'R'), (300, ''), (60, 'R')], x=x, y=0x98,
            pokes=[[0xFC60, 1], [0xFC61, 0], [0xF16A, 0x1F]])
    # celá dohraná hra od startu originálu, bez zápisů do dat
    keys = full_game_keys()
    if keys:
        add('fullgame', [], keys)
    return out


def sidecar(name):
    return os.path.join(OUT, 'stats', name + '.json')


def record_named(name):
    """Záznam a vedle něj, co z běhu potřebuje souhrn (průchody, provedené
    instrukce, volání a dotyky kolize)."""
    sc = scenarios()[name]
    saved = T.BOTS
    T.BOTS = dict(saved, **BOTS)
    try:
        count, reads, pcs, scroll, finale, arcade_t, stats = T.record(name, sc, out=OUT)
    finally:
        T.BOTS = saved
    stats['calls'] = {str(k): v for k, v in stats['calls'].items()}
    stats['hits'] = {str(k): v for k, v in stats['hits'].items()}
    json.dump({'passes': count, 'pcs': sorted(pcs), 'stats': stats}, open(sidecar(name), 'w'))
    return name


def load_result(name):
    row = json.load(open(sidecar(name)))
    stats = row['stats']
    stats['calls'] = {int(k): v for k, v in stats['calls'].items()}
    stats['hits'] = {int(k): v for k, v in stats['hits'].items()}
    return row['passes'], set(row['pcs']), stats


def in_ranges(a, ranges):
    return any(lo <= a < hi for lo, hi in ranges)


def text_runs(missed, instr):
    return ' '.join('$%04X-$%04X' % (lo, hi - 1) if hi - lo > 1 else '$%04X' % lo
                    for lo, hi in T.runs(missed, instr))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--keep', action='store_true')
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name, sc in all_sc.items():
            print('%-18s mistnost %2d  %s' % (name, sc['room'], ', '.join(sc['kinds'])))
        print(len(all_sc), 'zaznamu')
        return
    os.makedirs(os.path.join(OUT, 'stats'), exist_ok=True)
    names = args.names or list(all_sc)
    todo = [name for name in names
            if not (args.keep and os.path.exists(sidecar(name)) and os.path.exists(os.path.join(OUT, name + '.json')))]
    from multiprocessing import Pool
    if todo:
        with Pool(min(6, len(todo))) as pool:
            for name in pool.imap_unordered(record_named, todo, chunksize=1):
                pass
    results = {name: load_result(name) for name in names}
    instr = T.game_instructions()
    total_pcs, passes = set(), 0
    for count, pcs, stats in results.values():
        total_pcs |= pcs
        passes += count

    def coverage(ranges, record_names):
        mine = [a for a in instr if in_ranges(a, ranges)]
        pcs = set()
        for name in record_names:
            pcs |= results[name][1]
        return mine, [a for a in mine if a not in pcs]

    table = []
    print('\n%-18s %7s %8s %9s %8s %6s %6s  %s' % ('druh', 'záznamů', 'průchodů', 'volání', 'dotyků', 'životů', 'konců', 'instrukcí'))
    for kind, spec in KINDS.items():
        own = [name for name in names if kind in all_sc[name]['kinds']]
        mine, missed = coverage(spec['code'], own)
        calls = hits = lost = ends = count = 0
        for name in own:
            stats = results[name][2]
            count += results[name][0]
            calls += sum(n for caller, n in stats['calls'].items() if in_ranges(caller, spec['code']))
            hits += sum(n for caller, n in stats['hits'].items() if in_ranges(caller, spec['code']))
            lost += stats['lost']
            ends += stats['end'] == 'title'
        table.append({'kind': kind, 'code': spec['code'], 'rooms': spec['rooms'], 'records': len(own),
                      'passes': count, 'calls': calls, 'hits': hits, 'lost': lost, 'ends': ends,
                      'instructions': len(mine), 'covered': len(mine) - len(missed), 'missed': missed})
        print('%-18s %7d %8d %9d %8d %6d %6d  %d z %d%s'
              % (kind, len(own), count, calls, hits, lost, ends, len(mine) - len(missed), len(mine),
                 '  neprovedené: ' + text_runs(missed, instr) if missed else ''))
    shared = []
    for what, ranges in SHARED.items():
        mine, missed = coverage(ranges, names)
        shared.append({'kind': what, 'code': ranges, 'instructions': len(mine),
                       'covered': len(mine) - len(missed), 'missed': missed})
        print('%-18s %s %d z %d%s' % (what, ' ' * 50, len(mine) - len(missed), len(mine),
                                      '  neprovedené: ' + text_runs(missed, instr) if missed else ''))
    code = [r for spec in KINDS.values() for r in spec['code']] + [r for ranges in SHARED.values() for r in ranges]
    mine, missed = coverage(code, names)
    print('kód nepřátel celkem: %d z %d instrukcí' % (len(mine) - len(missed), len(mine)))
    game_missed = [a for a in instr if a not in total_pcs]
    print('kód hry ze záznamů M5: %d z %d instrukcí%s'
          % (len(instr) - len(game_missed), len(instr),
             '  neprovedené: ' + text_runs(game_missed, instr) if game_missed else ''))
    reach = {}
    for address, what in OUT_OF_REACH.items():
        reach['%04X' % address] = address in total_pcs
        print('mimo dosah běžné hry $%04X (%s): %s' % (address, what, 'provedeno' if address in total_pcs else 'NE'))
    full = None
    if 'fullgame' in results:
        stats = results['fullgame'][2]
        full = {'passes': results['fullgame'][0], 'won': stats['won'], 'end': stats['end'],
                'lost': stats['lost']}
        print('celá hra od startu: %d průchodů, konec %s, výhra %s, ztracených životů %d'
              % (full['passes'], full['end'], full['won'], full['lost']))
    if not args.names:
        json.dump({'records': names, 'passes': passes, 'kinds': table, 'shared': shared,
                   'enemyInstructions': len(mine), 'enemyCovered': len(mine) - len(missed),
                   'enemyMissed': missed, 'gameInstructions': len(instr),
                   'gameCovered': len(instr) - len(game_missed), 'gameMissed': game_missed,
                   'outOfReach': reach, 'fullGame': full,
                   'recordKinds': {name: all_sc[name]['kinds'] for name in names}},
                  open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/entities/' % (len(names), passes))


if __name__ == '__main__':
    main()
