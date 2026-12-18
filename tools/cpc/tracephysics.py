#!/usr/bin/env python3
"""Hlavní smyčka originálu CPC průchod po průchodu → `build/cpc/physics/*.json`.

    ./tools/cpc/tracephysics.py [--list] [záznam …]

Originál běží v simulátoru Z80 s firmwarem z ROM (`tools/cpc/simlib.py`) od
startu hry `$33D0` a hlavní smyčkou `$341F` se skriptem kláves. Záznam =
jeden běh:

- `before`: paměť `$0040`–`$A89F`, videopaměť, pera a rámeček na `$33D0`
- `start`: co se změnilo do prvního příchodu na `$341F`
- `passes`: po každém průchodu (`$341F` → `$341F`) klávesy, změněné bajty
  paměti (`w`) a videopaměti (`v`), **volání firmwaru programem v pořadí**
  (`c`: `MC WAIT FLYBACK`, `SCR SET INK` s perem a barvami, `KM RESET`,
  `KM TEST KEY` s číslem klávesy, `SOUND QUEUE` s adresou bloku), výsledky
  `KM TEST KEY` (`k`), bajty registru R (`r`) a čas v µs

**CPC-M3 je hra bez nepřátel** (`MILNIKY.md`): rutina místnosti `$464E`
(nepřátelé a zařízení, CPC-M4 / CPC-M5) a jídlo `$4E3E` (CPC-M4) mají na
první instrukci `RET` – jediné dvě záplaty kódu. Všechno ostatní se
nastavuje zápisem do dat: `pokes` před stavbou místnosti (`$340A`: místnost
`$4456`, kapsy `$29BA` / `$29BB`, příznaky `$51A7`–`$51B1`, sklenice,
hlídač …), `late` před kreslením Wallyho (`$341C`: poloha `$5873`, životy
`$30C8`).

Klávesy drží nástroj v matici stroje a čte je firmware (přerušení), takže
`KM TEST KEY` vrací, co by vrátil ve hře – výsledek je v záznamu a převod
ho dostává odtud.

Běh končí po posledním průchodu skriptu, příchodem na konec hry `$3380`
(životy došly), nebo na akci skriptu z CPC-M4 (jízda po zábradlí, vložená
hra, závěr – rozdělaný průchod se nezapíše). Vedle záznamů zapíše
`build/cpc/physics/reads.json` (adresy dat, která hra četla – vstup
`tools/cpc/dumpgame.py`) a `index.json` (průchody, časy, pokrytí instrukcí
kódu CPC-M3).
"""
import argparse, collections, json, os, random, re, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402
import dumpscripts as D                                           # noqa: E402

OUT = os.path.join(S.L.BUILD, 'physics')
BUILD_ROOM, WALLY, LOOP, GAME_OVER = 0x340A, 0x341C, 0x341F, 0x3380
ROOM_ROUTINE, FOOD = 0x464E, 0x4E3E
RET = 0xC9
RAM = (0x0040, 0xA8A0)          # nad tím je zásobník programu a paměť firmwaru
R_READS = (0x4767, 0x5510, 0x5B36, 0x603D)      # LD A,R
FRAME_US = 312 * 64
TEST_KEY = 0xBB1E
# akce skriptu, které patří do CPC-M4: zábradlí (18), vložená hra (19), závěr (20)
M4_ACTIONS = tuple(a for _, _, a in D.ACTIONS[18:])
# volání firmwaru, jak je vede převod: vstup → registry
CALLS = {0xBD19: '', 0xBB03: '', 0xBB1E: 'A', 0xBC32: 'ABC', 0xBCAA: 'HL',
         0xBC0E: 'A', 0xBC38: 'BC', 0xBC3E: 'H,L'}

# kód CPC-M3 (pro výpis pokrytí): rutiny, které převod `app/cpc/gameLogic.js`
# má a hra bez nepřátel je volá
M3_CODE = ((0x20ED, 0x2101), (0x21EA, 0x221D), (0x2378, 0x23F5), (0x24D4, 0x24FB),
           (0x2979, 0x2C3C), (0x3108, 0x3142), (0x341F, 0x3445), (0x35A6, 0x35B7),
           (0x3E50, 0x4018), (0x4023, 0x4146), (0x46FD, 0x4703), (0x4978, 0x49D5),
           (0x57F2, 0x5813), (0x5815, 0x584C), (0x5875, 0x588D), (0x588F, 0x599C),
           (0x599D, 0x5B0C), (0x5B0D, 0x5C23), (0x5C26, 0x5C66), (0x5FB7, 0x5FC7))
NOT_M3 = ((0x35AC, 0x35B7),     # ESC stisknutý: zpět na úvod (věc modelu)
          (0x3FAB, 0x3FB9),     # ztráta života ve vložené hře
          (0x5ADD, 0x5B0C),     # střela vložené hry
          (0x3E64, 0x3E65),     # ležící Wally vlevo od x 8: Wally nemá x pod 4
          (0x2BF6, 0x2BF7))     # návrat z posunu pruhu do ukázkové hry

# klávesy: čísla firmwaru pro vlevo, vpravo, skok – pět sad, které program zná
KEYMAPS = ({'L': 34, 'R': 27, 'J': 47},     # O, P, mezerník
           {'L': 8, 'R': 1, 'J': 0},        # kurzorové
           {'L': 74, 'R': 75, 'J': 76},     # joystick
           {'L': 67, 'R': 59, 'J': 47},     # Q, W
           {'L': 15, 'R': 7, 'J': 0})       # f0, f.

# proměnné hry (`disasm_notes.md`)
ROOM, POCKET1, POCKET2, LIVES = 0x4456, 0x29BA, 0x29BB, 0x30C8
X, Y = 0x5873, 0x5874
COUNT_A7, FLAG_A8, FLAG_A9, FLAG_AA, FLAG_AE, STATE_B1 = 0x51A7, 0x51A8, 0x51A9, 0x51AA, 0x51AE, 0x51B1
GLASS, TIME = 0x51AF, 0x57F0
GUARD_ROOM, GUARD_NEXT = 0x4018, 0x4019


def expand(keys):
    """Skript kláves [(průchodů, 'LJ'), …] → klávesy každého průchodu."""
    out = []
    for count, held in keys:
        out.extend([held] * count)
    return out


def walk(seed, passes):
    """Náhodná procházka ze semínka: úseky chůze, skoků a stání."""
    rnd = random.Random(seed)
    out, total = [], 0
    while total < passes:
        held = rnd.choice(['R', 'R', 'R', 'L', 'L', 'L', 'RJ', 'LJ', 'J', '', 'R', 'L'])
        count = rnd.randint(1, 50) if held in ('R', 'L') else rnd.randint(1, 12)
        out.append((count, held))
        total += count
    return out


def entries():
    """Kam vedou východy: místnost → [(x, y)] z akcí `goto` všech skriptů."""
    M = S.L.memory_image()
    out = {}
    for room in range(D.ROOMS):
        for conds, acts in D.script(M, room)[0]:
            for name, p in acts:
                if name == 'goto' and (p[1], p[2]) not in out.setdefault(p[0], []):
                    out[p[0]].append((p[1], p[2]))
    return out


def word(address, value):
    return [[address, value & 255], [address + 1, value >> 8]]


def scenarios():
    """Záznamy: jméno → {pokes, late, keys, keymap}."""
    out = {}

    def add(name, keys, room=1, x=None, y=None, pokes=None, late=None, keymap=0):
        late = list(late or [])
        if x is not None:
            late += [[X, x], [Y, y]]
        out[name] = {'pokes': [[ROOM, room]] + list(pokes or []), 'late': late, 'keys': keys,
                     'keymap': keymap}

    # start hry jako originál: stání, chůze, skoky na místě i do stran
    add('start', [(30, ''), (60, 'R'), (10, ''), (30, 'L'), (5, ''), (14, 'J'), (20, ''),
                  (14, 'RJ'), (30, ''), (14, 'LJ'), (30, ''), (120, 'L'), (40, 'LJ'),
                  (150, 'R'), (60, 'RJ'), (30, '')])
    add('stand', [(150, '')])
    # náhodné procházky od startu, každá jinou sadou kláves
    for seed in range(5):
        add('walk%d' % seed, walk(seed, 1500), keymap=seed)
    # každá místnost: Wally na každém místě, kam do ní vede východ
    ways = entries()
    for room in range(D.ROOMS):
        for n, (x, y) in enumerate(ways.get(room, [(0x40, 0x98)])):
            add('room%02d%s' % (room, 'abcdefgh'[n]), walk(100 + room * 8 + n, 500),
                room=room, x=x, y=y)
    # energie: sklenice skoro plná a čas `($57F0)` na 3 → třetí krok chůze
    # dolije poslední řádek a bere život; pád na dno, ležící Wally, další život
    low = word(TIME, 3) + [[GLASS, 0x1F]]
    add('life', [(10, ''), (20, 'R'), (10, ''), (150, 'R'), (100, 'LJ')], pokes=low)
    add('lifejump', [(10, ''), (2, 'R'), (14, 'RJ'), (20, 'R'), (10, ''), (150, 'L')], pokes=low)
    add('lifefirst', [(10, 'R'), (100, 'R')], pokes=word(TIME, 1) + [[GLASS, 0x1F]])
    for room in (0, 9, 24, 28):
        x, y = ways[room][0]
        add('life%02d' % room, [(10, ''), (12, 'R'), (12, 'L'), (10, ''), (100, 'R')], room=room, x=x, y=y,
            pokes=low)
    # poslední život: konec hry
    add('lastlife', [(10, ''), (12, 'L'), (60, '')], pokes=low, late=[[LIVES, 1]])
    # dva životy: druhý obrázek života
    add('twolives', [(10, ''), (12, 'L'), (10, ''), (100, 'R')], pokes=low, late=[[LIVES, 2]])
    # sklenice po řádcích: čas na 1 a různá hladina
    for level in (0, 0x0F, 0x1E):
        add('glass%02x' % level, walk(40 + level, 700), pokes=word(TIME, 1) + [[GLASS, level]])
    # hlídač východu (podmínka 8): bez předmětu `$15` v místnosti `($4018)` –
    # do dveří se skáče (východ je o 16 řádků výš než Wally)
    door = [(60, 'R'), (14, 'RJ'), (20, ''), (60, 'L'), (80, 'R'), (14, 'RJ'), (40, '')]
    for room in (1, 3, 10, 15, 17):
        x, y = ways[room][0]
        add('guard%02d' % room, [(60, 'R')] + door, room=room, x=x, y=y, pokes=[[GUARD_ROOM, room]])
    # hlídač s málem energie (sklenice od `$1A`): rovnou ztráta života
    add('guardlow', door, pokes=[[GUARD_ROOM, 1], [GLASS, 0x1C]])
    add('guardedge', door, pokes=[[GUARD_ROOM, 1], [GLASS, 0x19]])
    add('guardedge2', door, pokes=[[GUARD_ROOM, 1], [GLASS, 0x1A]])
    add('guardlast', door, pokes=[[GUARD_ROOM, 1], [GLASS, 0x1C]], late=[[LIVES, 1]])
    # seznam místností hlídače na konci: ukazatel `($4019)` na poslední položky
    for at in (0x4020, 0x4021):
        add('guardring%02x' % (at & 255), door, pokes=[[GUARD_ROOM, 1]] + word(GUARD_NEXT, at))
    # hlídač dvakrát po sobě (ukazatel na položku s místností 1)
    add('guardtwice', door + [(60, 'L')] + door,
        pokes=[[GUARD_ROOM, 1], [GLASS, 0x15]] + word(GUARD_NEXT, 0x401F))
    # s předmětem `$15` projde
    add('towel', door, pokes=[[GUARD_ROOM, 1], [POCKET1, 0x15]])
    add('towel2', door, pokes=[[GUARD_ROOM, 1], [POCKET2, 0x15]])
    # ztráta života u pravého a levého okraje (ležící Wally se drží v místnosti)
    add('edgeright', [(70, 'R'), (60, '')], pokes=word(TIME, 50) + [[GLASS, 0x1F]])
    add('edgeleft', [(40, 'L'), (60, '')], pokes=word(TIME, 12) + [[GLASS, 0x1F]])
    add('edgeleft2', [(40, 'L'), (60, '')], x=0x0C, y=0x98, pokes=word(TIME, 2) + [[GLASS, 0x1F]])
    # předměty: každý v jedné kapse, procházka po místnostech, kde otevírá pravidlo
    M = S.L.memory_image()
    n = 0
    flags_on = [[FLAG_AE, 1], [COUNT_A7, 2], [FLAG_A8, 1]]
    for room in range(D.ROOMS):
        need = sorted({p[0] for conds, acts in D.script(M, room)[0]
                       for name, p in conds if name == 'carrying'})
        flags = sorted({name for conds, acts in D.script(M, room)[0] for name, p in conds
                        if name in ('flagAE', 'countA7', 'nocountA7', 'noflagA8', 'stateB1')})
        for obj in need:
            for variant in range(2):
                x, y = ways.get(room, [(0x40, 0x98)])[0]
                add('carry%02d_%02x%s' % (room, obj, 'ab'[variant]), walk(500 + n, 600),
                    room=room, x=x, y=y, pokes=[[POCKET1 + variant, obj]] + (flags_on if variant else []))
                n += 1
        if flags and not need:
            for variant in range(2):
                x, y = ways.get(room, [(0x40, 0x98)])[0]
                add('flags%02d%s' % (room, 'ab'[variant]), walk(900 + n, 600), room=room, x=x, y=y,
                    pokes=[[FLAG_AE, variant], [COUNT_A7, 2 * variant], [FLAG_A8, variant]])
                n += 1
    # dva předměty naráz: `$0D` a `$1D` (místnosti 11, 27), `$08` a `$0D`
    # v místnosti 25 (shodí `($51A9)`)
    for room in (11, 27):
        x, y = ways[room][0]
        for variant in range(2):
            add('laser%02d%s' % (room, 'ab'[variant]), walk(700 + room + variant, 200), room=room, x=x, y=y,
                pokes=[[POCKET1 + variant, 0x0D], [POCKET2 - variant, 0x1D], [FLAG_A9, variant]])
    add('laser25', [(10, ''), (30, 'L'), (20, 'LJ'), (30, '')], room=25, x=0x1E, y=0x88,
        pokes=[[POCKET1, 0x08], [POCKET2, 0x0D], [FLAG_A9, 1]])
    # nádoby FULL / EMPTY v kapsách při každé výměně: příznaky `$51A9`, `$51AA`, `$51AE`
    for variant in range(4):
        add('full%d' % variant, walk(1300 + variant, 500),
            pokes=[[POCKET1, 0x08 if variant & 1 else 0x0D], [POCKET2, 0x0D if variant & 1 else 0x13],
                   [FLAG_A9, variant >> 1], [FLAG_AA, variant & 1], [FLAG_AE, variant >> 1]])
    # předmět `$10` v místnosti 6 shazuje `($51AA)`
    add('bucket0', [(10, ''), (60, 'L'), (20, '')], room=6, x=0x30, y=0x98,
        pokes=[[POCKET1, 0x10], [FLAG_A9, 1], [FLAG_AA, 1]])
    add('bucket1', [(10, ''), (60, 'R'), (20, '')], room=6, x=0x60, y=0x98,
        pokes=[[POCKET2, 0x10], [FLAG_A9, 1], [FLAG_AA, 1]])
    # … a v místnosti 19 ho nahazuje; `$08` v místnosti 26 nahazuje `($51AE)`
    add('fill19', [(10, ''), (60, 'L'), (60, 'R')], room=19, x=0x50, y=0x98, pokes=[[POCKET1, 0x10]])
    add('fill26', [(10, ''), (60, 'L'), (60, 'R')], room=26, x=0x40, y=0x98, pokes=[[POCKET2, 0x08]])
    # místnost 18: bod `$44,$60` je nad podlahou – Wally jím propadne
    for flag in range(2):
        add('high18%s' % 'ab'[flag], [(30, ''), (50, 'R'), (50, 'L')], room=18, x=0x44, y=0x58,
            pokes=[[FLAG_A8, flag]])
    # výtah (místnost 8): čtyři stanoviště a východ podle `($51B1)`
    for state, x in enumerate((0x1E, 0x3C, 0x5A, 0x78)):
        n = (0x88 - x) // 2
        add('lift%d' % state, [(n, 'L'), (14, 'J'), (10, ''), (n + 6, 'R'), (14, 'RJ'), (40, ''),
                               (100, 'L'), (30, 'LJ')],
            room=8, x=0x88, y=0x98, pokes=[[COUNT_A7, 4]])
    # zapnutí výtahu v místnosti 4 a cesta k němu z místností 7, 15, 16, 22
    add('switch04', [(10, ''), (60, 'R'), (14, 'RJ'), (60, 'L'), (14, 'LJ'), (30, '')], room=4, x=0x30, y=0x98)
    for room, keys in ((7, [(80, 'R'), (14, 'RJ')]), (15, [(80, 'L'), (14, 'LJ')]),
                       (16, [(80, 'L'), (14, 'LJ')]), (22, [(80, 'L'), (14, 'LJ')])):
        x, y = ways[room][0]
        add('tolift%02d' % room, keys + [(60, ''), (40, 'L'), (14, 'LJ'), (40, 'R')], room=room, x=x, y=y,
            pokes=[[COUNT_A7, 3], [POCKET1, 0x15]])
    # posun pruhu obrazu (akce 16, 17): místnost 7 s `$08` a `($51AE)`, místnost 25 s `$08`
    add('scroll07', [(10, ''), (40, 'R'), (40, 'L'), (60, 'R')], room=7, x=0x60, y=0x98,
        pokes=[[POCKET1, 0x08], [FLAG_AE, 1]])
    add('scroll25', [(10, ''), (40, 'L'), (40, 'R'), (60, 'L')], room=25, x=0x1E, y=0x88,
        pokes=[[POCKET2, 0x08], [FLAG_AE, 1]])
    # místnost 13: výměna `$1A` čeká na `($29D7)` (podmínka 9) – tu nastaví
    # až jízda po zábradlí (CPC-M4), stavba místnosti ji nuluje
    add('helmet13', [(10, ''), (20, 'R'), (40, 'L'), (14, 'LJ'), (40, 'R')], room=13, x=0x66, y=0x80,
        pokes=[[POCKET1, 0x1A], [0x29D7, 1]])
    # magnet (akce 13): místnost 29 s `$04` – bod `$32,$91` je ve skoku
    add('magnet', [(10, ''), (40, 'R'), (14, 'RJ'), (30, 'R'), (14, 'LJ'), (40, 'L'), (14, 'J'),
                   (60, 'R'), (14, 'LJ')] + walk(77, 300), room=29, x=0x1A, y=0x98, pokes=[[POCKET1, 0x04]])
    return out


def instructions():
    """Adresy začátků instrukcí podle disassembly."""
    out = set()
    for line in open(S.ASM):
        m = re.match(r'^\$([0-9A-F]{4})  ([0-9a-f]+) +(\S+)', line)
        if m and m.group(3) not in ('DEFB', 'DEFM', 'DEFS', 'DEFW'):
            out.add(int(m.group(1), 16))
    return out


def key_returns():
    """Adresy za `CALL $BB1E` v programu."""
    image = S.L.memory_image()
    return {a + 3 for a in S.code_bytes()
            if image[a] == 0xCD and image[a + 1] == 0x1E and image[a + 2] == 0xBB}


def leave(m, at):
    """Provede instrukci na `at` (přerušení před ní nechá proběhnout)."""
    while True:
        n, was = m.instructions, m.r[S.PC]
        m.step()
        if was == at and m.instructions != n:
            return


def record(name, sc):
    m = S.at_game()
    ram = m.mem.ram
    f = cpcemu.HARDWARE_TO_FIRMWARE
    keymap = KEYMAPS[sc['keymap']]

    def colours():
        return {'inks': [f[i] for i in m.inks[:16]], 'border': f[m.inks[16]], 'mode': m.mode}

    # CPC-M3: bez nepřátel a bez jídla – jediné záplaty kódu
    m.poke(ROOM_ROUTINE, RET)
    m.poke(FOOD, RET)
    before = dict(colours(), ram=S.b64(ram[RAM[0]:RAM[1]]), video=S.b64(m.video()))
    m.clear()
    m.pcs = set()
    results, randoms = [], []
    pending = []

    def test_key(mm):
        m._firmware(mm)
        s = m.r[S.SP]
        pending.append(ram[s] | ram[(s + 1) & 0xFFFF] << 8)

    def key_result(mm):
        if pending and pending[-1] == m.r[S.PC]:
            pending.pop()
            results.append(0 if m.r[cpcemu.F] & 0x40 else 1)

    m.traps[TEST_KEY] = test_key
    for a in key_returns():
        m.traps[a] = key_result
    for a in R_READS:
        m.traps[a + 2] = lambda mm: randoms.append(m.r[cpcemu.A])

    def calls():
        out = []
        for us, pc, a, b, c, d, e, h, l, ret in m.firmware:
            regs = {'A': [a], 'ABC': [a, b, c], 'BC': [b, c], 'HL': [h << 8 | l], 'H,L': [h, l], '': []}
            if pc not in CALLS:
                raise RuntimeError('%s: volání firmwaru $%04X, které převod nevede' % (name, pc))
            out.append([pc] + regs[CALLS[pc]])
        return out

    def diff(old, old_video):
        new, video = ram[RAM[0]:RAM[1]], m.video()
        return dict(colours(),
                    w=[[RAM[0] + i, new[i]] for i in range(len(old)) if old[i] != new[i]],
                    v=[[i, video[i]] for i in range(len(video)) if old_video[i] != video[i]],
                    c=calls(), k=list(results), r=list(randoms))

    old, old_video = bytes(ram[RAM[0]:RAM[1]]), m.video()
    m.run(stop={BUILD_ROOM}, limit_us=10_000_000)
    for a, v in sc['pokes']:
        m.poke(a, v)
    m.run(stop={WALLY}, limit_us=10_000_000)
    for a, v in sc['late']:
        m.poke(a, v)
    m.run(stop={LOOP}, limit_us=10_000_000)
    start = diff(old, old_video)
    stops = {LOOP, GAME_OVER} | set(M4_ACTIONS)
    passes = []
    end = 'script'
    result = {'name': name, 'pokes': sc['pokes'], 'late': sc['late'], 'keymap': sc['keymap']}
    for index, held in enumerate(expand(sc['keys'])):
        m.release()
        m.press(*[keymap[k] for k in held])
        old, old_video, at = bytes(ram[RAM[0]:RAM[1]]), m.video(), m.us
        del m.firmware[:], results[:], randoms[:], pending[:]
        leave(m, LOOP)
        m.run(stop=stops, limit_us=120_000_000)
        pc = m.r[S.PC]
        if pc in M4_ACTIONS:
            end = 'm4'
            result['m4'] = {'keys': held, 'action': 18 + M4_ACTIONS.index(pc), 'k': list(results),
                            'r': list(randoms)}
            break
        p = diff(old, old_video)
        p.update(keys=held, us=m.us - at)
        passes.append(p)
        if pc == GAME_OVER:
            end = 'gameOver'
            break
    result.update(end=end, before=before, start=start, passes=passes)
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))

    # data: čtené dřív než zapsané, bez instrukcí; stav = jiné než kazeta
    image = S.L.memory_image()
    code = S.code_bytes()
    poked = {a for a, v in sc['pokes'] + sc['late']}
    reads = {a for a in m.mem.reads - code if RAM[0] <= a < RAM[1]} - poked
    start_ram = S.base64.b64decode(before['ram'])
    state = {(a, start_ram[a - RAM[0]]) for a in reads
             if a >= S.PROGRAM[0] and start_ram[a - RAM[0]] != image[a]}
    operands = {(a, start_ram[a - RAM[0]]) for a in m.mem.reads & code
                if S.PROGRAM[0] <= a < RAM[1] and a not in (ROOM_ROUTINE, FOOD)
                and start_ram[a - RAM[0]] != image[a]}
    executed = {a for a in m.pcs if S.PROGRAM[0] <= a < RAM[1]}
    waits = [sum(1 for c in p['c'] if c[0] == 0xBD19) for p in passes]
    frames = [round(p['us'] / FRAME_US) for p in passes]
    print('%-14s %5d průchodů, konec %-8s místnost %2d' % (name, len(passes), end, ram[ROOM]), flush=True)
    return {'passes': len(passes), 'reads': reads, 'state': state, 'operands': operands,
            'executed': executed, 'cadence': collections.Counter(zip(waits, frames)),
            'us': [p['us'] for p, w in zip(passes, waits) if w <= 3]}


def record_named(name):
    return record(name, scenarios()[name])


def coverage(pcs):
    inside = lambda a, ranges: any(lo <= a < hi for lo, hi in ranges)
    instr = sorted(a for a in instructions() if inside(a, M3_CODE) and not inside(a, NOT_M3))
    missed = [a for a in instr if a not in pcs]
    print('pokrytí kódu CPC-M3: %d z %d instrukcí' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedené: ' + ' '.join('$%04X' % a for a in missed))
    return len(instr) - len(missed), len(instr), missed


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name, sc in all_sc.items():
            print('%-14s místnost %2d, %5d průchodů' % (name, sc['pokes'][0][1], len(expand(sc['keys']))))
        print('%d záznamů, %d průchodů' % (len(all_sc), sum(len(expand(sc['keys'])) for sc in all_sc.values())))
        return
    os.makedirs(OUT, exist_ok=True)
    names = args.names or list(all_sc)
    S.at_game()                 # stav startu hry jednou, před rozdělením na procesy
    reads, state, operands, pcs, total = set(), set(), set(), set(), 0
    cadence, us = collections.Counter(), []
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for r in pool.imap_unordered(record_named, names):
            total += r['passes']
            reads |= r['reads']
            state |= r['state']
            operands |= r['operands']
            pcs |= r['executed']
            cadence += r['cadence']
            us += r['us']
    print('čekání na snímek → snímky průchodu: %s'
          % ' '.join('%d→%d:%d' % (w, fr, n) for (w, fr), n in sorted(cadence.items())))
    print('běžný průchod (do tří čekání): %d průchodů, medián %.1f ms, průměr %.1f ms'
          % (len(us), statistics.median(us) / 1e3, sum(us) / len(us) / 1e3))
    done, of, missed = coverage(pcs)
    print('stav jiný než kazeta: %s' % ' '.join('$%04X=%02X' % s for s in sorted(state)))
    print('operandy jiné než kazeta: %s' % ' '.join('$%04X=%02X' % s for s in sorted(operands)))
    if not args.names:
        json.dump({'reads': sorted(reads), 'state': sorted(state), 'operands': sorted(operands),
                   'executed': sorted(pcs)}, open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump({'records': names, 'passes': total, 'covered': done, 'instructions': of,
                   'missed': missed, 'passUsMedian': statistics.median(us),
                   'passUsMean': sum(us) / len(us),
                   'cadence': [[w, fr, n] for (w, fr), n in sorted(cadence.items())]},
                  open(os.path.join(OUT, 'index.json'), 'w'), indent=1)
    print('%d záznamů, %d průchodů -> build/cpc/physics/' % (len(names), total))


if __name__ == '__main__':
    main()
