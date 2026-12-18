#!/usr/bin/env python3
"""Nepřátelé a zařízení originálu CPC **po druzích** → `build/cpc/entities/*.json`.

    ./tools/cpc/traceentities.py [--list] [--keep] [záznam …]

`--keep` nahraje jen záznamy, které v `build/cpc/entities/` chybí nebo mají
jiný scénář; ostatní vezme z disku.

Nadstavba `tools/cpc/tracerules.py`: originál běží v simulátoru Z80
s firmwarem sám, **bez záplat kódu**, záznam má stejný tvar (průchod po
průchodu: klávesy, zápisy, videopaměť, volání firmwaru, otisky uprostřed
průchodu) a přehrává ho `tools/cpc/matchentities.mjs`. Jiné jsou scénáře –
CPC-M5 dokládá každý druh zvlášť:

- **druh × místnost × vchod**: hráč `seeker` jde za nepřítelem toho druhu
  (polohy bere z volání dotyku `$2429` minulého průchodu – podle toho, která
  rutina dotyk volala) a nechá se zasahovat; totéž s málem energie (ztráta
  života tím druhem) a s posledním životem (konec hry tím druhem)
- **stavy, které druh čte** (zápisy do dat před stavbou místnosti): helma
  u kapky místnosti 15, nůžky u balonu místnosti 9, zalité mucholapky
  a kbelík, hasicí přístroj u plamene, magnet u zámku, pistole a příznak
  na Měsíci, ovladač pásu
- **každá místnost**: stání a dvě náhodné procházky
- **vložená hra**: každá ze sedmi vln s hráčem, který střílí a bombám
  neuhýbá, a s hráčem, který jen uhýbá
- **jídlo**: všech sedm kusů seznamu v obou místnostech, hráč jde k němu
- **místa mimo dosah běžné hry** zápisem do dat uprostřed záznamu
  (`mid`): nepřátelé vložené hry až dole (`$54E4`)
- **celá dohraná hra od startu originálu** (`fullgame`), je-li
  `tools/cpc/fullgame.json` (`tools/cpc/mkfullgame.py`) – bez zápisu do dat

Vypíše **pokrytí instrukcí kódu nepřátel po rutinách** – u každého druhu
z jeho vlastních záznamů – a kolik volání dotyku, zásahů a ztracených
životů každý druh měl. `build/cpc/entities/index.json` je vstup
`tools/cpc/matchentities.mjs`, `reads.json` vstup `tools/cpc/dumpgame.py`.
"""
import argparse, collections, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as T                                            # noqa: E402

OUT = os.path.join(S.L.BUILD, 'entities')
STAT = os.path.join(OUT, 'stat')
FULL_GAME = os.path.join(HERE, 'fullgame.json')
TOUCH, TOUCH_HIT, LIFE_LOST, WON = 0x2429, 0x2440, 0x3ED7, 0x3399
OBJECT = lambda room: 0x24FB + 3 * room + 2       # předmět místnosti
P1, P2 = T.POCKET1, T.POCKET2

# druh → rutiny (od, do) a místnosti, ve kterých ho rutina místnosti volá
# (tabulka `$452C`, úseky `$4578`–`$464D`)
KINDS = {
    'balon':            {'code': [(0x48EF, 0x4978)], 'rooms': [0]},
    'lezec':            {'code': [(0x4EB7, 0x4F4E)], 'rooms': [1, 7]},
    'skákající':        {'code': [(0x4AB8, 0x4B4D)], 'rooms': [2, 11, 12, 14, 17]},
    'vyskakující':      {'code': [(0x52AA, 0x5381)], 'rooms': [2, 9, 12, 13, 16, 24, 27]},
    'běžci':            {'code': [(0x4C7A, 0x4D38)], 'rooms': [3]},
    'chodci':           {'code': [(0x4F4E, 0x4FF4)], 'rooms': [4, 8, 19]},
    'míč':              {'code': [(0x51F6, 0x52AA)], 'rooms': [5, 10, 18, 21, 29]},
    'mucholapky':       {'code': [(0x4B4D, 0x4BFB)], 'rooms': [6]},
    'balon s výtahem':  {'code': [(0x49D5, 0x4A64)], 'rooms': [9]},
    'kapka':            {'code': [(0x4BFB, 0x4C7A)], 'rooms': [15]},
    'pás':              {'code': [(0x4703, 0x472E), (0x4A64, 0x4AAE)], 'rooms': [16]},
    'šikmo létající':   {'code': [(0x4FF4, 0x50B2)], 'rooms': [22, 23]},
    'vetřelci Měsíce':  {'code': [(0x50D7, 0x51A7)], 'rooms': [25]},
    'píst':             {'code': [(0x4DA4, 0x4E11)], 'rooms': [26, 27]},
    'kapky':            {'code': [(0x4737, 0x47D4)], 'rooms': [28]},
    'plamen':           {'code': [(0x47D4, 0x48EF)], 'rooms': [28]},
    'zámek':            {'code': [(0x466A, 0x4703)], 'rooms': [29]},
    'vložená hra':      {'code': [(0x4632, 0x464E), (0x539C, 0x57F0)], 'rooms': []},
}
# společné všem: dotyk, rozcestník rutin místností s úseky volání, jídlo
SHARED = {
    'dotyk $2429':      [(0x2429, 0x2457)],
    'rutiny místností': [(0x4578, 0x4632), (0x464E, 0x466A)],
    'jídlo $4E3E':      [(0x4E3E, 0x4EB7)],
}
# ★ instrukce, kterou hra provést nemůže: pravý kraj pásu místnosti 16
# (`LD A,$E8` pro x ≥ `$E8`) – obrazovka CPC končí na x `$9F` a východ
# místnosti je na `$9B`; je to zbytek verze ZX
UNREACHABLE = {0x4724: 'pravý kraj pásu místnosti 16 za obrazovkou'}
# místa, která běžná hra nedosáhne a CPC-M5 je dokládá ze zápisu do dat
OUT_OF_REACH = {0x54E4: 'nepřátelé vložené hry až dole'}

# stavy, které rutiny čtou: místnost → [(přípona, zápisy)]
STATES = {
    6: [('w', [[T.FLAG_AA, 1], [P1, 0x10]]), ('p', [[T.FLAG_AA, 1], [OBJECT(6), 0x10]]), ('f', [[T.FLAG_AA, 1]]),
        ('b', [[P2, 0x10]]), ('q', [[T.FLAG_AA, 1], [P2, 0x10]])],
    9: [('s', [[P1, 0x11]]), ('t', [[P2, 0x11]])],
    15: [('h', [[P1, 0x0F]]), ('i', [[P2, 0x0F]])],
    16: [('c', [[P1, 0x12]]), ('d', [[P2, 0x12]])],
    25: [('g', [[P1, 0x0D], [T.FLAG_A9, 1]]), ('e', [[P1, 0x0D]]), ('h', [[P2, 0x0D], [T.FLAG_A9, 1]]),
         ('l', [[OBJECT(25), 0x0D], [T.FLAG_A9, 1]]), ('k', [[OBJECT(25), 0x0D]])],
    28: [('x', [[P1, 0x0A]]), ('y', [[P2, 0x0A]])],
    29: [('m', [[P1, 0x04]]), ('n', [[P2, 0x04]])],
}

# co běh zrovna vidí (plní pasti `watch`, čte hráč `seeker` a souhrn)
SEEN = {'now': [], 'calls': collections.Counter(), 'hits': collections.Counter(), 'lost': 0}


def watch(m):
    """Pasti na dotyk `$2429`, zásah `$2440` a ztrátu života `$3ED7`."""
    ram = m.mem.ram
    SEEN['now'] = []
    SEEN['calls'] = collections.Counter()
    SEEN['hits'] = collections.Counter()
    SEEN['lost'] = 0

    def caller():
        s = m.r[S.SP]
        return ram[s] | ram[(s + 1) & 0xFFFF] << 8

    def touch(mm):
        c = caller()
        SEEN['calls'][c] += 1
        SEEN['now'].append((m.r[cpcemu.L], m.r[cpcemu.H], c))
        del SEEN['now'][:-48]

    def hit(mm):
        SEEN['hits'][caller()] += 1

    def lost(mm):
        SEEN['lost'] += 1

    m.traps[TOUCH] = touch
    m.traps[TOUCH_HIT] = hit
    m.traps[LIFE_LOST] = lost
    return m


def seeker(ranges):
    """Hráč, který jde za nejbližším nepřítelem z rutin `ranges` (bez nich
    za kterýmkoli) a nechá se zasahovat; bez nepřátel přechází sem a tam."""
    def bot(ram, index, state):
        wx, wy = ram[T.X], ram[T.Y]
        if ram[T.IN_ARCADE]:
            return ''
        seen, SEEN['now'] = SEEN['now'], []
        if seen:
            state['enemies'] = seen
        seen = state.get('enemies') or []
        mine = [(x, y) for x, y, c in seen if any(lo <= c < hi for lo, hi in ranges)]
        if not mine:
            mine = [(x, y) for x, y, c in seen]
        if not mine:
            return 'R' if (index // 48) % 2 == 0 else 'L'
        tx, ty = min(mine, key=lambda p: abs(p[0] - wx))
        jump = 'J' if ty < wy - 0x14 and index % 24 == 0 else ''
        if abs(tx - wx) <= 2:
            return jump
        return ('R' if tx > wx else 'L') + (jump if abs(tx - wx) < 0x14 else '')
    return bot


def brave(ram, index, state):
    """Hráč vložené hry, který střílí a bombám neuhýbá."""
    if not ram[T.IN_ARCADE]:
        return T.shooter(ram, index, state)
    wx = ram[T.X]
    invaders = [(ram[a], ram[a + 1]) for a in range(T.INVADERS, T.INVADERS + 24, 2) if ram[a] != 0xFE]
    if not invaders:
        return ''
    low = max(y for x, y in invaders)
    tx = min((x for x, y in invaders if y == low), key=lambda x: abs(x - wx))
    if abs(tx - wx) <= 4:
        return 'J'
    return 'RJ' if tx > wx else 'LJ'


def eater(ram, index, state):
    """Hráč, který jde k jídlu místnosti a zpět: kus seznamu `$4E11`, na
    který ukazuje `($4E3C)`, nebo ten o `$16` bajtů dál."""
    pointer = ram[T.FOOD] | ram[T.FOOD + 1] << 8
    if ram[pointer] != ram[T.ROOM]:
        pointer += 0x16
    fx, wx = ram[pointer + 1], ram[T.X]
    if state.get('eaten') or abs(wx - fx) <= 1:
        state['eaten'] = True
        return 'L' if index % 80 < 40 else 'R'
    return 'R' if wx < fx else 'L'


BOTS = {'brave': brave, 'eater': eater}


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

    def add(name, kinds, keys=None, room=1, x=None, y=None, pokes=None, late=None, bot=None, passes=None,
            leave=None, mid=None, keymap=0):
        late = list(late or [])
        if x is not None:
            late += [[T.X, x], [T.Y, y]]
        out[name] = {'pokes': [[T.ROOM, room]] + list(pokes or []), 'late': late, 'keys': keys, 'keymap': keymap,
                     'bot': bot, 'passes': passes, 'leave': leave, 'kinds': kinds}
        if mid:
            out[name]['mid'] = mid

    low = [[T.GLASS, 0x1C]]
    number = 0
    for kind, spec in KINDS.items():
        number += 1
        tag = 'k%02d' % number
        BOTS[tag] = seeker(spec['code'])
        for room in spec['rooms']:
            entries = ways.get(room, [(0x40, 0x98)])[:2]
            for n, (x, y) in enumerate(entries):
                name = '%s_%02d%s' % (tag, room, 'ab'[n])
                add(name, [kind], room=room, x=x, y=y, bot=tag, passes=400, keymap=(number + n) % 5)
                for suffix, pokes in STATES.get(room, []):
                    add(name + suffix, [kind], room=room, x=x, y=y, bot=tag, passes=400, pokes=pokes)
            # ztráta života tím druhem a konec hry tím druhem
            x, y = entries[0]
            add('%s_%02dlow' % (tag, room), [kind], room=room, x=x, y=y, bot=tag, passes=500, pokes=low)
            add('%s_%02dlast' % (tag, room), [kind], room=room, x=x, y=y, bot=tag, passes=700, pokes=low,
                late=[[T.LIVES, 1]])
    # každá místnost: stání a dvě procházky – patří všem druhům místnosti
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x40, 0x98)])[-1]
        add('room%02didle' % room, rooms.get(room, []), [(400, '')], room=room, x=x, y=y)
        for seed in range(2):
            add('room%02dwalk%d' % (room, seed), rooms.get(room, []), P.walk(5000 + room * 4 + seed, 500),
                room=room, x=x, y=y, keymap=(room + seed) % 5)
    # ztráta života časem v každé místnosti (sklenice skoro plná, čas
    # `($57F0)` na konci): rutina místnosti běží i přes ni a Wally se vrací
    # na místo místnosti z tabulek `$4146` / `$416C`. Druhy bez dotyku
    # (balony, pás, zámek) jinou ztrátu života nemají – u nich i s posledním
    tired = T.word(T.TIME, 2) + [[T.GLASS, 0x1F]]
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x40, 0x98)])[0]
        add('tired%02d' % room, rooms.get(room, []), [(10, ''), (30, 'R'), (30, 'L'), (300, ''), (40, 'R'), (40, 'L')],
            room=room, x=x, y=y, pokes=tired)
        if room in (0, 9, 16, 29):
            add('tired%02dlast' % room, rooms.get(room, []), [(10, ''), (30, 'R'), (30, 'L'), (300, '')],
                room=room, x=x, y=y, pokes=tired, late=[[T.LIVES, 1]])
    # vložená hra: sedm vln, střílející hráč, který bombám neuhýbá, a hráč,
    # který jen uhýbá (nepřátelé dojdou dolů)
    arcade = ['vložená hra']
    waves = [(0x75, 0x7A), (0x7B, 0x7F), (0x93, 0x99), (0x99, 0x9B), (0xAD, 0xB3), (0xB3, 0xBB), (0xBB, 0xBF)]

    def wave(n):
        first, last = waves[n - 1]
        return T.word(T.WAVE, T.WAVES + 2 * n) + T.word(T.WAVE_COLOUR, 0x555C + n - 1) \
            + [[T.SHAPES, first], [T.SHAPES + 1, first + 1], [T.SHAPES + 2, first], [T.SHAPES + 3, last]]
    for n in range(1, 8):
        add('arcade%dbrave' % n, arcade, room=0x15, x=0x60, y=0x98, pokes=wave(n), bot='brave', passes=1500)
        add('arcade%ddodge' % n, arcade, room=0x15, x=0x60, y=0x98, pokes=wave(n), bot='dodger', passes=900)
    # vyčištěná vlna a další, odchod vlevo: hráč
    # CPC-M4, který střílí a uhýbá
    for n in (1, 4, 7):
        add('arcade%dclear' % n, arcade, room=0x15, x=0x60, y=0x98, pokes=wave(n), bot='shooter', passes=2500)
    # po sedmé vlně život navíc (`$5584`), jen když jich Wally nemá tři
    add('arcade7lives', arcade, room=0x15, x=0x60, y=0x98, pokes=wave(7), bot='shooter', passes=2500,
        late=[[T.LIVES, 2]])
    add('arcadeleave', arcade, room=0x15, x=0x60, y=0x98, bot='shooter', passes=900, leave=400)
    add('arcadelast', arcade, room=0x15, x=0x60, y=0x98, bot='brave', passes=3000, late=[[T.LIVES, 1]])
    # mimo dosah běžné hry: nepřátelé vložené hry až dole (zápis do dat
    # v průchodu 60 – spodní řada na y `$9E`)
    bottom = {'60': [[0x5394, 0x9E], [0x5396, 0x9E], [0x5398, 0x9E]]}
    add('arcadelow', arcade, [(5, ''), (14, 'RJ'), (400, '')], room=0x15, x=0x78, y=0x98, mid=bottom)
    add('arcadelowlast', arcade, [(5, ''), (14, 'RJ'), (400, '')], room=0x15, x=0x78, y=0x98, mid=bottom,
        late=[[T.LIVES, 1]])
    # zámek místnosti 29: magnet ho odemkne (akce 13 skriptu) a rutina pak
    # běží nad odemčeným
    for n, pokes in enumerate(([[P1, 0x04]], [[P2, 0x04]])):
        add('lockopen%d' % n, ['zámek'], [(10, ''), (14, 'R'), (14, 'RJ'), (300, ''), (80, 'R'), (60, 'RJ'), (100, 'L')],
            room=0x1D, x=0x0B, y=0x98, pokes=pokes)
    # balon místnosti 9 s nůžkami: Wally pod něj z obou stran a z obou
    # sloupců, ve kterých ho balon bere
    for n, (x, keys) in enumerate(((0x30, 'L'), (0x31, 'L'), (0x0C, 'R'), (0x0D, 'R'))):
        add('lift9%d' % n, ['balon s výtahem'], [(5, ''), (40, keys), (300, ''), (60, 'R'), (60, 'L'), (200, '')],
            room=9, x=x, y=0x98, pokes=[[P1, 0x11]])
    # pás místnosti 16: stání na něm od kraje ke kraji, skoky, s ovladačem
    for n, x in enumerate((0x10, 0x40, 0x70, 0x90)):
        add('belt%d' % n, ['pás'], [(150, ''), (20, 'J'), (40, 'L'), (30, 'LJ'), (100, '')], room=0x10, x=x, y=0x98)
    # mucholapky místnosti 6 stojí na místě: Wally stojí na krajích dosahu
    # dotyku `$2429` (x nepřítele − `$0B` až + `$0C`) a těsně za nimi.
    # ★ Kapka místnosti 15 a píst místnosti 26 nesahají až dolů (y do `$7E`
    # / `$80`) a Wallyho zasáhnou jen ve skoku nebo na schodech – jejich
    # kraje takhle doložit nejdou
    for tag, ex in (('a', 0x3B), ('b', 0x67)):
        for n, x in enumerate((ex - 0x0C, ex - 0x0B, ex + 0x0C, ex + 0x0D)):
            add('trapedge%s%d' % (tag, n), ['mucholapky'], [(260, '')], room=6, x=x, y=0x98)
    # jídlo: všech sedm kusů seznamu `$4E11` v obou místnostech (druhý kus
    # je o `$16` bajtů dál), hráč jde k němu; sklenice zpola plná
    image = S.L.memory_image()
    for n in range(7):
        for second in range(2):
            at = T.FOOD_LIST + 3 * n + 0x16 * second
            room, fx = image[at], image[at + 1]
            if room >= D.ROOMS:
                continue
            add('food%d%s' % (n, 'ab'[second]), rooms.get(room, []), room=room,
                x=fx - 0x20 if fx >= 0x40 else fx + 0x20, y=0x98, bot='eater', passes=200,
                pokes=T.word(T.FOOD, T.FOOD_LIST + 3 * n) + [[T.GLASS, 0x14]])
    # celá dohraná hra od startu originálu, bez zápisů do dat
    keys = full_game_keys()
    if keys:
        out['fullgame'] = {'pokes': [[T.ROOM, 1]], 'late': [], 'keys': keys, 'keymap': 0, 'bot': None,
                           'passes': None, 'leave': None, 'kinds': []}
    return out


def sidecar(name):
    return os.path.join(STAT, name + '.json')


def record_named(name):
    """Záznam a vedle něj, co z běhu potřebuje souhrn (průchody, provedené
    instrukce, volání a zásahy dotyku, ztracené životy)."""
    sc = scenarios()[name]
    saved_bots, saved_game = T.BOTS, S.at_game
    T.BOTS = dict(saved_bots, **BOTS)
    S.at_game = lambda: watch(saved_game())
    try:
        stat = T.record(name, sc, out=OUT)
    finally:
        T.BOTS, S.at_game = saved_bots, saved_game
    stat['calls'] = {str(k): v for k, v in SEEN['calls'].items()}
    stat['hits'] = {str(k): v for k, v in SEEN['hits'].items()}
    stat['lost'] = SEEN['lost']
    stat['won'] = WON in stat['executed']
    json.dump(stat, open(sidecar(name), 'w'))
    return name


def in_ranges(a, ranges):
    return any(lo <= a < hi for lo, hi in ranges)


def text_runs(missed):
    return ' '.join('$%04X-$%04X' % (lo, hi) if hi != lo else '$%04X' % lo for lo, hi in T.runs(missed))


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--keep', action='store_true', help='jen záznamy, které chybí nebo mají jiný scénář')
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name, sc in all_sc.items():
            print('%-18s místnost %2d  %s' % (name, sc['pokes'][0][1], ', '.join(sc['kinds'])))
        print(len(all_sc), 'záznamů')
        return
    os.makedirs(STAT, exist_ok=True)

    def kept(name):
        if not (os.path.exists(sidecar(name)) and os.path.exists(os.path.join(OUT, name + '.json'))):
            return False
        return json.load(open(sidecar(name)))['sc'] == json.loads(json.dumps(all_sc[name]))

    names = args.names or list(all_sc)
    todo = [name for name in names if not (args.keep and kept(name))]
    S.at_game()                 # stav startu hry jednou, před rozdělením na procesy
    if todo:
        from multiprocessing import Pool
        with Pool(min(6, len(todo))) as pool:
            for name in pool.imap_unordered(record_named, todo, chunksize=1):
                pass
    for file in os.listdir(STAT):
        if file[:-5] not in all_sc:
            os.remove(os.path.join(STAT, file))
            if os.path.exists(os.path.join(OUT, file)):
                os.remove(os.path.join(OUT, file))
    missing = [name for name in all_sc if not kept(name)]
    if missing:
        print('souhrn až se všemi záznamy; chybí %d: %s' % (len(missing), ' '.join(missing[:12])))
        return
    names = list(all_sc)
    results = {name: json.load(open(sidecar(name))) for name in names}
    for r in results.values():
        r['pcs'] = set(r['executed'])
        r['calls'] = {int(k): v for k, v in r['calls'].items()}
        r['hits'] = {int(k): v for k, v in r['hits'].items()}
    instr = T.game_instructions()
    total_pcs, reads, state, operands, passes = set(), set(), set(), set(), 0
    for r in results.values():
        total_pcs |= r['pcs']
        reads |= set(r['reads'])
        state |= {tuple(v) for v in r['state']}
        operands |= {tuple(v) for v in r['operands']}
        passes += r['passes']

    def coverage(ranges, record_names):
        mine = [a for a in instr if in_ranges(a, ranges) and a not in UNREACHABLE]
        pcs = set()
        for name in record_names:
            pcs |= results[name]['pcs']
        return mine, [a for a in mine if a not in pcs]

    table = []
    print('\n%-16s %7s %8s %8s %7s %6s %5s  %s' % ('druh', 'záznamů', 'průchodů', 'volání', 'zásahů', 'životů', 'konců',
                                                 'instrukcí'))
    for kind, spec in KINDS.items():
        own = [name for name in names if kind in all_sc[name]['kinds']]
        mine, missed = coverage(spec['code'], own)
        calls = hits = lost = ends = count = 0
        for name in own:
            r = results[name]
            count += r['passes']
            calls += sum(n for c, n in r['calls'].items() if in_ranges(c, spec['code']))
            hits += sum(n for c, n in r['hits'].items() if in_ranges(c, spec['code']))
            lost += r['lost']
            ends += r['end'] == 'title'
        table.append({'kind': kind, 'code': spec['code'], 'rooms': spec['rooms'], 'records': len(own),
                      'passes': count, 'calls': calls, 'hits': hits, 'lost': lost, 'ends': ends,
                      'instructions': len(mine), 'covered': len(mine) - len(missed), 'missed': missed})
        print('%-16s %7d %8d %8d %7d %6d %5d  %d z %d%s'
              % (kind, len(own), count, calls, hits, lost, ends, len(mine) - len(missed), len(mine),
                 '  neprovedené: ' + text_runs(missed) if missed else ''))
    shared = []
    for what, ranges in SHARED.items():
        mine, missed = coverage(ranges, names)
        shared.append({'kind': what, 'code': ranges, 'instructions': len(mine),
                       'covered': len(mine) - len(missed), 'missed': missed})
        print('%-16s %s %d z %d%s' % (what, ' ' * 47, len(mine) - len(missed), len(mine),
                                      '  neprovedené: ' + text_runs(missed) if missed else ''))
    code = [r for spec in KINDS.values() for r in spec['code']] + [r for ranges in SHARED.values() for r in ranges]
    mine, missed = coverage(code, names)
    print('kód nepřátel celkem: %d z %d instrukcí' % (len(mine) - len(missed), len(mine)))
    for address, what in UNREACHABLE.items():
        print('  mimo to $%04X (%s): hra ji provést nemůže%s'
              % (address, what, ' – A ZÁZNAMY JI PROVEDLY' if address in total_pcs else ''))
    game_missed = [a for a in instr if a not in total_pcs]
    print('kód hry ze záznamů CPC-M5: %d z %d instrukcí%s'
          % (len(instr) - len(game_missed), len(instr),
             '  neprovedené: ' + text_runs(game_missed) if game_missed else ''))
    reach = {}
    for address, what in OUT_OF_REACH.items():
        reach['%04X' % address] = address in total_pcs
        print('mimo dosah běžné hry $%04X (%s): %s' % (address, what, 'provedeno' if address in total_pcs else 'NE'))
    full = None
    if 'fullgame' in results:
        r = results['fullgame']
        full = {'passes': r['passes'], 'won': r['won'], 'end': r['end'], 'lost': r['lost']}
        print('celá hra od startu: %d průchodů, konec %s, výhra %s, ztracených životů %d'
              % (full['passes'], full['end'], full['won'], full['lost']))
    json.dump({'reads': sorted(reads), 'state': sorted(state), 'operands': sorted(operands),
               'executed': sorted(total_pcs)}, open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump({'records': names, 'passes': passes, 'kinds': table, 'shared': shared,
               'enemyInstructions': len(mine), 'enemyCovered': len(mine) - len(missed), 'enemyMissed': missed,
               'unreachable': {'%04X' % a: a in total_pcs for a in UNREACHABLE},
               'gameInstructions': len(instr), 'gameCovered': len(instr) - len(game_missed),
               'gameMissed': game_missed, 'outOfReach': reach, 'fullGame': full,
               'midRecords': [name for name in names if all_sc[name].get('mid')],
               'recordKinds': {name: all_sc[name]['kinds'] for name in names}},
              open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d záznamů, %d průchodů -> build/cpc/entities/' % (len(names), passes))


if __name__ == '__main__':
    main()
