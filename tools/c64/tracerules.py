#!/usr/bin/env python3
"""Celé partie originálu C64 průchod po průchodu, **bez záplat kódu** → `build/c64/rules/*.json`.

    ./tools/c64/tracerules.py [--list] [záznam …]

Originál běží v simulátoru 6502 (`tools/c64/simlib.py`) od startu hry
`$4B09` **sám** – s nepřáteli a zařízeními místností (`$7E93`), jídlem
(`$87B4`), raketou, jízdou po zábradlí, vloženou hrou, závěrem i obrazovkami
konce – a nástroj se jen dívá a mačká klávesy (skript, nebo u vložené hry
hráč, který čte paměť). Jiný start než originál je **záplata dat** před
vstupem do místnosti (`$4B33`: místnost `$1C`, Wally `$13` / `$14`, kapsy,
příznaky, sklenice, vlna vložené hry …); kód se nezáplatuje nikde.

Průchod = od příchodu na hlavní smyčku `$4B3E` nebo na smyčku vložené hry
`$8CCE` po další takový příchod; poslední průchod partie končí skokem na
úvodní obrazovku (`$4AD5`). Po každém se zapíše:

- klávesy průchodu a smyčka, ve které začal (`m` / `a`)
- **události v pořadí**: `d` zpoždění `$4260` s otiskem obrazu, `s` zápis
  do registru SID (registr, bajt), `r` řádek rastru přečtený náhodou
  `$422D`, `c` krok posunu pruhu obrazu `$1011` (raketa) s otiskem, `f` krok
  závěru `$10C8` s otiskem, `k` čekání na klávesu `$51D0` s otiskem (nástroj
  pak klávesy pustí a jednu stiskne)
- **všechno, co program v průchodu zapsal** do paměti (mimo zásobník)
  a které registry VIC změnil
- délka průchodu v cyklech

Zpoždění `$4260` se neprovádí (čistá smyčka, přičte se změřená délka).
★ Smyčka vložené hry žádné zpoždění nemá – její tempo je délka průchodu.

Vedle záznamů: `build/c64/rules/reads.json` (adresy dat, která hra četla –
vstup `tools/c64/dumpgame.py`), `index.json` (průchody, pokrytí kódu hry,
změřené délky kroku rakety, kroku závěru, průchodu vložené hry a běžného
průchodu hlavní smyčky).
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rules')
ENTER_CALL, LOOP, ARCADE, TITLE = 0x4B33, 0x4B3E, 0x8CCE, 0x4AD5
DELAY, RANDOM_READ = 0x4260, 0x4230
SCROLL_STEP, FINALE_STEP = 0x1011, 0x10C8
KEY_WAIT, KEY_SCAN, KEY_FOUND = 0x51D0, 0x51DF, 0x51F7
PERCENT = 0x4CAE                 # A = procenta v BCD (`$99` = 100 %)
FINALE = 0x10AD
# dotyk nepřítele `$44EF` (X, Y = jeho poloha) a místo, kam dojde jen zásah
HIT, HIT_TAKEN = 0x44EF, 0x450D
KEYS = P.KEYS

# proměnné hry (`sources/docs/c64/disasm_notes.md`)
POCKET1, POCKET2, LIVES = 0x23, 0x24, 0x34
COUNT70, FLAG71, FLAG72, FLAG73, FLAG77 = 0x8A70, 0x8A71, 0x8A72, 0x8A73, 0x8A77
GLASS, STEPS_LEFT, FOOD_INDEX = 0x8A78, 0x51B6, 0x87B3
ROOM_OBJECT = 0x1A1C
STEPS, CARRIED, VISITED = 0x4C48, 0x4C0A, 0x4C2A
WAVE, WAVE_SHAPES = 0x8C84, 0x8B45
ARCADE_FLAG, SHOT_X = 0x56, 0x8D4E
INVADERS_X, INVADERS_Y, BOMBS_X, BOMBS_Y = 0x8AD3, 0x8AEC, 0x8E8B, 0x8E8E

# co není hra: rozpletení a start programu, obsluhy přerušení a hudba,
# úvodní obrazovka, ukázková hra, menu a definice kláves, větve joysticku
NOT_GAME = ((0x09D4, 0x0DBF), (0x4168, 0x4260), (0x4274, 0x4288), (0x4AD5, 0x4B09),
            (0x4B5C, 0x4BC4), (0x506B, 0x51B6), (0x51FD, 0x5482), (0x589C, 0x5938),
            (0x45F4, 0x45FE), (0x461B, 0x4625), (0x4645, 0x464D), (0x3DB5, 0x3DF6))
# … z toho hra volá: mazání obrazu `$4168`, zpoždění (tělo smyčky nástroj
# přeskakuje), náhodu, tisk 8 × 16
GAME_TOO = ((0x4168, 0x41C1), (0x422D, 0x4235), (0x4260, 0x4262), (0x3DB5, 0x3DF6), (0x589C, 0x5938))


def shooter(m, index, state):
    """Hráč vložené hry: mimo ni jde ke vchodu, v ní střílí a uhýbá."""
    wx, wy = m.mem[0x13], m.mem[0x14]
    if not m.mem[ARCADE_FLAG]:
        # místnost 21: vchod je bod `$D4,$88` – skok doprava z x `$CC`
        if m.mem[0x1C] != 0x15 or wy != 0x98:
            return ''
        if wx < 0xCC:
            return 'R'
        if wx > 0xCC:
            return 'L'
        return 'RJ'
    if state.get('leave'):
        return 'L'
    invaders = [(m.mem[INVADERS_X + n], m.mem[INVADERS_Y + n]) for n in range(24)
                if m.mem[INVADERS_X + n] != 0xFE]
    bombs = [(m.mem[BOMBS_X + n], m.mem[BOMBS_Y + n]) for n in range(3) if m.mem[BOMBS_X + n] != 0xFF]
    for bx, by in bombs:
        if by >= 0x58 and -18 <= bx - wx <= 16:
            away = 'R' if bx <= wx else 'L'
            if away == 'L' and wx <= 0x14:
                away = 'R'
            if away == 'R' and wx >= 0xE4:
                away = 'L'
            return away
    if not invaders:
        return ''
    low = max(y for x, y in invaders)
    tx = min((x for x, y in invaders if y == low), key=lambda x: abs(x - wx))
    if abs(tx - wx) <= 6:
        return 'J'
    if tx > wx:
        return 'R' if abs(tx - wx) > 14 else 'RJ'
    if wx <= 0x12:
        return 'J'
    return 'L' if abs(tx - wx) > 14 else 'LJ'


BOTS = {'shooter': shooter}


def scenarios():
    """Záznamy: jméno → {room, x, y, pokes, keys | bot, passes}."""
    out = {}

    def add(name, keys, room=1, x=None, y=None, pokes=None, bot=None, passes=None, leave=None):
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [], 'keys': keys,
                     'bot': bot, 'passes': passes, 'leave': leave}

    # všechny záznamy C64-M3 (start, procházky, každá místnost z každého
    # vchodu, životy, hlídač, předměty a příznaky, výtah) – teď s nepřáteli
    # a bez konce na akci 16–20
    for name, sc in P.scenarios().items():
        add(name, sc['keys'], sc['room'], sc['x'], sc['y'], sc['pokes'])
    ways = P.entries()
    # celé partie od startu originálu do konce hry: procházky bez záplat
    for seed in range(6):
        add('game%d' % seed, P.walk(2000 + seed, 9000))
    # stání v každé místnosti: rutina místnosti sama (a balon místnosti 0)
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x62, 0x98)])[0]
        add('idle%02d' % room, [(700, '')], room=room, x=x, y=y)
    # jídlo: sedm kusů v pořadí seznamu `$8789` (ukazatel `$87B3`), Wally jde
    # přes místo; hladina sklenice od prázdné po plnou
    food = [(0x02, 0xD0), (0x0F, 0xA0), (0x15, 0xB0), (0x11, 0x40), (0x09, 0xA8), (0x1A, 0x88), (0x17, 0x40)]
    for n, (room, fx) in enumerate(food):
        for k, level in enumerate((0x00, 0x05, 0x0A, 0x0B, 0x0C, 0x14, 0x1F)):
            if k and (n + k) % 3:
                continue
            start = fx - 0x20 if fx >= 0x60 else fx + 0x20
            way = 'R' if start < fx else 'L'
            back = 'L' if way == 'R' else 'R'
            add('food%d_%02x' % (n, level), [(5, ''), (40, way), (20, ''), (30, back), (40, way), (60, '')],
                room=room, x=start, y=0x98, pokes=[[FOOD_INDEX, n], [GLASS, level]])
    # druhé jídlo seznamu (položka o 7 dál): ukazatel na jídlo místnosti 2,
    # Wally v místnosti 9; ukazatel na jídlo místnosti 9, Wally v místnosti 15
    add('food2nd09', [(5, ''), (40, 'R'), (60, ''), (40, 'L'), (40, 'R')], room=0x09, x=0x88, y=0x98,
        pokes=[[GLASS, 0x10]])
    add('food2nd0f', [(5, ''), (40, 'R'), (60, '')], room=0x0F, x=0x80, y=0x98,
        pokes=[[FOOD_INDEX, 4], [GLASS, 0x10]])
    # raketa: místnost 7 s plným kanystrem, let, měsíc, zpět
    moon = [(60, ''), (130, 'L'), (14, 'LJ'), (200, ''), (200, 'L'), (100, 'R')]
    for variant, pokes in enumerate(([[POCKET1, 0x08], [FLAG77, 1]],
                                     [[POCKET2, 0x08], [FLAG77, 1], [POCKET1, 0x0D], [FLAG72, 1]],
                                     [[POCKET1, 0x08], [FLAG77, 1], [POCKET2, 0x0D]],
                                     [[POCKET1, 0x08], [FLAG77, 1], [POCKET2, 0x04]])):
        add('rocket%d' % variant, [(10, ''), (30, 'R')] + moon + P.walk(3000 + variant, 600),
            room=7, x=0xA0, y=0x98, pokes=pokes)
    # měsíc: procházky s pistolí nabitou i ne, pistole položená v místnosti
    for variant, pokes in enumerate(([[POCKET1, 0x0D], [FLAG72, 1]], [[POCKET1, 0x0D]],
                                     [[ROOM_OBJECT + 0x19, 0x0D], [FLAG72, 1]], [[ROOM_OBJECT + 0x19, 0x0D]],
                                     [[POCKET1, 0x08], [POCKET2, 0x0D], [FLAG72, 1], [FLAG77, 1]])):
        add('moon%d' % variant, P.walk(3100 + variant, 500), room=0x19, x=0x30, y=0x88, pokes=pokes)
    # zábradlí: místnost 16, bod `$C0,$88` ve skoku; s ovladačem pásu i bez.
    # ★ Skok bere směr z chůze v průchodu před ním, proto dva průchody
    # chůze; bez ovladače pás Wallyho na zemi veze (o 2 body za průchod)
    for variant, (x, pokes) in enumerate(((0xAE, []), (0xB4, [[POCKET1, 0x12]]), (0xAE, [[POCKET2, 0x1A]]))):
        add('ride%d' % variant, [(2, 'R'), (14, 'RJ'), (200, ''), (100, 'R'), (60, 'L')],
            room=0x10, x=x, y=0x98, pokes=pokes)
        add('belt%d' % variant, P.walk(3200 + variant, 600), room=0x10, x=0x40, y=0x98, pokes=pokes)
    # balon místnosti 9 s nůžkami
    for variant, pokes in enumerate(([[POCKET1, 0x11]], [[POCKET2, 0x11]], [])):
        add('lift9%d' % variant, [(5, ''), (80, 'L'), (40, 'R'), (60, 'L'), (300, ''), (200, 'R'), (100, 'L')],
            room=0x09, x=0x40, y=0x98, pokes=pokes)
    # mucholapky místnosti 6: zalité a kbelík nesený / položený / jinde
    for variant, pokes in enumerate(([[FLAG73, 1], [POCKET1, 0x10]], [[FLAG73, 1], [ROOM_OBJECT + 6, 0x10]],
                                     [[FLAG73, 1]], [[POCKET2, 0x10]], [[FLAG73, 1], [POCKET2, 0x10]])):
        add('traps%d' % variant, P.walk(3300 + variant, 500), room=0x06, x=0x78, y=0x98, pokes=pokes)
    # místnost 15 s helmou, místnost 28 s hasičákem, místnost 29 s magnetem
    for variant, pokes in enumerate(([[POCKET1, 0x0F]], [[POCKET2, 0x0F]])):
        add('helmet%d' % variant, P.walk(3400 + variant, 500), room=0x0F, x=0xE8, y=0x98, pokes=pokes)
    for variant, pokes in enumerate(([[POCKET1, 0x0A]], [[POCKET2, 0x0A]], [])):
        add('fire%d' % variant, [(20, ''), (150, 'R'), (60, ''), (100, 'L'), (150, 'R')] + P.walk(3500 + variant, 300),
            room=0x1C, x=0x80, y=0x28, pokes=pokes)
    for variant, pokes in enumerate(([[POCKET1, 0x04]], [[POCKET2, 0x04]])):
        add('magnet%d' % variant, [(10, ''), (20, 'R'), (14, 'RJ'), (300, ''), (150, 'R'), (60, 'RJ'), (200, 'L')],
            room=0x1D, x=0x10, y=0x98, pokes=pokes)
    # pás místnosti 16 s ovladačem i bez, Wally na pásu (y od `$91`)
    for variant, pokes in enumerate(([], [[POCKET1, 0x12]], [[POCKET2, 0x12]])):
        add('conveyor%d' % variant, [(300, ''), (60, 'L'), (100, ''), (30, 'LJ'), (200, '')],
            room=0x10, x=0x68, y=0x98, pokes=pokes)
    # balon místnosti 0: s posledním životem (konec hry), s prázdnou sklenicí
    add('balloonlast', [(700, '')], room=0, x=0xF0, y=0x28, pokes=[[LIVES, 1]])
    add('balloonlow', [(190, ''), (4, 'L'), (600, '')], room=0, x=0xF0, y=0x28,
        pokes=[[STEPS_LEFT, 2], [GLASS, 0x1F]])
    # závěr: místnost 20 s klíčem od hodin; jednou se vším sebraným (100 %)
    add('finale', [(5, ''), (10, 'R'), (40, '')], room=0x14, x=0x80, y=0x98, pokes=[[POCKET1, 0x1F]])
    add('finale2', [(5, ''), (10, 'L'), (40, '')], room=0x14, x=0x94, y=0x98, pokes=[[POCKET2, 0x1F]])
    full = [[CARRIED + n, 1] for n in range(32)] + [[VISITED + n, 1] for n in range(30)]
    add('finale100', [(5, ''), (10, 'R'), (40, '')], room=0x14, x=0x80, y=0x98,
        pokes=[[POCKET1, 0x1F]] + full + [[STEPS, 0x34], [STEPS + 1, 0x12], [STEPS + 2, 0x05]])
    # konec hry s počítadlem kroků ve všech řádech a s polovinou sebraného
    half = [[CARRIED + n, 1] for n in range(0, 32, 2)] + [[VISITED + n, 1] for n in range(0, 30, 3)]
    for variant, steps in enumerate(([0x99, 0x99, 0x99, 0x99], [0x00, 0x00, 0x00, 0x01], [0x07, 0x00, 0x30, 0x00])):
        add('over%d' % variant, [(10, ''), (5, 'L'), (600, '')],
            pokes=[[STEPS_LEFT, 1], [GLASS, 0x1F], [LIVES, 1]] + half
            + [[STEPS + n, v] for n, v in enumerate(steps)])
    # vložená hra: každá ze sedmi vln (ukazatel `$8C84` a tvary nepřátel
    # `$8B45`–`$8B48`), hráč střílí do vyčištění vlny a kus další; po sedmé
    # vlně život navíc
    waves = [(0x75, 0x7A), (0x7B, 0x7F), (0x93, 0x99), (0x99, 0x9B), (0xAD, 0xB3), (0xB3, 0xBB), (0xBB, 0xBF)]
    for n, (first, last) in enumerate(waves):
        pokes = [[WAVE, n + 1], [WAVE_SHAPES, first], [WAVE_SHAPES + 1, first + 1],
                 [WAVE_SHAPES + 2, first], [WAVE_SHAPES + 3, last]]
        add('wave%d' % (n + 1), None, room=0x15, x=0xB0, y=0x98, pokes=pokes, bot='shooter', passes=4000)
    add('wave7lives', None, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=4000,
        pokes=[[WAVE, 7], [WAVE_SHAPES, 0xBB], [WAVE_SHAPES + 1, 0xBC], [WAVE_SHAPES + 2, 0xBB],
               [WAVE_SHAPES + 3, 0xBF], [LIVES, 2]])
    # vložená hra: stání (nepřátelé dojdou dolů a berou životy do konce hry),
    # odchod vlevo po chvíli střelby, poslední život
    add('arcadeidle', [(5, ''), (2, 'R'), (14, 'RJ'), (3000, '')], room=0x15, x=0xC8, y=0x98)
    add('arcadeleave', None, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=900, leave=500)
    add('arcadelast', None, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=4000,
        pokes=[[LIVES, 1], [GLASS, 0x1C]])
    add('arcadewalk', [(5, ''), (2, 'R'), (14, 'RJ')] + P.walk(3600, 1500), room=0x15, x=0xC8, y=0x98)
    return out


def bcd(value):
    return (value >> 4) * 10 + (value & 15)


def record(name, sc, out=None, sound=False):
    """Jeden záznam → `<out>/<jméno>.json`.

    Navíc (`tools/c64/traceentities.py`, C64-M5): `sc['pokes_at']` = zápisy
    do dat před daným průchodem (zapíšou se i do záznamu); vrací se počty
    volání dotyku `$44EF` a zásahů podle toho, kdo dotyk volal; hráč (`bot`)
    dostává ve stavu polohy nepřátel z dotyků minulého průchodu.

    `sound` (`tools/c64/tracesound.py`, C64-M6): ke každému průchodu navíc
    `sound` = zápisy do SID s časem – cyklus od začátku průchodu (počítadlo
    po instrukci, která zapisuje), registr, bajt, adresa další instrukce."""
    m = S.at_start()
    c = m.cpu
    for a, v in P.MACHINE_STATE:
        m.poke(a, v)
    pcs = set()

    def run_to(address):
        # start hry `$4B09` patří ke hře: pokrytí se počítá i z něj
        while c.pc != address:
            pcs.add(c.pc)
            c.step()
    run_to(ENTER_CALL)
    m.poke(0x1C, sc['room'])
    if sc['x'] is not None:
        m.poke(0x13, sc['x'])
        m.poke(0x14, sc['y'])
    for a, v in sc['pokes']:
        m.poke(a, v)
    run_to(LOOP)
    keys = P.expand(sc['keys']) if sc['keys'] is not None else None
    count = len(keys) if keys is not None else sc['passes']
    bot = BOTS[sc['bot']] if sc.get('bot') else None
    bot_state = {}
    result = {'name': name, 'room': sc['room'], 'x': sc['x'], 'y': sc['y'], 'pokes': sc['pokes'],
              'start': {'screen': S.b64(m.screen()), 'sprites': S.b64(m.sprites()),
                        'writes': [[a, v] for a, v in m.writes().items()]}}
    events = []
    heard = []
    hardware = c.io_write
    c0 = 0

    def io_write(a, v):
        if 0xD400 <= a < 0xD800:
            events.append(['s', a & 0x1F, v])
            if sound:
                heard.extend((c.cycles - c0, a & 0x1F, v, c.pc))
        return hardware(a, v)
    c.io_write = io_write
    c.write_log = []
    passes = []
    end = 'script'
    step = c.step
    scroll, finale, arcade_c, plain = [0, 0], [0, 0], [0, 0], [0, 0]
    pokes_at = sc.get('pokes_at') or {}
    stats = {'calls': {}, 'hits': {}, 'lives': m.mem[LIVES], 'lost': 0, 'arcade': 0, 'won': False}
    percent = None
    for index in range(count):
        poked = pokes_at.get(index)
        if callable(poked):
            poked = poked(m)
        for a, v in poked or ():
            m.poke(a, v)
        if bot:
            if sc.get('leave') and index >= sc['leave']:
                bot_state['leave'] = True
            held = bot(m, index, bot_state)
        else:
            held = keys[index]
        m.keys = {KEYS[k] for k in held}
        del c.write_log[:]
        del m.vic_log[:]
        del events[:]
        del heard[:]
        c0 = c.cycles
        loop = 'a' if c.pc == ARCADE else 'm'
        first, mark, waiting = True, None, False
        seen = []
        while True:
            pc = c.pc
            if (pc == LOOP or pc == ARCADE) and not first:
                break
            first = False
            if pc == DELAY:
                # čistá smyčka: uloží X a Y, vrátí je; návrat bez provedení
                c.wr(0x0D, c.x)
                c.wr(0x0E, c.y)
                c._nz(c.y)
                lo = c.pull()
                c.pc = ((lo | c.pull() << 8) + 1) & 0xFFFF
                c.cycles += P.delay_cycles()
                events.append(['d', P.shown(m)])
                pcs.add(pc)
                continue
            if pc == RANDOM_READ:
                events.append(['r', c.a])
            elif pc == SCROLL_STEP:
                events.append(['c', P.shown(m)])
                if mark is not None and mark[0] == 'c':
                    scroll[0] += c.cycles - mark[1]
                    scroll[1] += 1
                mark = ('c', c.cycles)
            elif pc == FINALE_STEP:
                events.append(['f', P.shown(m)])
                if mark is not None and mark[0] == 'f':
                    finale[0] += c.cycles - mark[1]
                    finale[1] += 1
                mark = ('f', c.cycles)
            elif pc == FINALE:
                stats['won'] = True
            elif pc == KEY_WAIT:
                if not waiting:
                    events.append(['k', P.shown(m)])
                    waiting = True
                m.keys = set()
            elif pc == KEY_SCAN:
                m.keys = {KEYS['J']}
            elif pc == KEY_FOUND:
                m.keys = {KEYS[k] for k in held}
                waiting = False
            elif pc == PERCENT:
                percent = 100 if c.a == 0x99 else bcd(c.a)
            elif pc == HIT:
                caller = (c.mem[0x101 + c.sp] | c.mem[0x102 + c.sp] << 8) - 2
                stats['calls'][caller] = stats['calls'].get(caller, 0) + 1
                seen.append((c.x, c.y, caller))
            elif pc == HIT_TAKEN:
                stats['hits'][caller] = stats['hits'].get(caller, 0) + 1
            elif pc == TITLE:
                end = 'title'
                break
            elif pc < 0x0800 or pc >= 0xAB00:
                raise RuntimeError('%s: pruchod %d utekl na $%04X' % (name, index, pc))
            pcs.add(pc)
            step()
        written = {}
        for a, v in c.write_log:
            if not S.STACK[0] <= a < S.STACK[1]:
                written[a] = v
        vic = {}
        for _, r, v in m.vic_log:
            vic[r] = m.vic[r]
        cycles = c.cycles - c0
        kinds = ''.join(e[0] for e in events).replace('s', '').replace('r', '')
        if loop == 'a':
            stats['arcade'] += 1
            if c.pc == ARCADE and not kinds:
                arcade_c[0] += cycles
                arcade_c[1] += 1
        elif kinds == 'd' and c.pc == LOOP:
            plain[0] += cycles
            plain[1] += 1
        passes.append({'keys': held, 'loop': loop, 'events': [list(e) for e in events], 'c': cycles,
                       'writes': sorted(written.items()), 'vic': sorted(vic.items())})
        if poked:
            passes[-1]['pokes'] = [[a, v] for a, v in poked]
        if sound:
            passes[-1]['sound'] = list(heard)
        bot_state['enemies'] = seen
        lives = m.mem[LIVES]
        if lives < stats['lives']:
            stats['lost'] += 1
        stats['lives'] = lives
        if end != 'script':
            break
    result['end'] = end
    result['passes'] = passes
    result['won'] = end == 'title' and stats['won']
    if end == 'title':
        result['percent'] = percent
        result['steps'] = sum(bcd(m.mem[STEPS + n]) * 100 ** n for n in range(4))
    reads = m.data_reads()
    json.dump(result, open(os.path.join(out or OUT, name + '.json'), 'w'))
    print('%-14s %5d pruchodu (%4d vlozene hry), konec %-7s mistnost %2d, zivotu %d'
          % (name, len(passes), stats['arcade'], end, m.mem[0x1C], m.mem[LIVES]), flush=True)
    stats['end'] = end
    stats['won'] = result['won']
    return len(passes), reads, pcs, scroll, finale, arcade_c, plain, stats


def record_named(name):
    return record(name, scenarios()[name])


def game_instructions():
    """Začátky instrukcí kódu hry (bez startu, úvodu, menu, ukázky, hudby, joysticku)."""
    inside = lambda a, ranges: any(lo <= a < hi for lo, hi in ranges)
    return sorted(a for a in P.instructions() if not inside(a, NOT_GAME) or inside(a, GAME_TOO))


def runs(missed, instr):
    """Neprovedené instrukce jako úseky po sobě jdoucích instrukcí."""
    order = {a: n for n, a in enumerate(instr)}
    out = []
    for a in missed:
        if out and order[a] == order[out[-1][1]] + 1:
            out[-1][1] = a
        else:
            out.append([a, a])
    return [(lo, hi) for lo, hi in out]


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name, sc in all_sc.items():
            print('%-14s mistnost %2d' % (name, sc['room']))
        print(len(all_sc), 'zaznamu')
        return
    os.makedirs(OUT, exist_ok=True)
    names = args.names or list(all_sc)
    reads, pcs, total = set(), set(), 0
    scroll, finale, arcade_c, plain = [0, 0], [0, 0], [0, 0], [0, 0]
    games = won = 0
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for count, rd, p, sc, fi, ar, pl, stats in pool.imap_unordered(record_named, names, chunksize=1):
            total += count
            reads |= rd
            pcs |= p
            games += stats['end'] == 'title'
            won += bool(stats['won'])
            for acc, part in ((scroll, sc), (finale, fi), (arcade_c, ar), (plain, pl)):
                acc[0] += part[0]
                acc[1] += part[1]
    known = P.instructions()
    unknown = sorted(pcs - known)
    if unknown:
        # co se provedlo a v disassembly není instrukcí: `mkasm.py` potřebuje vstup
        raise SystemExit('★ provedeno mimo disassembly: ' + ' '.join('$%04X' % a for a in unknown[:40]))
    instr = game_instructions()
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu hry: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X-$%04X' % (lo, hi) if hi != lo else '$%04X' % lo
                                           for lo, hi in runs(missed, instr)))
    mean = lambda acc: acc[0] / acc[1] if acc[1] else 0
    ms = lambda cycles: cycles / 985.248
    print('krok rakety %.0f cyklu (%d), krok zaveru %.0f cyklu (%d)'
          % (mean(scroll), scroll[1], mean(finale), finale[1]))
    print('pruchod vlozene hry %.0f cyklu = %.2f ms (%d), bezny pruchod hlavni smycky %.0f cyklu = %.2f ms (%d)'
          % (mean(arcade_c), ms(mean(arcade_c)), arcade_c[1], mean(plain), ms(mean(plain)), plain[1]))
    if not args.names:
        json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump({'records': names, 'passes': total, 'games': games, 'won': won,
                   'covered': len(instr) - len(missed), 'instructions': len(instr), 'missed': missed,
                   'delayCycles': P.delay_cycles(), 'state': P.MACHINE_STATE,
                   'scrollStepCycles': mean(scroll), 'finaleStepCycles': mean(finale),
                   'arcadePassCycles': mean(arcade_c), 'plainPassCycles': mean(plain)},
                  open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu, %d partii do konce (%d vyhranych) -> build/c64/rules/'
          % (len(names), total, games, won))


if __name__ == '__main__':
    main()
