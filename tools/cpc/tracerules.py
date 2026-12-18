#!/usr/bin/env python3
"""Celá hra originálu CPC průchod po průchodu → `build/cpc/rules/*.json`.

    ./tools/cpc/tracerules.py [--list] [--keep] [záznam …]

Originál běží v simulátoru Z80 s firmwarem z ROM (`tools/cpc/simlib.py`)
**bez záplat kódu** – nástroj se jen dívá. Starty jinde než na začátku hry
jsou zápisem do dat (`pokes` před stavbou místnosti `$340A`, `late` před
kreslením Wallyho `$341C`) jako v `tracephysics.py`; klávesy jsou skript,
nebo hráč vložené hry (`bot`).

Průchod je úsek mezi dvěma z těchhle míst:

- `$341F` – hlavní smyčka (`at` = `loop`)
- `$55B6` – smyčka vložené hry (`arcade`); končí na ní i průchod, který do
  vložené hry vstoupil, vyčistil vlnu nebo v ní ztratil život
- `$3295` – návrat z čekání na klávesu na obrazovce konce (`key`): průchod,
  ve kterém došly životy nebo proběhl závěr, končí s první obrazovkou
  konce, další průchod je druhá obrazovka (kroky a procenta). Klávesu
  mačká nástroj, až na ni program čeká (`$3290`); volání `KM READ KEY` se
  do záznamu neberou – jejich počet je věc času, ne hry
- `$33CA` – návrat na titulku: konec záznamu (`end` = `title`)

Záznam průchodu je jako v `tracephysics.py` (`w`, `v`, `c`, `k`, `r`, `us`,
pera) a `at`. Ke každému záznamu si nástroj uloží `stat/<jméno>.json` (co
běh četl a provedl, časy, scénář) a ze všech dohromady zapíše
`build/cpc/rules/reads.json` (čtená data – vstup `tools/cpc/dumpgame.py`)
a `index.json` (průchody, kadence, pokrytí kódu hry, **změřené časy
závěru**: zpožďovací smyčka `$3D9D` mezi tóny a krok běžícího textu `$5FC7`
– originál tam na snímek nečeká). Celý běh trvá ≈ 3 h (šest procesů);
`--keep` nahraje jen záznamy, které chybí nebo mají jiný scénář.
"""
import argparse, collections, json, os, re, statistics, sys, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
import soundlib                                                   # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rules')
STAT = os.path.join(OUT, 'stat')
LOOP, ARCADE, KEY, TITLE = 0x341F, 0x55B6, 0x3295, 0x33CA
KEY_FLUSH, KEY_WAIT = 0x328A, 0x3290
AT = {LOOP: 'loop', ARCADE: 'arcade', KEY: 'key'}
RAM = P.RAM
READ_KEY = 0xBB1B
BEEP = (0x3D9D, 0x3DA5)         # zpožďovací smyčka závěru: vstup, `RET`
TICKER = (0x5FC7, 0x603C)       # krok běžícího textu závěru: vstup, `RET`
SPACE = 47

# co není hra: start programu, titulka a ukázková hra, ESC, hudba titulky
NOT_GAME = ((0x2000, 0x2057), (0x2080, 0x20ED), (0x33CA, 0x33D0), (0x34E2, 0x35A6), (0x35AC, 0x3609),
            (0x2BF6, 0x2BF7), (0x3A1A, 0x3A3D), (0x3E64, 0x3E65), (0xA465, 0xA563))

ROOM, POCKET1, POCKET2, LIVES = P.ROOM, P.POCKET1, P.POCKET2, P.LIVES
X, Y, GLASS, TIME = P.X, P.Y, P.GLASS, P.TIME
FLAG_A9, FLAG_AA, FLAG_AE = P.FLAG_A9, P.FLAG_AA, P.FLAG_AE
FOOD, FOOD_LIST = 0x4E3C, 0x4E11
SEEN_OBJECTS, SEEN_ROOMS, STEPS = 0x2457, 0x2497, 0x24B5
WAVE, WAVES, WAVE_COLOUR, SHAPES = 0x5564, 0x554D, 0x53DA, 0x546D
INVADERS, BOMBS, IN_ARCADE = 0x5381, 0x578C, 0x51B7
word = P.word


def shooter(ram, index, state):
    """Hráč vložené hry: mimo ni jde ke vchodu, v ní střílí a uhýbá."""
    wx, wy = ram[X], ram[Y]
    if not ram[IN_ARCADE]:
        # místnost 21: vchod je bod `$84,$88` – skok doprava
        if ram[ROOM] != 0x15 or wy != 0x98:
            return ''
        return 'R' if wx < 0x78 else 'RJ'
    if state.get('leave') is not None and index >= state['leave']:
        return 'L'
    invaders = [(ram[a], ram[a + 1]) for a in range(INVADERS, INVADERS + 24, 2) if ram[a] != 0xFE]
    bombs = [(ram[a], ram[a + 1]) for a in range(BOMBS, BOMBS + 9, 3) if ram[a] != 0xFF]
    for bx, by in bombs:
        if by >= 0x60 and -10 <= bx - wx <= 10:
            away = 'R' if bx <= wx else 'L'
            if away == 'L' and wx <= 0x10:
                away = 'R'
            if away == 'R' and wx >= 0x8A:
                away = 'L'
            return away
    if not invaders:
        return ''
    low = max(y for x, y in invaders)
    tx = min((x for x, y in invaders if y == low), key=lambda x: abs(x - wx))
    if abs(tx - wx) <= 4:
        return 'J'
    if tx > wx:
        return 'R' if abs(tx - wx) > 10 else 'RJ'
    if wx <= 0x0E:
        return 'J'
    return 'L' if abs(tx - wx) > 10 else 'LJ'


def dodger(ram, index, state):
    """Jako `shooter`, ale nestřílí – nepřátelé dojdou až dolů (`$54E4`)."""
    keys = shooter(ram, index, state)
    return keys if not ram[IN_ARCADE] else (keys if keys in ('L', 'R') and index % 7 else '')


BOTS = {'shooter': shooter, 'dodger': dodger}


def scenarios():
    """Záznamy: jméno → {pokes, late, keys | bot, passes, keymap, leave}."""
    out = {}

    def add(name, keys, room=1, x=None, y=None, pokes=None, late=None, keymap=0, bot=None, passes=None,
            leave=None):
        late = list(late or [])
        if x is not None:
            late += [[X, x], [Y, y]]
        out[name] = {'pokes': [[ROOM, room]] + list(pokes or []), 'late': late, 'keys': keys,
                     'keymap': keymap, 'bot': bot, 'passes': passes, 'leave': leave}

    ways = P.entries()
    # celé partie od startu originálu do konce hry: procházky bez zápisu do dat
    for seed in range(6):
        add('game%d' % seed, P.walk(2000 + seed, 9000), keymap=seed % 5)
    # stání v každé místnosti: rutina místnosti sama (a balon místnosti 0)
    for room in range(D.ROOMS):
        x, y = ways.get(room, [(0x40, 0x98)])[0]
        add('idle%02d' % room, [(700, '')], room=room, x=x, y=y)
    # jídlo: sedm kusů v pořadí seznamu `$4E11`, Wally jde přes místo; hladina
    # sklenice od prázdné po plnou
    food = [(0x02, 0x82), (0x0F, 0x64), (0x15, 0x6E), (0x11, 0x28), (0x09, 0x69), (0x1A, 0x55), (0x17, 0x28)]
    for n, (room, fx) in enumerate(food):
        for k, level in enumerate((0x00, 0x05, 0x09, 0x0A, 0x0B, 0x14, 0x1F)):
            if k and (n + k) % 3:
                continue
            start = fx - 0x14 if fx >= 0x40 else fx + 0x14
            way = 'R' if start < fx else 'L'
            back = 'L' if way == 'R' else 'R'
            add('food%d_%02x' % (n, level), [(5, ''), (30, way), (20, ''), (20, back), (30, way), (60, '')],
                room=room, x=start, y=0x98, pokes=word(FOOD, FOOD_LIST + 3 * n) + [[GLASS, level]])
    # druhé jídlo seznamu (položka o `$16` dál = o čtyři kusy): ukazatel na
    # jídlo místnosti 2, Wally v místnosti 9; ukazatel na místnost 17, Wally v 2
    add('food2nd09', [(5, ''), (30, 'R'), (60, ''), (30, 'L'), (30, 'R')], room=0x09, x=0x55, y=0x98,
        pokes=[[GLASS, 0x10]])
    add('food2nd02', [(5, ''), (30, 'R'), (60, '')], room=0x02, x=0x6E, y=0x98,
        pokes=word(FOOD, FOOD_LIST + 9) + [[GLASS, 0x10]])
    # zábradlí: místnost 16, bod `$78,$88` ve skoku; s ovladačem pásu `$12`
    # i bez něj, s helmou na výměnu `$1A` (místnost 13 po jízdě)
    after = [(120, ''), (30, 'R'), (40, 'L'), (14, 'LJ'), (60, 'L'), (60, 'R')]
    for variant, pokes in enumerate(([[POCKET1, 0x12]], [[POCKET2, 0x12], [POCKET1, 0x1A]], [],
                                     [[POCKET1, 0x12], [POCKET2, 0x1A]])):
        for n, start in enumerate((0x70, 0x74, 0x78)):
            add('ride%d%s' % (variant, 'abc'[n]), [(4, ''), (14, 'RJ')] + after, room=0x10, x=start, y=0x98,
                pokes=pokes)
        add('belt%d' % variant, P.walk(3200 + variant, 600), room=0x10, x=0x40, y=0x98, pokes=pokes)
    # balon místnosti 9 s nůžkami `$11`
    for variant, pokes in enumerate(([[POCKET1, 0x11]], [[POCKET2, 0x11]], [])):
        add('lift9%d' % variant, [(5, ''), (40, 'L'), (20, 'R'), (40, 'L'), (300, ''), (100, 'R'), (60, 'L')],
            room=0x09, x=0x30, y=0x98, pokes=pokes)
    # mucholapky místnosti 6: zalité a kbelík nesený / položený / jinde
    for variant, pokes in enumerate(([[FLAG_AA, 1], [POCKET1, 0x10]], [[FLAG_AA, 1], [0x250F, 0x10]],
                                     [[FLAG_AA, 1]], [[POCKET2, 0x10]])):
        add('traps%d' % variant, P.walk(3300 + variant, 500), room=0x06, x=0x40, y=0x98, pokes=pokes)
    # místnost 15 s helmou, místnost 28 s hasičákem, místnost 29 s magnetem
    for variant, pokes in enumerate(([[POCKET1, 0x0F]], [[POCKET2, 0x0F]])):
        add('helmet%d' % variant, P.walk(3400 + variant, 500), room=0x0F, x=0x74, y=0x98, pokes=pokes)
    for variant, pokes in enumerate(([[POCKET1, 0x0A]], [[POCKET2, 0x0A]], [])):
        add('fire%d' % variant, [(20, ''), (80, 'R'), (60, ''), (50, 'L'), (80, 'R')] + P.walk(3500 + variant, 300),
            room=0x1C, x=0x4A, y=0x28, pokes=pokes)
    for variant, pokes in enumerate(([[POCKET1, 0x04]], [[POCKET2, 0x04]])):
        add('magnet%d' % variant, [(10, ''), (14, 'R'), (14, 'RJ'), (300, ''), (80, 'R'), (60, 'RJ'), (100, 'L')],
            room=0x1D, x=0x0B, y=0x98, pokes=pokes)
        add('magnetwalk%d' % variant, P.walk(3700 + variant, 900), room=0x1D, x=0x0B, y=0x98, pokes=pokes)
    # balon místnosti 0: s posledním životem (konec hry), se skoro plnou sklenicí
    add('balloonlast', [(400, '')], room=0, x=0x89, y=0x28, late=[[LIVES, 1]])
    add('balloonlow', [(110, ''), (4, 'L'), (400, '')], room=0, x=0x89, y=0x28,
        pokes=word(TIME, 2) + [[GLASS, 0x1F]])
    # závěr: místnost 20 s klíčem `$1F`; jednou se vším sebraným (100 %)
    add('finale', [(5, ''), (10, 'R'), (40, '')], room=0x14, x=0x4C, y=0x98, pokes=[[POCKET1, 0x1F]])
    add('finale2', [(5, ''), (10, 'L'), (40, '')], room=0x14, x=0x60, y=0x98, pokes=[[POCKET2, 0x1F]])
    full = [[SEEN_OBJECTS + 2 * n, 1] for n in range(32)] + [[SEEN_ROOMS + n, 1] for n in range(30)]
    add('finale100', [(5, ''), (10, 'R'), (40, '')], room=0x14, x=0x4C, y=0x98,
        pokes=[[POCKET1, 0x1F]] + full + [[STEPS, 0x34], [STEPS + 1, 0x12], [STEPS + 2, 0x05]])
    # konec hry s počítadlem kroků ve všech řádech a s polovinou sebraného
    half = [[SEEN_OBJECTS + 2 * n, 1] for n in range(0, 32, 2)] + [[SEEN_ROOMS + n, 1] for n in range(0, 30, 3)]
    low = word(TIME, 3) + [[GLASS, 0x1F]]
    for variant, steps in enumerate(([0x99, 0x99, 0x99, 0x99], [0x00, 0x00, 0x00, 0x01], [0x07, 0x00, 0x30, 0x00],
                                     [0x00, 0x00, 0x00, 0x00])):
        add('over%d' % variant, [(10, ''), (12, 'L'), (60, '')], late=[[LIVES, 1]],
            pokes=low + half + [[STEPS + n, v] for n, v in enumerate(steps)])
    # vložená hra: každá ze sedmi vln (ukazatel `($5564)`, tvary nepřátel
    # a barva), hráč střílí do vyčištění vlny a kus další; po sedmé vlně
    # život navíc
    waves = [(0x75, 0x7A), (0x7B, 0x7F), (0x93, 0x99), (0x99, 0x9B), (0xAD, 0xB3), (0xB3, 0xBB), (0xBB, 0xBF)]
    for n, (first, last) in enumerate(waves):
        pokes = word(WAVE, WAVES + 2 * (n + 1)) + word(WAVE_COLOUR, 0x555C + n) \
            + [[SHAPES, first], [SHAPES + 1, first + 1], [SHAPES + 2, first], [SHAPES + 3, last]]
        add('wave%d' % (n + 1), None, room=0x15, x=0x60, y=0x98, pokes=pokes, bot='shooter', passes=2500)
    pokes = word(WAVE, WAVES + 14) + word(WAVE_COLOUR, 0x555C + 6) \
        + [[SHAPES, 0xBB], [SHAPES + 1, 0xBC], [SHAPES + 2, 0xBB], [SHAPES + 3, 0xBF]]
    add('wave7lives', None, room=0x15, x=0x60, y=0x98, bot='shooter', passes=2500, pokes=pokes,
        late=[[LIVES, 2]])
    # vložená hra: stání (nepřátelé dojdou dolů a berou životy do konce hry),
    # odchod vlevo po chvíli střelby, poslední život, procházka
    add('arcadeidle', [(5, ''), (14, 'RJ'), (3000, '')], room=0x15, x=0x78, y=0x98)
    add('arcadeleave', None, room=0x15, x=0x60, y=0x98, bot='shooter', passes=900, leave=400)
    add('arcadelast', None, room=0x15, x=0x60, y=0x98, bot='shooter', passes=4000,
        pokes=[[GLASS, 0x1C]], late=[[LIVES, 1]])
    # nepřátelé vložené hry až dole (`$54E4`): stání s mnoha životy
    add('arcadedeep', [(5, ''), (14, 'RJ'), (7000, '')], room=0x15, x=0x78, y=0x98, late=[[LIVES, 9]])
    # … a totéž zápisem do dat uprostřed záznamu (spodní řada na y `$9E`)
    add('arcadebottom', [(5, ''), (14, 'RJ'), (400, '')], room=0x15, x=0x78, y=0x98)
    out['arcadebottom']['mid'] = {'60': [[0x5394, 0x9E], [0x5396, 0x9E], [0x5398, 0x9E]]}
    # ★ pravý kraj pásu místnosti 16 (`$4724`) leží za východem `$9B`: ve hře
    # se tam nedojde a originál se startem tam zůstane viset – bez záznamu
    # místnost 13: výměna klíče bez jízdy po zábradlí (`$29DF`)
    add('key13', [(40, ''), (30, 'L'), (30, 'R'), (40, '')], room=0x0D, x=0x66, y=0x80, pokes=[[POCKET1, 0x1A]])
    add('key13b', [(10, ''), (60, 'L'), (60, 'R'), (20, 'RJ'), (60, 'L'), (20, 'LJ'), (40, '')], room=0x0D, x=0x80, y=0x98,
        pokes=[[POCKET2, 0x1A]])
    add('arcadewalk', [(5, ''), (14, 'RJ')] + P.walk(3600, 1500), room=0x15, x=0x78, y=0x98)
    # všechny záznamy CPC-M3 (start, procházky, každá místnost z každého
    # vchodu, životy, hlídač, předměty a příznaky, výtah) – teď s nepřáteli,
    # s jídlem a bez konce na akci 18–20
    for name, sc in P.scenarios().items():
        out[name] = dict(sc, bot=None, passes=None, leave=None)
    return out


def record(name, sc, out=None, sound=None):
    """`sound` = adresář: místo záznamu hry zapíše záznam zvuku (`tools/cpc/soundlib.py`;
    týž běh, nástroj se jen dívá víc)."""
    m = S.at_game()
    ram = m.mem.ram
    f = cpcemu.HARDWARE_TO_FIRMWARE
    keymap = P.KEYMAPS[sc['keymap']]

    def colours():
        return {'inks': [f[i] for i in m.inks[:16]], 'border': f[m.inks[16]], 'mode': m.mode}

    before = dict(colours(), ram=S.b64(ram[RAM[0]:RAM[1]]), video=S.b64(m.video()))
    m.clear()
    m.pcs = set()
    results, randoms, pending = [], [], []
    beeps, ticks, entered, hashes = [], [], {}, []

    def test_key(mm):
        m._firmware(mm)
        s = m.r[S.SP]
        pending.append(ram[s] | ram[(s + 1) & 0xFFFF] << 8)

    def key_result(mm):
        if pending and pending[-1] == m.r[S.PC]:
            pending.pop()
            results.append(0 if m.r[cpcemu.F] & 0x40 else 1)

    m.traps[P.TEST_KEY] = test_key

    # stav uprostřed průchodu (`h`): otisk videopaměti při každém čekání na
    # snímek, otisk bloku při každém `SOUND QUEUE`, otisk videopaměti na
    # vstupu zpoždění závěru a na konci kroku jeho textu
    def crc_video():
        return zlib.crc32(bytes(m.video()))

    def wait_frame(mm):
        n = len(m.firmware)
        m._firmware(mm)
        if len(m.firmware) > n:
            hashes.append(crc_video())

    def sound_queue(mm):
        n = len(m.firmware)
        hl = m.r[cpcemu.H] << 8 | m.r[cpcemu.L]
        block = bytes(ram[hl:hl + 9])
        m._firmware(mm)
        if len(m.firmware) > n:
            hashes.append(zlib.crc32(block))

    m.traps[0xBD19] = wait_frame
    m.traps[0xBCAA] = sound_queue
    for a in P.key_returns():
        m.traps[a] = key_result
    for a in P.R_READS:
        m.traps[a + 2] = lambda mm: randoms.append(m.r[cpcemu.A])
    # obrazovky konce: klávesa, až na ni program čeká
    # ★ drží-li hráč mezerník, když životy dojdou, musí firmware nejdřív
    # vidět klávesu puštěnou (dva snímky), jinak nový stisk nepozná
    held_space = []

    def key_flush(mm):
        if not m.keys[SPACE >> 3] & 1 << (SPACE & 7) and not held_space:
            held_space.append(m.us)
        m.release()

    def key_wait(mm):
        if not held_space or m.us - held_space[0] >= 2 * P.FRAME_US:
            m.press(SPACE)
            del held_space[:]

    m.traps[KEY_FLUSH] = key_flush
    m.traps[KEY_WAIT] = key_wait
    # časy závěru
    for (enter, leave_at), times in ((BEEP, beeps), (TICKER, ticks)):
        def enter_trap(mm, enter=enter):
            entered[enter] = m.us
            if enter == BEEP[0]:
                hashes.append(crc_video())

        def leave_trap(mm, enter=enter, times=times):
            times.append(m.us - entered[enter])
            if enter == TICKER[0]:
                hashes.append(crc_video())

        m.traps[enter] = enter_trap
        m.traps[leave_at] = leave_trap

    log = soundlib.SoundLog(m) if sound else None
    state0 = log.state() if sound else None

    def calls():
        out = []
        for us, pc, a, b, c, d, e, h, l, ret in m.firmware:
            regs = {'A': [a], 'ABC': [a, b, c], 'BC': [b, c], 'HL': [h << 8 | l], 'H,L': [h, l], '': []}
            if pc == READ_KEY:
                continue
            if pc not in P.CALLS:
                raise RuntimeError('%s: volání firmwaru $%04X, které převod nevede' % (name, pc))
            out.append([pc] + regs[P.CALLS[pc]])
        return out

    def diff(old, old_video):
        new, video = ram[RAM[0]:RAM[1]], m.video()
        return dict(colours(),
                    w=[[RAM[0] + i, new[i]] for i in range(len(old)) if old[i] != new[i]],
                    v=[[i, video[i]] for i in range(len(video)) if old_video[i] != video[i]],
                    c=calls(), k=list(results), r=list(randoms), h=list(hashes))

    old, old_video = bytes(ram[RAM[0]:RAM[1]]), m.video()
    m.run(stop={P.BUILD_ROOM}, limit_us=10_000_000)
    for a, v in sc['pokes']:
        m.poke(a, v)
    m.run(stop={P.WALLY}, limit_us=10_000_000)
    for a, v in sc['late']:
        m.poke(a, v)
    m.run(stop={LOOP}, limit_us=10_000_000)
    start = diff(old, old_video)
    if log:
        log.mark()
    stops = {LOOP, ARCADE, KEY, TITLE}
    passes = []
    end = 'script'
    bot, state = BOTS.get(sc['bot']), {'leave': sc['leave']}
    keys = P.expand(sc['keys']) if sc['keys'] is not None else None
    count = len(keys) if keys is not None else sc['passes']
    at = LOOP
    mid = {int(k): v for k, v in (sc.get('mid') or {}).items()}
    for index in range(count):
        held = keys[index] if keys is not None else (bot(ram, index, state) if at != KEY else '')
        m.release()
        m.press(*[keymap[k] for k in held])
        for a, v in mid.get(index, []):
            m.poke(a, v)
        old, old_video, t = bytes(ram[RAM[0]:RAM[1]]), m.video(), m.us
        del m.firmware[:], results[:], randoms[:], pending[:], hashes[:]
        P.leave(m, at)
        m.run(stop=stops, limit_us=300_000_000)
        at = m.r[S.PC]
        if at == TITLE:
            end = 'title'
            break
        if at not in AT:
            raise RuntimeError('%s: průchod %d neskončil (PC $%04X)' % (name, index, at))
        p = diff(old, old_video)
        p.update(keys=held, us=m.us - t, at=AT[at])
        if index in mid:
            p['pokes'] = mid[index]
        passes.append(p)
        if log:
            log.mark()
    if log:
        json.dump({'name': name, 'state0': state0, 'state1': log.state(), 'events': log.events, 'end': end,
                   'passes': len(passes), 'us': sum(p['us'] for p in passes)},
                  open(os.path.join(sound, name + '.json'), 'w'), separators=(',', ':'))
        return {'name': name, 'passes': len(passes)}
    result = {'name': name, 'pokes': sc['pokes'], 'late': sc['late'], 'keymap': sc['keymap'],
              'end': end, 'before': before, 'start': start, 'passes': passes}
    json.dump(result, open(os.path.join(out or OUT, name + '.json'), 'w'))

    image = S.L.memory_image()
    code = S.code_bytes()
    poked = {a for a, v in sc['pokes'] + sc['late'] + [x for v in mid.values() for x in v]}
    reads = {a for a in m.mem.reads - code if RAM[0] <= a < RAM[1]} - poked
    start_ram = S.base64.b64decode(before['ram'])
    state_bytes = {(a, start_ram[a - RAM[0]]) for a in reads
                   if a >= S.PROGRAM[0] and start_ram[a - RAM[0]] != image[a]}
    operands = {(a, start_ram[a - RAM[0]]) for a in m.mem.reads & code
                if S.PROGRAM[0] <= a < RAM[1] and start_ram[a - RAM[0]] != image[a]}
    executed = {a for a in m.pcs if S.PROGRAM[0] <= a < RAM[1]}
    waits = [sum(1 for c in p['c'] if c[0] == 0xBD19) for p in passes]
    frames = [round(p['us'] / P.FRAME_US) for p in passes]
    kinds = collections.Counter(p['at'] for p in passes)
    print('%-14s %5d průchodů (%s), konec %-6s místnost %2d' % (
        name, len(passes), ' '.join('%s %d' % kv for kv in sorted(kinds.items())), end, ram[ROOM]), flush=True)
    loop = lambda kind: [p['us'] for p, w, q in zip(passes, waits, [None] + passes[:-1])
                         if p['at'] == kind and (q is None or q['at'] == kind) and w <= 12]
    stat = {'name': name, 'sc': json.loads(json.dumps(sc)), 'passes': len(passes), 'reads': sorted(reads),
            'state': sorted(state_bytes), 'operands': sorted(operands), 'executed': sorted(executed),
            'cadence': [[w, fr, n] for (w, fr), n in sorted(collections.Counter(zip(waits, frames)).items())],
            'us': loop('loop'), 'arcadeUs': loop('arcade'), 'beeps': beeps, 'ticks': ticks,
            'end': end, 'keys': kinds.get('key', 0), 'arcade': kinds.get('arcade', 0)}
    if out is None:
        json.dump(stat, open(os.path.join(STAT, name + '.json'), 'w'))
    return stat


def record_named(name):
    return record(name, scenarios()[name])


def game_instructions():
    inside = lambda a: any(lo <= a < hi for lo, hi in NOT_GAME)
    return sorted(a for a in P.instructions() if not inside(a))


def runs(addresses):
    """Adresy → souvislé úseky (podle pořadí instrukcí)."""
    instr = sorted(P.instructions())
    index = {a: i for i, a in enumerate(instr)}
    out = []
    for a in addresses:
        if out and index[a] == index[out[-1][1]] + 1:
            out[-1][1] = a
        else:
            out.append([a, a])
    return out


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
            print('%-14s místnost %2d, %5d průchodů' % (
                name, sc['pokes'][0][1], len(P.expand(sc['keys'])) if sc['keys'] is not None else sc['passes']))
        print('%d záznamů' % len(all_sc))
        return
    os.makedirs(STAT, exist_ok=True)

    def kept(name):
        path = os.path.join(STAT, name + '.json')
        if not (os.path.exists(path) and os.path.exists(os.path.join(OUT, name + '.json'))):
            return False
        return json.load(open(path))['sc'] == json.loads(json.dumps(all_sc[name]))

    names = args.names or list(all_sc)
    if args.keep:
        names = [name for name in names if not kept(name)]
    S.at_game()                 # stav startu hry jednou, před rozdělením na procesy
    if names:
        from multiprocessing import Pool
        with Pool(min(6, len(names))) as pool:
            for r in pool.imap_unordered(record_named, names, chunksize=1):
                pass
    # záznamy, které už ve scénářích nejsou, pryč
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
    reads, state, operands, pcs, total = set(), set(), set(), set(), 0
    cadence, us, arcade_us, beeps, ticks = collections.Counter(), [], [], [], []
    ends, keys, arcade = collections.Counter(), 0, 0
    for name in names:
        r = json.load(open(os.path.join(STAT, name + '.json')))
        total += r['passes']
        reads |= set(r['reads'])
        state |= {tuple(v) for v in r['state']}
        operands |= {tuple(v) for v in r['operands']}
        pcs |= set(r['executed'])
        cadence += collections.Counter({(w, fr): n for w, fr, n in r['cadence']})
        us += r['us']
        arcade_us += r['arcadeUs']
        beeps += r['beeps']
        ticks += r['ticks']
        ends[r['end']] += 1
        keys += r['keys']
        arcade += r['arcade']
    median = lambda v: statistics.median(v) if v else 0
    print('čekání na snímek → snímky průchodu: %s'
          % ' '.join('%d→%d:%d' % (w, fr, n) for (w, fr), n in sorted(cadence.items())))
    print('hlavní smyčka: %d průchodů, medián %.1f ms, průměr %.1f ms'
          % (len(us), median(us) / 1e3, sum(us) / max(1, len(us)) / 1e3))
    print('vložená hra: %d průchodů, medián %.1f ms, průměr %.1f ms'
          % (len(arcade_us), median(arcade_us) / 1e3, sum(arcade_us) / max(1, len(arcade_us)) / 1e3))
    print('závěr: %d zpoždění mezi tóny, medián %d µs; %d kroků textu, medián %d µs'
          % (len(beeps), median(beeps), len(ticks), median(ticks)))
    instr = game_instructions()
    missed = [a for a in instr if a not in pcs]
    print('pokrytí kódu hry: %d z %d instrukcí' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedené: ' + ' '.join('$%04X' % a if a == b else '$%04X-$%04X' % (a, b)
                                         for a, b in runs(missed)))
    print('stav jiný než kazeta: %s' % ' '.join('$%04X=%02X' % s for s in sorted(state)))
    print('operandy jiné než kazeta: %s' % ' '.join('$%04X=%02X' % s for s in sorted(operands)))
    print('konce: %s; obrazovek konce %d, průchodů vložené hry %d'
          % (' '.join('%s %d' % kv for kv in sorted(ends.items())), keys, arcade))
    if True:
        json.dump({'reads': sorted(reads), 'state': sorted(state), 'operands': sorted(operands),
                   'executed': sorted(pcs)}, open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump({'records': names, 'passes': total, 'covered': len(instr) - len(missed),
                   'instructions': len(instr), 'missed': missed,
                   'passUsMedian': median(us), 'passUsMean': sum(us) / max(1, len(us)),
                   'arcadeUsMedian': median(arcade_us), 'arcadeUsMean': sum(arcade_us) / max(1, len(arcade_us)),
                   'beepUs': median(beeps), 'tickUs': median(ticks), 'tickUsMean': sum(ticks) / max(1, len(ticks)),
                   'ends': dict(ends), 'endScreens': keys, 'arcadePasses': arcade,
                   'cadence': [[w, fr, n] for (w, fr), n in sorted(cadence.items())]},
                  open(os.path.join(OUT, 'index.json'), 'w'), indent=1)
    print('%d záznamů, %d průchodů -> build/cpc/rules/' % (len(names), total))


if __name__ == '__main__':
    main()
