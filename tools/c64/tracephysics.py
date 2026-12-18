#!/usr/bin/env python3
"""Hlavní smyčka originálu C64 průchod po průchodu → `build/c64/physics/*.json`.

    ./tools/c64/tracephysics.py [--list] [záznam …]

Originál běží v simulátoru 6502 (`tools/c64/simlib.py`) od startu hry
`$4B09` a hlavní smyčkou `$4B3E` se skriptem kláves. Záznam = jeden běh; po
každém průchodu (příchod na `$4B3E`) se zapíše:

- klávesy průchodu (vlevo O, vpravo P, skok mezerník – výchozí klávesy
  `$4236`–`$423B`)
- **události v pořadí**: `d` zpoždění `$4260` s otiskem obrazu (bloky
  sprajtů, barvy, ukazatele sprajtů, bitmapa a registry VIC), `s` zápis do registru SID (registr,
  bajt), `r` řádek rastru přečtený náhodou `$422D`
- **všechno, co program v průchodu zapsal** do paměti (mimo zásobník)
  a které registry VIC změnil
- délka průchodu v cyklech

**C64-M3 je hra bez nepřátel** (`MILNIKY.md`): rutina místnosti `$7E93`
(nepřátelé a zařízení, C64-M5) a jídlo `$87B4` (C64-M4) mají na první
instrukci `RTS` – jediné dvě záplaty kódu. Všechno ostatní se nastavuje
zápisem do dat před vstupem do místnosti (`$4B33`: místnost `$1C`, Wally
`$13` / `$14`, kapsy `$23` / `$24`, příznaky `$8A70`–`$8A88`, sklenice,
hlídač …).

★ Nulová stránka simulátoru je nulová, skutečný stroj v ní po nahrání má
zbytky KERNALu. Hra z nich čte dva bajty dřív, než je zapíše: `$FF`
(`CMP $FF` hlídače východu `$81A9` – má být `CMP #$FF`) a `$15` (počitadlo
náhody `$422D`). Nástroj do nich dává `$20` a `$08`, hodnoty ze stroje na
vstupu programu (VICE, `build/c64/vice-start.bin`).

Zpoždění `$4260` se neprovádí instrukci po instrukci: je to čistá smyčka
(uloží X a Y do `$0D` / `$0E` a vrátí je), nástroj ji přeskočí a přičte
její změřenou délku.

Běh končí po posledním průchodu skriptu, příchodem na konec hry `$4A90`
(životy došly), nebo na akci skriptu z C64-M4 (raketa, zábradlí, vložená
hra, závěr). Vedle záznamů zapíše `build/c64/physics/reads.json` (adresy
dat, která hra četla – vstup `tools/c64/dumpgame.py`) a vypíše pokrytí
instrukcí kódu C64-M3.
"""
import argparse, json, os, random, re, sys, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402

OUT = os.path.join(S.L.BUILD, 'physics')
ENTER_CALL, LOOP, GAME_OVER = 0x4B33, 0x4B3E, 0x4A90
DELAY, RANDOM_READ = 0x4260, 0x4230
ROOM_ROUTINE, FOOD = 0x7E93, 0x87B4
RTS = 0x60
# akce skriptu, které patří do C64-M4: raketa (16, 17), zábradlí (18),
# vložená hra (19), závěr (20) – příchodem na ně záznam končí (rozdělaný
# průchod se nezapíše)
M4_ACTIONS = tuple(a for _, _, a in D.ACTIONS[16:])
# ★ co stroj má v nulové stránce a simulátor ne (VICE): náhoda čte `$15`,
# hlídač `$FF`
MACHINE_STATE = [[0x15, 0x08], [0xFF, 0x20]]
# otisk obrazu = co VIC ukazuje: bloky sprajtů, matice barev, ukazatele
# sprajtů, bitmapa bez posledního řádku (zbytky menu originálu, které
# remake nemá) a registry VIC
SHOWN = ((0xC000, 0xCC00), (0xCC00, 0xCFE8), (0xCFF8, 0xD000), (0xE000, 0xFE00))

# kód C64-M3 (pro výpis pokrytí): rutiny, které převod `app/c64/gameLogic.js`
# má. Bez větví joysticku (ovládání je remaku), bez střelby vložené hry
# `$46A6`–`$46DB`, bez dotyku nepřítele `$44EF` a bez zpoždění `$4260`
# (nástroj ho přeskakuje)
M3_CODE = ((0x0DBF, 0x0FC1), (0x1062, 0x10AD), (0x17CF, 0x186C), (0x422D, 0x4235),
           (0x4086, 0x4108), (0x4289, 0x42E4), (0x4396, 0x44EF),
           (0x4512, 0x4558), (0x45B6, 0x468A), (0x46A2, 0x46A6), (0x46DC, 0x4788),
           (0x4789, 0x4829), (0x4CEB, 0x4CFD), (0x51B7, 0x51D0), (0x8167, 0x8232))
NOT_M3 = ((0x45F4, 0x45FE), (0x461B, 0x4625), (0x4645, 0x464D),      # joystick
          (0x4475, 0x4484))                                          # zpět do vložené hry

# klávesy: (řada `$DC00`, sloupec `$DC01`) z masek `$4236`–`$423B`
KEYS = {'L': (4, 6), 'R': (5, 1), 'J': (7, 4)}


def shown(m):
    """Otisk obrazu, jak ho vidí VIC: CRC-32 banky a registrů."""
    crc = 0
    for lo, hi in SHOWN:
        crc = zlib.crc32(bytes(m.mem[lo:hi]), crc)
    return zlib.crc32(bytes(m.vic[:0x2F]), crc)


_DELAY = None


def delay_cycles():
    """Délka `$4260` v cyklech, změřená jedním provedením."""
    global _DELAY
    if _DELAY is None:
        m = S.Machine()
        c0 = m.cpu.cycles
        m.call(DELAY)
        _DELAY = m.cpu.cycles - c0
    return _DELAY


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
        count = rnd.randint(1, 60) if held in ('R', 'L') else rnd.randint(1, 12)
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


# proměnné hry (`disasm_notes.md`)
POCKET1, POCKET2, LIVES = 0x23, 0x24, 0x34
COUNT70, FLAG71, FLAG72, FLAG73, FLAG77, STATE7A = 0x8A70, 0x8A71, 0x8A72, 0x8A73, 0x8A77, 0x8A7A
GLASS, STEPS_LEFT = 0x8A78, 0x51B6
GUARD_ROOM, GUARD_INDEX = 0x815E, 0x815F


def scenarios():
    """Záznamy: jméno → {room, x, y, pokes, keys}."""
    out = {}

    def add(name, keys, room=1, x=None, y=None, pokes=None):
        out[name] = {'room': room, 'x': x, 'y': y, 'pokes': pokes or [], 'keys': keys}

    # start hry jako originál: stání, chůze, skoky na místě i do stran
    add('start', [(40, ''), (60, 'R'), (10, ''), (30, 'L'), (5, ''), (14, 'J'), (20, ''),
                  (14, 'RJ'), (30, ''), (14, 'LJ'), (30, ''), (200, 'L'), (40, 'LJ'),
                  (250, 'R'), (60, 'RJ'), (40, '')])
    # dlouhé stání: mrkání z náhody
    add('stand', [(900, '')])
    # náhodné procházky od startu
    for seed in range(4):
        add('walk%d' % seed, walk(seed, 3000))
    # každá místnost: Wally na každém místě, kam do ní vede východ
    ways = entries()
    for room in range(D.ROOMS):
        for n, (x, y) in enumerate(ways.get(room, [(0x62, 0x98)])):
            add('room%02d%s' % (room, 'abcdefgh'[n]), walk(100 + room * 8 + n, 1200),
                room=room, x=x, y=y)
    # energie: sklenice skoro plná a odpočet kroků `$51B6` na 3 → třetí krok
    # (★ první je už první průchod stojícího Wallyho, další každý čtvrtý
    # průchod chůze) bere život; pád na dno, ležící Wally, duch, další život
    low = [[STEPS_LEFT, 3], [GLASS, 0x1F]]
    add('life', [(10, ''), (20, 'R'), (400, ''), (300, 'R'), (200, 'LJ')], pokes=low)
    add('lifejump', [(10, ''), (6, 'R'), (14, 'RJ'), (20, 'R'), (400, ''), (300, 'L')], pokes=low)
    # hned v prvním průchodu
    add('lifefirst', [(400, ''), (100, 'R')], pokes=[[STEPS_LEFT, 1], [GLASS, 0x1F]])
    for room in (0, 9, 24, 28):
        x, y = ways[room][0]
        add('life%02d' % room, [(10, ''), (12, 'R'), (12, 'L'), (400, ''), (200, 'R')], room=room, x=x, y=y,
            pokes=low)
    # poslední život: konec hry
    add('lastlife', [(10, ''), (12, 'L'), (600, '')], pokes=low + [[LIVES, 1]])
    # dva životy: druhý obrázek života
    add('twolives', [(10, ''), (12, 'L'), (400, ''), (100, 'R')], pokes=low + [[LIVES, 2]])
    # sklenice po jednotkách: odpočet na 1 a různá hladina
    for level in (0, 0x0F, 0x1E):
        add('glass%02x' % level, walk(40 + level, 1500), pokes=[[STEPS_LEFT, 1], [GLASS, level]])
    # hlídač východu (podmínka 8): bez ručníku v místnosti `($815E)` – do
    # dveří se skáče (východ je o 16 bodů výš než Wally)
    door = [(80, 'R'), (14, 'RJ'), (420, ''), (150, 'L'), (200, 'R'), (14, 'RJ'), (100, '')]
    for room in (1, 3, 10, 17):
        x, y = ways[room][0]
        add('guard%02d' % room, [(120, 'R')] + door, room=room, x=x, y=y, pokes=[[GUARD_ROOM, room]])
    # hlídač s málem energie (sklenice od `$1A`): rovnou ztráta života
    add('guardlow', door, pokes=[[GUARD_ROOM, 1], [GLASS, 0x1C]])
    add('guardedge', door, pokes=[[GUARD_ROOM, 1], [GLASS, 0x19]])
    add('guardedge2', door, pokes=[[GUARD_ROOM, 1], [GLASS, 0x1A]])
    # seznam místností hlídače na konci: ukazatel `($815F)` na poslední
    # položky. ★ Konec seznamu program nepozná (`CMP $FF` místo `CMP #$FF`):
    # po sedmi místnostech je místnost hlídače `$FF` a víc už nepřijde – dál
    # (ukazatel 7 a výš, bajty vlastního kódu jako místnosti) se hra nedostane
    for index in (5, 6):
        add('guardring%d' % index, door, pokes=[[GUARD_ROOM, 1], [GUARD_INDEX, index]])
    # hlídač dvakrát po sobě (ukazatel na položku s místností 1)
    add('guardtwice', door + [(150, 'L')] + door, pokes=[[GUARD_ROOM, 1], [GUARD_INDEX, 4], [GLASS, 0x15]])
    # ztráta života u pravého okraje (ležící Wally je dva sprajty vedle sebe)
    # a skok vlevo z lichého x u levého okraje
    add('edgeright', [(80, 'R'), (400, '')], pokes=[[STEPS_LEFT, 20], [GLASS, 0x1F]])
    # ležící Wally přes hranici devátého bitu polohy sprajtu (x `$B2`–`$BE`)
    add('edgemid', [(80, 'R'), (400, '')], pokes=[[STEPS_LEFT, 11], [GLASS, 0x1F]])
    add('edgeleft', [(84, 'L'), (14, 'LJ'), (30, ''), (20, 'R'), (40, 'L'), (14, 'LJ'), (20, '')],
        room=17, x=0xB1, y=0x98)
    add('edgeleft2', [(60, 'L'), (400, '')], pokes=[[STEPS_LEFT, 12], [GLASS, 0x1F]])
    # s ručníkem projde
    add('towel', door, pokes=[[GUARD_ROOM, 1], [POCKET1, 0x15]])
    add('towel2', door, pokes=[[GUARD_ROOM, 1], [POCKET2, 0x15]])
    # předměty: každý v jedné kapse, procházka po místnostech, kde otevírá pravidlo
    M = S.L.memory_image()
    n = 0
    for room in range(D.ROOMS):
        need = sorted({p[0] for conds, acts in D.script(M, room)[0]
                       for name, p in conds if name == 'carrying'})
        flags = sorted({name for conds, acts in D.script(M, room)[0] for name, p in conds
                        if name in ('flag77', 'count70', 'nocount70', 'noflag71', 'state7A')})
        for k, obj in enumerate(need):
            for variant in range(2):
                pokes = [[POCKET1 + variant, obj]]
                if variant:
                    pokes += [[FLAG77, 1], [COUNT70, 2], [FLAG71, 1]]
                x, y = ways.get(room, [(0x62, 0x98)])[0]
                add('carry%02d_%02x%s' % (room, obj, 'ab'[variant]), walk(500 + n, 1500),
                    room=room, x=x, y=y, pokes=pokes)
                n += 1
        if flags and not need:
            for variant in range(2):
                x, y = ways.get(room, [(0x62, 0x98)])[0]
                add('flags%02d%s' % (room, 'ab'[variant]), walk(900 + n, 1500), room=room, x=x, y=y,
                    pokes=[[FLAG77, variant], [COUNT70, 2 * variant], [FLAG71, variant]])
                n += 1
    # dva předměty naráz: laserová pistole a zdroj (místnosti 11, 27), kanystr
    # a pistole v místnosti 25 (shodí `($8A72)`, další pravidlo je raketa – M4)
    for room in (11, 27):
        x, y = ways[room][0]
        for variant in range(2):
            add('laser%02d%s' % (room, 'ab'[variant]), walk(700 + room + variant, 400), room=room, x=x, y=y,
                pokes=[[POCKET1 + variant, 0x0D], [POCKET2 - variant, 0x1D], [FLAG72, variant]])
    add('laser25', [(20, ''), (120, 'L'), (30, 'LJ'), (60, '')], room=25, x=0x30, y=0x88,
        pokes=[[POCKET1, 0x08], [POCKET2, 0x0D], [FLAG72, 1]])
    # nádoby FULL / EMPTY v kapsách při každé výměně: příznaky `$8A72`, `$8A73`, `$8A77`
    for variant in range(4):
        add('full%d' % variant, walk(1300 + variant, 1200),
            pokes=[[POCKET1, 0x08 if variant & 1 else 0x0D], [POCKET2, 0x0D if variant & 1 else 0x13],
                   [FLAG72, variant >> 1], [FLAG73, variant & 1], [FLAG77, variant >> 1]])
    # kbelík v místnosti 6 shazuje `($8A73)`: příznak musí být před tím
    # nahozený (a `($8A72)` taky – záměna adres by jinak nebyla vidět)
    add('bucket0', [(10, ''), (80, 'L'), (40, '')], room=6, x=0x40, y=0x98,
        pokes=[[POCKET1, 0x10], [FLAG72, 1], [FLAG73, 1]])
    add('bucket1', [(10, ''), (80, 'R'), (40, '')], room=6, x=0xC8, y=0x98,
        pokes=[[POCKET2, 0x10], [FLAG72, 1], [FLAG73, 1]])
    # místnost 18: bod `$78,$60` je nad podlahou – Wally jím propadne
    for flag in range(2):
        add('high18%s' % 'ab'[flag], [(40, ''), (100, 'R'), (100, 'L')], room=18, x=0x78, y=0x58,
            pokes=[[FLAG71, flag]])
    # výtah (místnost 8): čtyři stanoviště a východ podle `($8A7A)`
    for state, x in enumerate((0x4D, 0x72, 0x95, 0xB5)):
        n = (0xE8 - x) // 2
        add('lift%d' % state, [(n, 'L'), (14, 'J'), (10, ''), (n + 6, 'R'), (14, 'RJ'), (60, ''),
                               (200, 'L'), (30, 'LJ')],
            room=8, x=0xE8, y=0x98, pokes=[[COUNT70, 4]])
    return out


def instructions():
    """Adresy začátků instrukcí podle disassembly."""
    out = set()
    for line in open(S.ASM):
        m = re.match(r'^([0-9A-F]{4}): ((?:[0-9A-F]{2} ){1,3}) ', line)
        if m and '.byte' not in line:
            out.add(int(m.group(1), 16))
    return out


def record(name, sc):
    m = S.at_start()
    c = m.cpu
    # C64-M3: bez nepřátel a bez jídla – jediné záplaty kódu
    m.poke(ROOM_ROUTINE, RTS)
    m.poke(FOOD, RTS)
    for a, v in MACHINE_STATE:
        m.poke(a, v)
    m.run(stop={ENTER_CALL})
    m.poke(0x1C, sc['room'])
    if sc['x'] is not None:
        m.poke(0x13, sc['x'])
        m.poke(0x14, sc['y'])
    for a, v in sc['pokes']:
        m.poke(a, v)
    m.run(stop={LOOP})
    keys = expand(sc['keys'])
    result = {'name': name, 'room': sc['room'], 'x': sc['x'], 'y': sc['y'], 'pokes': sc['pokes'],
              'start': {'screen': S.b64(m.screen()), 'sprites': S.b64(m.sprites()),
                        'writes': [[a, v] for a, v in m.writes().items()]}}
    events = []
    # zápisy do SID v pořadí mezi ostatní události
    hardware = c.io_write

    def io_write(a, v):
        if 0xD400 <= a < 0xD800:
            events.append(['s', a & 0x1F, v])
        return hardware(a, v)
    c.io_write = io_write
    c.write_log = []
    pcs = set()
    passes = []
    end = 'script'
    step = c.step
    plain_n = plain_c = 0
    for index, held in enumerate(keys):
        m.keys = {KEYS[k] for k in held}
        del c.write_log[:]
        del m.vic_log[:]
        del events[:]
        c0 = c.cycles
        first = True
        while True:
            pc = c.pc
            if pc == LOOP and not first:
                break
            first = False
            if pc == DELAY:
                # čistá smyčka: uloží X a Y, vrátí je; návrat bez provedení
                c.wr(0x0D, c.x)
                c.wr(0x0E, c.y)
                c._nz(c.y)
                lo = c.pull()
                c.pc = ((lo | c.pull() << 8) + 1) & 0xFFFF
                c.cycles += delay_cycles()
                events.append(['d', shown(m)])
                pcs.add(pc)
                continue
            if pc == RANDOM_READ:
                events.append(['r', c.a])
            elif pc == GAME_OVER:
                end = 'gameOver'
                break
            elif pc in M4_ACTIONS:
                end = 'm4'
                result['m4'] = {'keys': held, 'action': 16 + M4_ACTIONS.index(pc)}
                break
            elif pc < 0x0800 or pc >= 0xAB00:
                raise RuntimeError('%s: pruchod %d utekl na $%04X' % (name, index, pc))
            pcs.add(pc)
            step()
        if end == 'm4':
            break
        written = {}
        for a, v in c.write_log:
            if not S.STACK[0] <= a < S.STACK[1]:
                written[a] = v
        vic = {}
        for _, r, v in m.vic_log:
            vic[r] = m.vic[r]
        cycles = c.cycles - c0
        passes.append({'keys': held, 'events': [list(e) for e in events], 'c': cycles,
                       'writes': sorted(written.items()), 'vic': sorted(vic.items())})
        if len(events) == 1 and events[0][0] == 'd':
            plain_n += 1
            plain_c += cycles
        if end != 'script':
            break
    result['end'] = end
    result['passes'] = passes
    reads = m.data_reads()
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    print('%-14s %5d pruchodu, konec %-8s mistnost %2d, prumer bezneho pruchodu %d cyklu'
          % (name, len(passes), end, m.mem[0x1C], plain_c / max(plain_n, 1)), flush=True)
    return len(passes), reads, pcs, plain_n, plain_c


def record_named(name):
    return record(name, scenarios()[name])


def coverage(pcs):
    inside = lambda a, ranges: any(lo <= a < hi for lo, hi in ranges)
    instr = sorted(a for a in instructions() if inside(a, M3_CODE) and not inside(a, NOT_M3))
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu C64-M3: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X' % a for a in missed))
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
            print('%-14s mistnost %2d, %5d pruchodu' % (name, sc['room'], len(expand(sc['keys']))))
        print('%d zaznamu' % len(all_sc))
        return
    os.makedirs(OUT, exist_ok=True)
    names = args.names or list(all_sc)
    reads, pcs, total, plain, plain_c = set(), set(), 0, 0, 0
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for count, r, p, n, t in pool.imap(record_named, names):
            total += count
            reads |= r
            pcs |= p
            plain += n
            plain_c += t
    print('bezny pruchod (jen zaverecne zpozdeni): %d pruchodu, prumer %d cyklu = %.2f ms (PAL 985 248 Hz)'
          % (plain, plain_c / max(plain, 1), plain_c / max(plain, 1) / 985.248))
    done, of, missed = coverage(pcs)
    if not args.names:
        json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump({'records': names, 'passes': total, 'covered': done, 'instructions': of,
                   'missed': missed, 'delayCycles': delay_cycles(), 'state': MACHINE_STATE},
                  open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/c64/physics/' % (len(names), total))


if __name__ == '__main__':
    main()
