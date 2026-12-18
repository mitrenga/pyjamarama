#!/usr/bin/env python3
"""Celé partie originálu průchod po průchodu, **bez záplat kódu** → `build/rules/*.json`.

    ./tools/tracerules.py [--list] [záznam …]

Originál běží v simulátoru od startu hry `$B301` **sám** – s nepřáteli
a zařízeními místností (`$E735`), jídlem, raketou, zábradlím, vloženou hrou,
závěrem i obrazovkami konce – a nástroj se jen dívá a mačká klávesy
(skript, nebo u vložené hry hráč, který čte paměť). Jiný start než originál
je **záplata dat** před stavbou místnosti (`pokes`: místnost, kapsy,
příznaky, energie, vlna vložené hry …) a poloha Wallyho před jeho prvním
nakreslením; kód se nezáplatuje nikde.

Průchod = od příchodu na hlavní smyčku `$B33F` nebo na smyčku vložené hry
`$F491` po další takový příchod; poslední průchod partie končí na titulce
`$B2C5`. Po každém se zapíše:

- klávesy průchodu a smyčka, ve které začal
- **události v pořadí**: `d` zpoždění `$AC3C` a `w` krok stírání `$E261`
  s otiskem videopaměti, `s` zvuk `$AFB5` (BC, DE, HL), `n` šum `$AFE2`,
  `r` bajt registru R (`$ADA3`, `$E853`, `$F41C`, `$B6AF`), `c` krok letu
  rakety `$8BD2` s otiskem, `f` krok závěru `$B63F` s otiskem, `a` zpoždění
  vložené hry `$F593` (zbylí nepřátelé), `k` čekání na klávesu `$B1A3`
  s otiskem (nástroj pak klávesu pustí a stiskne)
- **všechno, co program v průchodu zapsal** do videopaměti a do programu
- délka průchodu v T-stavech

Zpoždění `$AC3C` se neprovádí (čistá smyčka, přičte se změřená délka).
Čtení šumu `$AFE2` (délky pulzů z bajtů programu `$8000`–`$9BFF`) se
nepočítají mezi čtená data – zvuk je M6.

Vedle záznamů: `build/rules/reads.json` (adresy dat, která hra četla –
vstup `tools/dumpgame.py`), `index.json` (průchody, pokrytí, změřené délky
kroku rakety, položky závěru a průchodu vložené hry).
"""
import argparse, json, os, random, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
from skoolkit.simutils import A, B, C, D as RD, E, H, L as RL, PC, SP, T   # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rules')
START, BUILD_CALL, WALLY_CALL = 0xB301, 0xB321, 0xB33C
LOOP, ARCADE, TITLE = 0xB33F, 0xF491, 0xB2C5
DELAY, WIPE_STEP, SOUND, SOUND_LOOP = 0xAC3C, 0xE261, 0xAFB5, 0xAFBD
NOISE, NOISE_END = 0xAFE2, 0xB00E
# `RET` zvuku `$AFB5`, `OUT (n),A`
SOUND_RET, OUT_N = 0xAFCE, 0xD3
SCROLL_STEP, FINALE_STEP, FINALE_ITEM, ARCADE_DELAY = 0x8BD2, 0xB63F, 0xB645, 0xF593
KEY_WAIT, KEY_WAIT_LOOP, KEY_PRESS, KEY_DONE = 0xB1A3, 0xB1AA, 0xB1AC, 0xB1B5
# instrukce po `LD A,R`
RANDOM = (0xADA5, 0xE855, 0xF41E, 0xB6B1)
# kolize `$8470`: vstup (HL = poloha nepřítele, na zásobníku kdo volá)
# a místo, kam dojde jen dotyk
HIT, HIT_TAKEN = 0x8470, 0x8487
RANGES = P.RANGES

# co není hra: start programu, joystick Kempston, BREAK → titulka, titulka
# a menu originálu, definice kláves, ukázková hra, hudba, rozpletení
NOT_GAME = ((0x8200, 0x824D), (0x8C05, 0x8C08), (0xABCB, 0xABDA), (0xABEE, 0xABFC), (0xAC16, 0xAC23),
            (0xB1C3, 0xB1C6), (0xB2C5, 0xB301), (0xB35F, 0xB5FB), (0xBECC, 0xBEF3),
            (0xF678, 0xF905), (0xFC89, 0xFCA0))


def shooter(mem, index, state):
    """Hráč vložené hry: mimo ni jde ke vchodu, v ní střílí a uhýbá."""
    wx, wy = mem.peek(0xAB7A), mem.peek(0xAB7B)
    if not mem.peek(0xF172):
        # místnost 21: vchod je bod `$D4,$88` – skok doprava z x `$CC`
        if mem.peek(0xE538) != 0x15:
            return ''
        if wy != 0x98:
            return ''
        if wx < 0xCC:
            return 'R'
        if wx > 0xCC:
            return 'L'
        return 'RJ'
    if state.get('leave'):
        return 'L'
    invaders = [(mem.peek(a), mem.peek(a + 1)) for a in range(0xF2B8, 0xF2E8, 2) if mem.peek(a) != 0xFE]
    bombs = [(mem.peek(a), mem.peek(a + 1)) for a in (0xF61E, 0xF621, 0xF624) if mem.peek(a) != 0xFF]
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

    # všechny záznamy M3 (start, procházky, každá místnost z každého vchodu,
    # životy, hlídač, předměty a příznaky, výtah) – teď s nepřáteli a bez
    # konce na akci 16–20
    for name, sc in P.scenarios().items():
        add(name, sc['keys'], sc['room'], sc['x'], sc['y'], sc['pokes'])
    ways = P.entries()
    # celé partie od startu originálu do konce hry: procházky bez záplat
    for seed in range(6):
        add('game%d' % seed, P.walk(2000 + seed, 9000))
    # stání v každé místnosti: rutina místnosti sama (a balon místnosti 0)
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x58, 0x98)])[0]
        add('idle%02d' % room, [(700, '')], room=room, x=x, y=y)
    # jídlo: sedm kusů v pořadí seznamu `$EE4D`, Wally jde přes místo; hladina
    # sklenice od plné po skoro prázdnou (★ 31 dílků: jídlo vezme život;
    # 10–12 dílků: `LDI` ubere řádek)
    food = [(0x02, 0xD0), (0x0F, 0xA0), (0x15, 0xB0), (0x11, 0x40), (0x09, 0xA8), (0x1A, 0x88), (0x17, 0x40)]
    for n, (room, fx) in enumerate(food):
        pointer = 0xEE4D + 3 * n
        for k, level in enumerate((0x00, 0x05, 0x0A, 0x0B, 0x0C, 0x14, 0x1F)):
            if k and (n + k) % 3:
                continue
            start = fx - 0x20 if fx >= 0x60 else fx + 0x20
            way = 'R' if start < fx else 'L'
            back = 'L' if way == 'R' else 'R'
            add('food%d_%02x' % (n, level), [(5, ''), (40, way), (20, ''), (30, back), (40, way), (60, '')],
                room=room, x=start, y=0x98,
                pokes=[[0xEE78, pointer & 255], [0xEE79, pointer >> 8], [0xF16A, level]])
    # druhé jídlo seznamu (položka o `$16` dál): ukazatel na jídlo místnosti
    # 2, Wally v místnosti 9 a 26
    add('food2nd09', [(5, ''), (40, 'R'), (60, ''), (40, 'L'), (40, 'R')], room=0x09, x=0x88, y=0x98,
        pokes=[[0xF16A, 0x10]])
    add('food2nd0f', [(5, ''), (40, 'R'), (60, '')], room=0x0F, x=0x80, y=0x98,
        pokes=[[0xEE78, 0x59], [0xEE79, 0xEE], [0xF16A, 0x10]])
    # raketa: místnost 7 s plným kanystrem, let, měsíc, zpět
    moon = [(60, ''), (130, 'L'), (14, 'LJ'), (200, ''), (200, 'L'), (100, 'R')]
    for variant, pokes in enumerate(([[0x89D0, 0x08], [0xF169, 1]],
                                     [[0x89D1, 0x08], [0xF169, 1], [0x89D0, 0x0D], [0xF164, 1]],
                                     [[0x89D0, 0x08], [0xF169, 1], [0x89D1, 0x0D]],
                                     [[0x89D0, 0x08], [0xF169, 1], [0x89D1, 0x04]])):
        add('rocket%d' % variant, [(10, ''), (30, 'R')] + moon + P.walk(3000 + variant, 600),
            room=7, x=0xA0, y=0x98, pokes=pokes)
    # měsíc: procházky s pistolí nabitou i ne, pistole položená v místnosti
    for variant, pokes in enumerate(([[0x89D0, 0x0D], [0xF164, 1]], [[0x89D0, 0x0D]],
                                     [[0x8582, 0x0D], [0xF164, 1]], [[0x8582, 0x0D]],
                                     [[0x89D0, 0x08], [0x89D1, 0x0D], [0xF164, 1], [0xF169, 1]])):
        add('moon%d' % variant, P.walk(3100 + variant, 500), room=0x19, x=0x30, y=0x88, pokes=pokes)
    # zábradlí: místnost 16, bod `$C0,$88` ve skoku; s ovladačem pásu i bez
    for variant, pokes in enumerate(([], [[0x89D0, 0x12]], [[0x89D1, 0x1A]])):
        add('ride%d' % variant, [(4, ''), (14, 'RJ'), (200, ''), (100, 'R'), (60, 'L')],
            room=0x10, x=0xB8, y=0x98, pokes=pokes)
        add('belt%d' % variant, P.walk(3200 + variant, 600), room=0x10, x=0x40, y=0x98, pokes=pokes)
    # balon místnosti 9 s nůžkami
    for variant, pokes in enumerate(([[0x89D0, 0x11]], [[0x89D1, 0x11]], [])):
        add('lift9%d' % variant, [(5, ''), (80, 'L'), (40, 'R'), (60, 'L'), (300, ''), (200, 'R'), (100, 'L')],
            room=0x09, x=0x40, y=0x98, pokes=pokes)
    # mucholapky místnosti 6: zalité a kbelík nesený / položený / jinde
    for variant, pokes in enumerate(([[0xF165, 1], [0x89D0, 0x10]], [[0xF165, 1], [0x8549, 0x10]],
                                     [[0xF165, 1]], [[0x89D1, 0x10]])):
        add('traps%d' % variant, P.walk(3300 + variant, 500), room=0x06, x=0x78, y=0x98, pokes=pokes)
    # místnost 15 s helmou, místnost 28 s hasičákem, místnost 29 s magnetem
    for variant, pokes in enumerate(([[0x89D0, 0x0F]], [[0x89D1, 0x0F]])):
        add('helmet%d' % variant, P.walk(3400 + variant, 500), room=0x0F, x=0xE8, y=0x98, pokes=pokes)
    for variant, pokes in enumerate(([[0x89D0, 0x0A]], [[0x89D1, 0x0A]], [])):
        add('fire%d' % variant, [(20, ''), (150, 'R'), (60, ''), (100, 'L'), (150, 'R')] + P.walk(3500 + variant, 300),
            room=0x1C, x=0x80, y=0x28, pokes=pokes)
    for variant, pokes in enumerate(([[0x89D0, 0x04]], [[0x89D1, 0x04]])):
        add('magnet%d' % variant, [(10, ''), (20, 'R'), (14, 'RJ'), (300, ''), (150, 'R'), (60, 'RJ'), (200, 'L')],
            room=0x1D, x=0x10, y=0x98, pokes=pokes)
    # balon místnosti 0: s posledním životem (konec hry), s prázdnou sklenicí
    add('balloonlast', [(700, '')], room=0, x=0xF0, y=0x28, pokes=[[0xAB55, 1]])
    add('balloonlow', [(190, ''), (4, 'L'), (600, '')], room=0, x=0xF0, y=0x28,
        pokes=[[0xFC60, 2], [0xFC61, 0], [0xF16A, 0x1F]])
    # závěr: místnost 20 s klíčem od hodin; jednou se vším sebraným (100 %)
    add('finale', [(5, ''), (10, 'R'), (40, '')], room=0x14, x=0x80, y=0x98, pokes=[[0x89D0, 0x1F]])
    add('finale2', [(5, ''), (10, 'L'), (40, '')], room=0x14, x=0x94, y=0x98, pokes=[[0x89D1, 0x1F]])
    full = [[0x8491 + 2 * n, 1] for n in range(32)] + [[0x84D1 + n, 1] for n in range(30)]
    add('finale100', [(5, ''), (10, 'R'), (40, '')], room=0x14, x=0x80, y=0x98,
        pokes=[[0x89D0, 0x1F]] + full + [[0x84EF, 0x34], [0x84F0, 0x12], [0x84F1, 0x05]])
    # konec hry s počítadlem kroků ve všech řádech a s polovinou sebraného
    half = [[0x8491 + 2 * n, 1] for n in range(0, 32, 2)] + [[0x84D1 + n, 1] for n in range(0, 30, 3)]
    for variant, steps in enumerate(([0x99, 0x99, 0x99, 0x99], [0x00, 0x00, 0x00, 0x01], [0x07, 0x00, 0x30, 0x00])):
        add('over%d' % variant, [(10, ''), (5, 'L'), (600, '')],
            pokes=[[0xFC60, 1], [0xFC61, 0], [0xF16A, 0x1F], [0xAB55, 1]] + half
            + [[0x84EF + n, v] for n, v in enumerate(steps)])
    # vložená hra: každá ze sedmi vln (ukazatel `($F458)` a fáze nepřátel),
    # hráč střílí do vyčištění vlny a kus další; po sedmé vlně život navíc
    waves = [(0x75, 0x7A), (0x7B, 0x7F), (0x93, 0x99), (0x99, 0x9B), (0xAD, 0xB3), (0xB3, 0xBB), (0xBB, 0xBF)]
    for n, (first, last) in enumerate(waves):
        pointer = 0xF449 + 2 * (n + 1)
        pokes = [[0xF458, pointer & 255], [0xF459, pointer >> 8], [0xF38B, first], [0xF38C, first + 1],
                 [0xF38D, first], [0xF38E, last]]
        add('wave%d' % (n + 1), None, room=0x15, x=0xB0, y=0x98, pokes=pokes, bot='shooter', passes=4000)
    add('wave7lives', None, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=4000,
        pokes=[[0xF458, 0x57], [0xF459, 0xF4], [0xF38B, 0xBB], [0xF38C, 0xBC], [0xF38D, 0xBB], [0xF38E, 0xBF],
               [0xAB55, 2]])
    # vložená hra: stání (nepřátelé dojdou dolů a berou životy do konce hry),
    # odchod vlevo po chvíli střelby, poslední život
    add('arcadeidle', [(5, ''), (14, 'RJ'), (3000, '')], room=0x15, x=0xCC, y=0x98)
    add('arcadeleave', None, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=900, leave=500)
    add('arcadelast', None, room=0x15, x=0xB0, y=0x98, bot='shooter', passes=4000,
        pokes=[[0xAB55, 1], [0xF16A, 0x1C]])
    add('arcadewalk', [(5, ''), (14, 'RJ')] + P.walk(3600, 1500), room=0x15, x=0xCC, y=0x98)
    return out


def record(name, sc, out=None, sound=False):
    """Jeden záznam → `<out>/<jméno>.json`.

    `sound` (M6, `tools/tracesound.py`): průchod má navíc `sound` – každé
    volání `$AFB5` (`['s', kdy, BC, DE, HL, délka, zápisy]`) a `$AFE2`
    (`['n', kdy, ukazatel, délka, zápisy]`): `kdy` = T-stavy od začátku
    průchodu, `délka` = od první instrukce rutiny po její `RET` včetně,
    `zápisy` = `[T od vstupu, bajt, …]` každého `OUT ($FE),A` (čas začátku
    instrukce). Zápisy do paměti se v tom případě do záznamu nedávají.

    Navíc k M4 (`tools/traceentities.py`): `sc['pokes_at']` = zápisy do dat
    před daným průchodem (zapíšou se i do záznamu), hráč dostává polohy
    nepřátel z volání kolize `$8470` minulého průchodu a vrací se počty
    volání a dotyků podle toho, kdo kolizi volal."""
    sim, mem = S.machine()
    mem.__class__ = P.PassMemory
    mem.passed = set()
    ports = P.Ports()
    sim.set_tracer(ports)
    r = sim.registers

    def before_build(sim, mem):
        mem.poke(0xE538, sc['room'])
        for a, v in sc['pokes']:
            mem.poke(a, v)

    def before_wally(sim, mem):
        if sc['x'] is not None:
            mem.poke(0xAB7A, sc['x'])
            mem.poke(0xAB7B, sc['y'])

    S.call(sim, mem, START, stops={BUILD_CALL: before_build, WALLY_CALL: before_wally}, until=LOOP)
    keys = P.expand(sc['keys']) if sc['keys'] is not None else None
    count = len(keys) if keys is not None else sc['passes']
    bot = BOTS[sc['bot']] if sc.get('bot') else None
    bot_state = {}
    passes = []
    result = {'name': name, 'room': sc['room'], 'x': sc['x'], 'y': sc['y'], 'pokes': sc['pokes'],
              'start': {'screen': S.b64(mem.screen()),
                        'writes': [[a, v] for a, v in S.writes(mem).items()]}}
    in_range = lambda a: any(lo <= a < hi for lo, hi in RANGES)
    step = sim.run
    end = 'script'
    pcs = mem.pcs
    real_reads, noise_reads = mem.reads, set()
    scroll, finale, arcade_t = [0, 0], [0, 0], [0, 0]
    pokes_at = sc.get('pokes_at') or {}
    stats = {'calls': {}, 'hits': {}, 'lives': mem.peek(0xAB55), 'lost': 0}
    for index in range(count):
        poked = pokes_at.get(index)
        if callable(poked):
            poked = poked(mem)
        for a, v in poked or ():
            mem.poke(a, v)
        seen = []
        if bot:
            if sc.get('leave') and index >= sc['leave']:
                bot_state['leave'] = True
            held = bot(mem, index, bot_state)
        else:
            held = keys[index]
        ports.keys = held
        mem.passed.clear()
        events = []
        t0, extra = r[T], 0
        loop = 'a' if r[PC] == ARCADE else 'm'
        first, prev, mark = True, None, None
        heard, cap = [], None
        while True:
            pc = r[PC]
            if cap is not None:
                if prev == SOUND_RET or prev == NOISE_END - 1:
                    cap[-2] = r[T] - cap_t
                    heard.append(cap)
                    cap = None
                elif mem.peek(pc) == OUT_N:
                    cap[-1] += [r[T] - cap_t, r[A]]
            if (pc == LOOP or pc == ARCADE) and not first:
                break
            first = False
            if pc == DELAY:
                sp = r[SP]
                r[PC] = mem.peek(sp) | mem.peek(sp + 1) << 8
                r[SP] = (sp + 2) & 0xFFFF
                extra += P.delay_t()
                events.append(['d', P.fnv(mem.screen())])
                pcs.add(pc)
                continue
            if pc == WIPE_STEP:
                events.append(['w', P.fnv(mem.screen())])
            elif pc == SOUND:
                if prev != SOUND_LOOP:
                    events.append(['s', r[B] << 8 | r[C], r[RD] << 8 | r[E], r[H] << 8 | r[RL]])
                    if sound:
                        cap_t = r[T]
                        cap = ['s', cap_t + extra - t0] + events[-1][1:] + [0, []]
            elif pc == NOISE:
                events.append(['n'])
                mem.reads = noise_reads
                if sound:
                    cap_t = r[T]
                    cap = ['n', cap_t + extra - t0, mem.peek(0xAFE0) | mem.peek(0xAFE1) << 8, 0, []]
            elif pc == NOISE_END - 1:
                # `RET` šumu: čtení zase platí
                mem.reads = real_reads
            elif pc in RANDOM:
                events.append(['r', r[A]])
            elif pc == HIT:
                sp = r[SP]
                caller = mem.peek(sp) | mem.peek(sp + 1) << 8
                seen.append((r[RL], r[H], caller))
                stats['calls'][caller] = stats['calls'].get(caller, 0) + 1
            elif pc == HIT_TAKEN:
                stats['hits'][caller] = stats['hits'].get(caller, 0) + 1
            elif pc == SCROLL_STEP:
                events.append(['c', P.fnv(mem.screen())])
                now = r[T] + extra
                if mark is not None and mark[0] == 'c':
                    scroll[0] += now - mark[1]
                    scroll[1] += 1
                mark = ('c', now)
            elif pc == FINALE_STEP:
                events.append(['f', P.fnv(mem.screen())])
            elif pc == FINALE_ITEM:
                now = r[T] + extra
                if mark is not None and mark[0] == 'f':
                    finale[0] += now - mark[1]
                    finale[1] += 1
                mark = ('f', now)
            elif pc == ARCADE_DELAY:
                events.append(['a', mem.peek(0xF4E0)])
            elif pc == KEY_WAIT:
                if prev != KEY_WAIT_LOOP:
                    events.append(['k', P.fnv(mem.screen())])
                ports.keys = ''
            elif pc == KEY_PRESS:
                ports.keys = 'J'
            elif pc == KEY_DONE:
                ports.keys = held
            elif pc == TITLE:
                end = 'title'
                break
            elif pc < 0x4000:
                raise RuntimeError('%s: pruchod %d utekl na $%04X' % (name, index, pc))
            pcs.add(pc)
            prev = pc
            step()
        t = r[T] - t0 + extra
        if loop == 'a' and r[PC] == ARCADE and not any(e[0] in 'dwk' for e in events):
            arcade_t[0] += t
            arcade_t[1] += 1
        if cap is not None:
            raise RuntimeError('%s: pruchod %d skoncil uprostred zvuku' % (name, index))
        if sound:
            passes.append({'keys': held, 'loop': loop, 'events': events, 't': t, 'sound': heard})
        else:
            passes.append({'keys': held, 'loop': loop, 'events': events, 't': t,
                           'writes': [[a, mem.peek(a)] for a in sorted(mem.passed) if in_range(a)]})
        if poked:
            passes[-1]['pokes'] = [[a, v] for a, v in poked]
        bot_state['enemies'] = seen
        lives = mem.peek(0xAB55)
        if lives < stats['lives']:
            stats['lost'] += 1
        stats['lives'] = lives
        if end != 'script':
            break
    mem.reads = real_reads
    result['end'] = end
    result['passes'] = passes
    result['won'] = end == 'title' and any(e[0] == 'f' for e in passes[-1]['events'])
    reads = mem.data_reads()
    json.dump(result, open(os.path.join(out or OUT, name + '.json'), 'w'))
    print('%-14s %5d pruchodu, konec %-7s mistnost %2d, zivotu %d'
          % (name, len(passes), end, mem.peek(0xE538), mem.peek(0xAB55)), flush=True)
    stats['end'] = end
    stats['won'] = result['won']
    return len(passes), reads, set(pcs), scroll, finale, arcade_t, stats


def record_named(name):
    return record(name, scenarios()[name])


def game_instructions():
    """Začátky instrukcí kódu hry (bez titulky, menu, ukázky, hudby, joysticku)."""
    code = S.code_bytes()
    starts = set()
    for line in open(os.path.join(S.L.ROOT, 'sources', 'asm', 'pyjamarama.skool')):
        m = re.match(r'^[ *a-z]\$([0-9A-F]{4}) ', line)
        if m:
            starts.add(int(m.group(1), 16))
    return sorted(a for a in starts if a in code and not any(lo <= a < hi for lo, hi in NOT_GAME))


def runs(missed, instr):
    """Neprovedené instrukce jako úseky po sobě jdoucích instrukcí."""
    order = {a: n for n, a in enumerate(instr)}
    out = []
    for a in missed:
        if out and order[a] == order[out[-1][1]] + 1:
            out[-1][1] = a
        else:
            out.append([a, a])
    return [(lo, hi + 1) for lo, hi in out]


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
    scroll, finale, arcade_t = [0, 0], [0, 0], [0, 0]
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for count, rd, p, sc, fi, ar, _ in pool.imap_unordered(record_named, names, chunksize=1):
            total += count
            reads |= rd
            pcs |= p
            for acc, part in ((scroll, sc), (finale, fi), (arcade_t, ar)):
                acc[0] += part[0]
                acc[1] += part[1]
    instr = game_instructions()
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu hry: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X-$%04X' % (lo, hi - 1) if hi - lo > 1 else '$%04X' % lo
                                           for lo, hi in runs(missed, instr)))
    mean = lambda acc: acc[0] / acc[1] if acc[1] else 0
    print('krok rakety %.0f T (%d), polozka zaveru %.0f T (%d), pruchod vlozene hry %.0f T = %.2f ms (%d)'
          % (mean(scroll), scroll[1], mean(finale), finale[1], mean(arcade_t), mean(arcade_t) / 3500, arcade_t[1]))
    if not args.names:
        json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump({'records': names, 'passes': total, 'covered': len(instr) - len(missed),
                   'instructions': len(instr), 'missed': missed, 'delayT': P.delay_t(),
                   'scrollStepT': mean(scroll), 'finaleItemT': mean(finale), 'arcadePassT': mean(arcade_t)},
                  open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/rules/' % (len(names), total))


if __name__ == '__main__':
    main()
