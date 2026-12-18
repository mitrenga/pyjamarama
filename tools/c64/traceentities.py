#!/usr/bin/env python3
"""Nepřátelé a zařízení originálu C64 **po druzích** → `build/c64/entities/*.json`.

    ./tools/c64/traceentities.py [--list] [--keep] [záznam …]

`--keep` nahraje jen záznamy, které v `build/c64/entities/` ještě nejsou (po
přidání scénáře nebo po `tools/c64/mkfullgame.py`); ostatní vezme z disku.

Nadstavba `tools/c64/tracerules.py`: originál běží v simulátoru 6502 sám,
**bez záplat kódu**, záznam má stejný tvar (průchod po průchodu: klávesy,
události v pořadí, všechny zápisy, registry VIC) a přehrává ho
`tools/c64/matchentities.mjs`. Jiné jsou scénáře – C64-M5 dokládá každý druh
zvlášť:

- **druh × místnost × vchod**: hráč `seeker` jde za nepřítelem toho druhu
  (polohy bere z volání dotyku `$44EF` minulého průchodu – podle toho, která
  rutina dotyk volala) a nechá se zasahovat; totéž s málem energie (ztráta
  života tím druhem) a s posledním životem (konec hry tím druhem)
- **stavy, které druh čte** (zápisy do dat před stavbou místnosti): helma
  u padajících sprajtů místnosti 15, nůžky a vypínač u balonu místnosti 9,
  zalité pasti, hasicí přístroj u plamene, magnet u dveří, nabitá pistole
  na Měsíci, ovladač pásu
- **každá místnost**: stání a dvě náhodné procházky
- **vložená hra**: každá ze sedmi vln s hráčem, který střílí a bombám
  neuhýbá, a s hráčem, který jen uhýbá
- **jídlo**: všech sedm kusů seznamu v obou místnostech, hráč jde k němu
- **místa mimo dosah běžné hry** (zápis do dat – před místností, nebo
  uprostřed záznamu, `pokes_at`): útočníci vložené hry až dole (`$8C29`),
  ztráta života s Wallym vlevo od meze x 7 (`$43B1`)
- **celá dohraná hra od startu originálu** (`fullgame`): klávesy z
  `tools/c64/fullgame.json`, které našel `tools/c64/mkfullgame.py` – bez
  jediného zápisu do dat

Vypíše **pokrytí instrukcí kódu nepřátel po rutinách** – u každého druhu
z jeho vlastních záznamů – a kolik volání dotyku a zásahů každý druh měl.
`build/c64/entities/index.json` je vstup `tools/c64/matchentities.mjs`,
`reads.json` (adresy dat, která hra četla) vstup `tools/c64/dumpgame.py`.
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
WALLY_X, WALLY_Y, ROOM = 0x13, 0x14, 0x1C
FLAG71 = 0x8A71                  # vypínač balonu místnosti 9
ARCADE_Y = 0x8A7F                # o kolik útočníci vložené hry sestoupili

# druh → rutiny (od, do) a místnosti, ve kterých ho rutina místnosti volá
# (tabulka `$7EA4` / `$7EC9`, `app/c64/gameRules.js` `roomRoutine7E93`)
KINDS = {
    'balon':            {'code': [(0x8321, 0x83AC)], 'rooms': [0]},
    'lezec':            {'code': [(0x80C3, 0x815E)], 'rooms': [1, 7]},
    'skákající':        {'code': [(0x843A, 0x84C8)], 'rooms': [2, 11, 12, 14, 17]},
    'vyskakující':      {'code': [(0x8714, 0x8787)], 'rooms': [2, 9, 12, 13, 16, 20, 24, 27]},
    'běžci':            {'code': [(0x89A6, 0x8A60)], 'rooms': [3]},
    'chodci':           {'code': [(0x84CE, 0x8543)], 'rooms': [4, 8, 19]},
    'míč':              {'code': [(0x864D, 0x86FA)], 'rooms': [5, 10, 18, 21, 29]},
    'pasti':            {'code': [(0x8296, 0x8321)], 'rooms': [6]},
    'balon s výtahem':  {'code': [(0x83AC, 0x8430)], 'rooms': [9]},
    'padající':         {'code': [(0x8545, 0x85A7)], 'rooms': [15]},
    'pás':              {'code': [(0x88C8, 0x88E8), (0x7FA5, 0x8002)], 'rooms': [16]},
    'šikmo létající':   {'code': [(0x85B4, 0x8649)], 'rooms': [22, 23]},
    'vetřelci Měsíce':  {'code': [(0x801C, 0x80C0)], 'rooms': [25]},
    'lis':              {'code': [(0x886D, 0x88C8)], 'rooms': [26, 27]},
    'kapky':            {'code': [(0x88F4, 0x8963)], 'rooms': [28]},
    'plamen':           {'code': [(0x8964, 0x899F)], 'rooms': [28]},
    'dveře':            {'code': [(0x8232, 0x8296)], 'rooms': [29]},
    'vložená hra':      {'code': [(0x8A60, 0x8A70), (0x8B06, 0x8B45), (0x8B4A, 0x8C83), (0x8C94, 0x8D12),
                                  (0x8D13, 0x8D4E), (0x8D50, 0x8DF2), (0x8E05, 0x8E8B), (0x8E94, 0x8F67)],
                         'rooms': []},
}
# společné všem: dotyk, rozcestník rutin místností s jejich seznamy volání
SHARED = {
    'dotyk $44EF':      [(0x44EF, 0x4512)],
    'rutiny místností': [(0x7E93, 0x7FA5)],
}
# místa, která běžná hra nedosáhne a C64-M5 je dokládá ze zápisu do dat
OUT_OF_REACH = {0x8C29: 'útočníci vložené hry až dole', 0x43B1: 'ztráta života vlevo od meze x 7'}

# stavy, které rutiny čtou: místnost → [(přípona, zápisy)]
P1, P2, OBJ = T.POCKET1, T.POCKET2, T.ROOM_OBJECT
STATES = {
    6: [('w', [[T.FLAG73, 1], [P1, 0x10]]), ('p', [[T.FLAG73, 1], [OBJ + 6, 0x10]]), ('f', [[T.FLAG73, 1]]),
        ('b', [[P2, 0x10]])],
    9: [('s', [[P1, 0x11], [FLAG71, 1]]), ('t', [[P2, 0x11], [FLAG71, 1]]), ('h', [[FLAG71, 1]]),
        ('c', [[P1, 0x11]])],
    15: [('h', [[P1, 0x0F]]), ('i', [[P2, 0x0F]])],
    16: [('c', [[P1, 0x12]]), ('d', [[P2, 0x12]])],
    25: [('g', [[P1, 0x0D], [T.FLAG72, 1]]), ('e', [[P1, 0x0D]]), ('h', [[P2, 0x0D], [T.FLAG72, 1]]),
         ('l', [[OBJ + 25, 0x0D], [T.FLAG72, 1]]), ('k', [[OBJ + 25, 0x0D]])],
    28: [('x', [[P1, 0x0A]]), ('y', [[P2, 0x0A]])],
    29: [('m', [[P1, 0x04]]), ('n', [[P2, 0x04]])],
}


def seeker(ranges):
    """Hráč, který jde za nejbližším nepřítelem z rutin `ranges` (bez nich
    za kterýmkoli) a nechá se zasahovat; bez nepřátel přechází sem a tam."""
    def bot(m, index, state):
        wx, wy = m.mem[WALLY_X], m.mem[WALLY_Y]
        if m.mem[T.ARCADE_FLAG]:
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


def dodger(m, index, state):
    """Hráč vložené hry, který nestřílí: jde ke vchodu a pak jen uhýbá bombám."""
    held = T.shooter(m, index, state)
    if not m.mem[T.ARCADE_FLAG]:
        return held
    return held.replace('J', '')


def brave(m, index, state):
    """Hráč vložené hry, který střílí a bombám neuhýbá."""
    if not m.mem[T.ARCADE_FLAG]:
        return T.shooter(m, index, state)
    wx = m.mem[WALLY_X]
    invaders = [(m.mem[T.INVADERS_X + n], m.mem[T.INVADERS_Y + n]) for n in range(24)
                if m.mem[T.INVADERS_X + n] != 0xFE]
    if not invaders:
        return ''
    low = max(y for x, y in invaders)
    tx = min((x for x, y in invaders if y == low), key=lambda x: abs(x - wx))
    if abs(tx - wx) <= 6:
        return 'J'
    return 'RJ' if tx > wx else 'LJ'


def eater(m, index, state):
    """Hráč, který jde k jídlu místnosti (seznam `$8789`, sloupce `$8797`)."""
    n = m.mem[T.FOOD_INDEX]
    if m.mem[0x8789 + n] != m.mem[ROOM]:
        n += 7
    fx, wx = m.mem[0x8797 + n], m.mem[WALLY_X]
    if wx in (fx, fx - 1):
        return ''
    return 'R' if wx < fx else 'L'


def low_invaders(m):
    """Zápis do dat: útočníci vložené hry sestoupí až dolů (`$8A7F`)."""
    return [[ARCADE_Y, 0x30]]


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

    low = [[T.GLASS, 0x1A]]
    last = [[T.GLASS, 0x1A], [T.LIVES, 1]]
    number = 0
    for kind, spec in KINDS.items():
        number += 1
        tag = 'k%02d' % number
        BOTS[tag] = seeker(spec['code'])
        for room in spec['rooms']:
            entries = ways.get(room, [(0x62, 0x98)])[:2]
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
        x, y = ways.get(room, [(0x62, 0x98)])[-1]
        add('room%02didle' % room, rooms.get(room, []), [(400, '')], room=room, x=x, y=y)
        for seed in range(2):
            add('room%02dwalk%d' % (room, seed), rooms.get(room, []), P.walk(5000 + room * 4 + seed, 500),
                room=room, x=x, y=y)
    # vložená hra: sedm vln, střílející hráč, který bombám neuhýbá, a hráč,
    # který jen uhýbá (útočníci dojdou dolů)
    arcade = ['vložená hra']
    BOTS['brave'], BOTS['dodger'] = brave, dodger
    waves = [(0x75, 0x7A), (0x7B, 0x7F), (0x93, 0x99), (0x99, 0x9B), (0xAD, 0xB3), (0xB3, 0xBB), (0xBB, 0xBF)]

    def wave(n):
        first, end = waves[n - 1]
        return [[T.WAVE, n], [T.WAVE_SHAPES, first], [T.WAVE_SHAPES + 1, first + 1],
                [T.WAVE_SHAPES + 2, first], [T.WAVE_SHAPES + 3, end]]
    for n in range(1, 8):
        add('arcade%dbrave' % n, arcade, room=0x15, x=0xB0, y=0x98, pokes=wave(n), bot='brave', passes=2500)
        add('arcade%ddodge' % n, arcade, room=0x15, x=0xB0, y=0x98, pokes=wave(n), bot='dodger', passes=1200)
    # vyčištěná vlna a další, život navíc po sedmé, odchod vlevo: hráč
    # C64-M4, který střílí a uhýbá
    BOTS['shooter'] = T.shooter
    for n in (1, 4, 7):
        add('arcade%dclear' % n, arcade, room=0x15, x=0xB0, y=0x98,
            pokes=wave(n) + ([[T.LIVES, 2]] if n == 7 else []), bot='shooter', passes=4000)
    add('arcadeleave', arcade, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=900, leave=500)
    # pás místnosti 16 donese Wallyho až na pravý kraj
    for n, x in enumerate((0xE6, 0xE7, 0xD0)):
        add('beltedge%d' % n, ['pás'], [(120, '')], room=0x10, x=x, y=0x98)
    # dveře místnosti 29: magnet je odemkne (akce 13 skriptu) a rutina pak
    # běží nad odemčenými
    for n, pokes in enumerate(([[P1, 0x04]], [[P2, 0x04]])):
        add('lockopen%d' % n, ['dveře'],
            [(10, ''), (20, 'R'), (14, 'RJ'), (300, ''), (150, 'R'), (60, 'RJ'), (200, 'L')],
            room=0x1D, x=0x10, y=0x98, pokes=pokes)
    # jídlo: ★ start hry ukazatel `$87B3` nuluje až za vstupem do místnosti
    # (`$4B39`), takže ho zápis před stavbou místnosti nenastaví – zapisuje
    # se před prvním průchodem. Všech sedm kusů v obou místnostech seznamu
    # `$8789`; po sedmém se ukazatel vrací na začátek (`$87F8`)
    BOTS['eater'] = eater
    image = S.image_start()
    for n in range(14):
        room, fx = image[0x8789 + n], image[0x8797 + n]
        add('food%d%s' % (n % 7, 'ab'[n // 7]), rooms.get(room, []), room=room,
            x=fx - 0x30 if fx >= 0x60 else fx + 0x30, y=0x98, bot='eater', passes=200,
            pokes=[[T.GLASS, 0x14]], pokes_at={0: [[T.FOOD_INDEX, n % 7]]})
    # jídlo přeskočené: Wally nad ním není na podlaze (`$87DF`)
    for n, x in enumerate((0xB0, 0xB8, 0xC0)):
        add('foodjump%d' % n, rooms.get(2, []), [(2, 'R'), (1, 'RJ'), (40, ''), (30, 'L')], room=2, x=x, y=0x98,
            pokes=[[T.GLASS, 0x14]])
    # balon místnosti 9 bere Wallyho s nůžkami ze dvou sloupců, `$18` a `$19`:
    # lichý sloupec je z běžných vchodů mimo krok chůze
    for n, (x, steps) in enumerate(((0x31, 12), (0x30, 12), (0x33, 12))):
        add('lift9odd%d' % n, ['balon s výtahem'], [(5, ''), (steps, 'L'), (250, ''), (60, 'R')], room=9, x=x, y=0x98,
            pokes=[[P1, 0x11], [FLAG71, 1]])
    # pás při ztrátě života v jeho místnosti (`$88CD`)
    add('beltlow', ['pás'], [(300, '')], room=0x10, x=0x40, y=0x98,
        pokes=[[T.STEPS_LEFT, 1], [T.GLASS, 0x1F], [P1, 0x12]])
    # mimo dosah běžné hry: útočníci vložené hry až dole (zápis do dat
    # v průchodu 60)
    add('arcadelow', arcade, [(5, ''), (2, 'R'), (14, 'RJ'), (400, '')], room=0x15, x=0xC8, y=0x98,
        pokes_at={60: low_invaders})
    add('arcadelowlast', arcade, [(5, ''), (2, 'R'), (14, 'RJ'), (400, '')], room=0x15, x=0xC8, y=0x98,
        pokes=[[T.LIVES, 1]], pokes_at={60: low_invaders})
    # mimo dosah běžné hry: ztráta života s Wallym vlevo od meze x 7
    for n, x in enumerate((0x00, 0x04, 0x06)):
        add('lifeleft%d' % n, [], [(10, ''), (3, 'R'), (300, ''), (60, 'R')], x=x, y=0x98,
            pokes=[[T.STEPS_LEFT, 1], [T.GLASS, 0x1F]])
    # celá dohraná hra od startu originálu, bez zápisů do dat
    keys = full_game_keys()
    if keys:
        add('fullgame', [], keys)
    return out


def sidecar(name):
    return os.path.join(OUT, 'stats', name + '.json')


def record_named(name):
    """Záznam a vedle něj, co z běhu potřebuje souhrn (průchody, provedené
    instrukce, volání a zásahy dotyku)."""
    sc = scenarios()[name]
    saved = T.BOTS
    T.BOTS = dict(saved, **BOTS)
    try:
        count, reads, pcs, scroll, finale, arcade_c, plain, stats = T.record(name, sc, out=OUT)
    finally:
        T.BOTS = saved
    stats['calls'] = {str(k): v for k, v in stats['calls'].items()}
    stats['hits'] = {str(k): v for k, v in stats['hits'].items()}
    json.dump({'passes': count, 'pcs': sorted(pcs), 'stats': stats, 'reads': sorted(reads)},
              open(sidecar(name), 'w'))
    return name


def load_result(name):
    row = json.load(open(sidecar(name)))
    stats = row['stats']
    stats['calls'] = {int(k): v for k, v in stats['calls'].items()}
    stats['hits'] = {int(k): v for k, v in stats['hits'].items()}
    return row['passes'], set(row['pcs']), stats, set(row['reads'])


def in_ranges(a, ranges):
    return any(lo <= a < hi for lo, hi in ranges)


def text_runs(missed, instr):
    return ' '.join('$%04X-$%04X' % (lo, hi) if hi != lo else '$%04X' % lo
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
    reads = set()
    for count, pcs, stats, read in results.values():
        total_pcs |= pcs
        passes += count
        reads |= read

    def coverage(ranges, record_names):
        mine = [a for a in instr if in_ranges(a, ranges)]
        pcs = set()
        for name in record_names:
            pcs |= results[name][1]
        return mine, [a for a in mine if a not in pcs]

    table = []
    print('\n%-18s %7s %8s %9s %8s %6s %6s  %s' % ('druh', 'záznamů', 'průchodů', 'volání', 'zásahů', 'životů', 'konců', 'instrukcí'))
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
    print('kód hry ze záznamů C64-M5: %d z %d instrukcí%s'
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
        # adresy dat, která hra v záznamech četla – vstup `tools/c64/dumpgame.py`
        json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump({'records': names, 'passes': passes, 'kinds': table, 'shared': shared,
                   'enemyInstructions': len(mine), 'enemyCovered': len(mine) - len(missed),
                   'enemyMissed': missed, 'gameInstructions': len(instr),
                   'gameCovered': len(instr) - len(game_missed), 'gameMissed': game_missed,
                   'outOfReach': reach, 'fullGame': full,
                   'recordKinds': {name: all_sc[name]['kinds'] for name in names}},
                  open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/c64/entities/' % (len(names), passes))


if __name__ == '__main__':
    main()
