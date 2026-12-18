#!/usr/bin/env python3
"""Hlavní smyčka originálu průchod po průchodu → `build/physics/*.json`.

    ./tools/tracephysics.py [--list] [záznam …]

Originál běží v simulátoru od startu hry `$B301` a hlavní smyčkou `$B33F`
se skriptem kláves (`tools/simlib.py`). Záznam = jeden běh; po každém
průchodu (příchod na `$B33F`) se zapíše:

- klávesy průchodu (vlevo O, vpravo P, skok M – výchozí klávesy `$AE25`)
- **události v pořadí**: `d` zpoždění `$AC3C` s otiskem videopaměti, `w`
  krok stírání `$E261` s otiskem, `s` zvuk `$AFB5` (BC, DE, HL), `r` bajt
  náhody (`LD A,R` na `$ADA3`)
- **všechno, co program v průchodu zapsal** do videopaměti a do programu
- délka průchodu v T-stavech

**M3 je hra bez nepřátel** (`MILNIKY.md`): rutina místnosti `$E735`
(nepřátelé a zařízení, M5) a jídlo `$EE7A` (M4) mají na první instrukci
`RET` – jediné dvě záplaty kódu. Všechno ostatní se nastavuje zápisem do
dat před stavbou místnosti (`pokes`: místnost, kapsy, příznaky, počítadlo
energie `$FC60` …) a polohou Wallyho před jeho prvním nakreslením.

Zpoždění `$AC3C` se neprovádí instrukci po instrukci: je to čistá smyčka
(registry vrací), nástroj ji přeskočí a přičte její změřenou délku.

Běh končí po posledním průchodu skriptu, nebo příchodem na konec hry
`$B293` (životy došly). Vedle záznamů zapíše `build/physics/reads.json`
(adresy dat, která hra četla – vstup `tools/dumpgame.py`) a vypíše pokrytí
instrukcí kódu M3.
"""
import argparse, json, os, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
from skoolkit.simutils import A, B, C, D as RD, E, H, L as RL, PC, SP, T   # noqa: E402

OUT = os.path.join(S.L.BUILD, 'physics')
START, BUILD_CALL, WALLY_CALL, LOOP, GAME_OVER = 0xB301, 0xB321, 0xB33C, 0xB33F, 0xB293
DELAY, WIPE_STEP, SOUND, RANDOM = 0xAC3C, 0xE261, 0xAFB5, 0xADA5
# první část zvuku se vrací skokem na vlastní vstup `$AFB5`
SOUND_LOOP = 0xAFBD
ROOM_ROUTINE, FOOD = 0xE735, 0xEE7A
TITLE = 0xB2C5
# akce skriptu, které patří do M4: raketa (16, 17), zábradlí (18), vložená
# hra (19), závěr (20) – příchodem na ně záznam končí (rozdělaný průchod se
# nezapíše)
M4_ACTIONS = (0x8B95, 0x8BB1, 0xED7F, 0xF4E1, 0xB5FB)
# co se porovnává: videopaměť a program; zásobník (nástroje `$6000`, po
# `LD SP,$0000` vrchol paměti) ne
RANGES = ((0x4000, 0x5B00), (0x8200, 0xFF00))

# kód M3 (pro výpis pokrytí): rutiny, které převod `app/zx/gameLogic.js` má
# (bez větví joysticku Kempston – ovládání je remaku)
M3_CODE = ((0x824D, 0x826C), (0x83E7, 0x843C), (0x850E, 0x8535), (0x898F, 0x89D0),
           (0x89D2, 0x8B95), (0x8C08, 0x8C4D), (0xAB7C, 0xABD1), (0xABDA, 0xABF4), (0xABFC, 0xAC1C), (0xAC23, 0xAC3C),
           (0xAC4A, 0xAD57),
           (0xAD81, 0xAE25), (0xAE3B, 0xAEB6), (0xAEB7, 0xAEF7), (0xAEF8, 0xAF7B),
           (0xBDA0, 0xBEC3), (0xBEF3, 0xBF52), (0xBF5D, 0xC032), (0xC07E, 0xC09C),
           (0xE799, 0xE7E9), (0xE9F5, 0xEA4B), (0xFC62, 0xFC89))

KEYS = {'L': (0xDF, 1), 'R': (0xDF, 0), 'J': (0x7F, 2)}


def fnv(data):
    """Otisk FNV-1a, 32 bitů (totéž počítá `tools/matchphysics.mjs`)."""
    h = 0x811C9DC5
    for b in data:
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h


class PassMemory(S.Watched):
    """`Watched`, která si navíc pamatuje zápisy jednoho průchodu – `written`
    zůstává od startu, aby „čteno dřív než zapsáno“ platilo pro celý běh."""

    def __setitem__(self, i, v):
        if isinstance(i, int):
            self.written.add(i)
            self.passed.add(i)
        bytearray.__setitem__(self, i, v)


class Ports:
    """Klávesnice podle kláves průchodu; zápisy na port se zahodí."""

    def __init__(self):
        self.keys = ''

    def read_port(self, registers, port, *rest):
        if port & 0xFF != 0xFE:
            return 0xFF
        value = 0xFF
        for key in self.keys:
            row, bit = KEYS[key]
            if not (port >> 8) & (~row & 0xFF):
                value &= ~(1 << bit) & 0xFF
        return value

    def write_port(self, registers, port, value, *rest):
        pass


_DELAY_T = None


def delay_t():
    """Délka `$AC3C` v T-stavech, změřená jedním provedením."""
    global _DELAY_T
    if _DELAY_T is None:
        sim, mem = S.machine()
        t0 = sim.registers[T]
        S.call(sim, mem, DELAY)
        _DELAY_T = sim.registers[T] - t0
    return _DELAY_T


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
        for n, (x, y) in enumerate(ways.get(room, [(0x58, 0x98)])):
            add('room%02d%s' % (room, 'abcdefgh'[n]), walk(100 + room * 8 + n, 1200),
                room=room, x=x, y=y)
    # energie: sklenice skoro prázdná a počítadlo `$FC60` na 1 → první krok
    # bere život; pád na dno, ležící Wally, duch, další život
    add('life', [(10, ''), (5, 'R'), (400, ''), (300, 'R'), (200, 'LJ')],
        pokes=[[0xFC60, 1], [0xFC61, 0], [0xF16A, 0x1F]])
    add('lifejump', [(10, ''), (3, 'RJ'), (400, ''), (300, 'L')],
        pokes=[[0xFC60, 1], [0xFC61, 0], [0xF16A, 0x1F]])
    for room in (0, 9, 24, 28):
        x, y = ways[room][0]
        add('life%02d' % room, [(10, ''), (5, 'R'), (5, 'L'), (400, ''), (200, 'R')], room=room, x=x, y=y,
            pokes=[[0xFC60, 1], [0xFC61, 0], [0xF16A, 0x1F]])
    # poslední život: konec hry
    add('lastlife', [(10, ''), (5, 'L'), (600, '')],
        pokes=[[0xFC60, 1], [0xFC61, 0], [0xF16A, 0x1F], [0xAB55, 1]])
    # sklenice po jednotkách: počítadlo na 1 a různá hladina
    for level in (0, 0x0F, 0x1E):
        add('glass%02x' % level, walk(40 + level, 1500), pokes=[[0xFC60, 1], [0xFC61, 0], [0xF16A, level]])
    # hlídač východu (podmínka 8): bez ručníku v místnosti `($BF52)` – do
    # dveří se skáče (východ je o 16 bodů výš než Wally)
    door = [(80, 'R'), (14, 'RJ'), (420, ''), (150, 'L'), (200, 'R'), (14, 'RJ'), (100, '')]
    for room in (1, 3, 10, 17):
        x, y = ways[room][0]
        add('guard%02d' % room, [(120, 'R')] + door, room=room, x=x, y=y, pokes=[[0xBF52, room]])
    # hlídač s málem energie: rovnou ztráta života
    add('guardlow', door, pokes=[[0xBF52, 1], [0xF16A, 0x1C]])
    # kruh místností hlídače na konci: ukazatel `($BF53)` na poslední položku
    add('guardring', door, pokes=[[0xBF52, 1], [0xBF53, 0x5B], [0xBF54, 0xBF]])
    # hlídač dvakrát po sobě (ukazatel kruhu na položku s místností 1): první
    # zásah bere 5 dílků, druhý s 26 dílky život – sklenice se plní z půlky
    add('guardtwice', door + [(150, 'L')] + door, pokes=[[0xBF52, 1], [0xBF53, 0x59], [0xBF54, 0xBF], [0xF16A, 0x15]])
    # ztráta života u pravého okraje (ležící Wally se do obrazu nevejde) a
    # skok vlevo z lichého x u levého okraje
    add('edgeright', [(80, 'R'), (400, '')], pokes=[[0xFC60, 73], [0xFC61, 0], [0xF16A, 0x1F]])
    add('edgeleft', [(84, 'L'), (14, 'LJ'), (30, ''), (20, 'R'), (40, 'L'), (14, 'LJ'), (20, '')],
        room=17, x=0xB1, y=0x98)
    # s ručníkem projde
    add('towel', door, pokes=[[0xBF52, 1], [0x89D0, 0x15]])
    add('towel2', door, pokes=[[0xBF52, 1], [0x89D1, 0x15]])
    # předměty: každý v jedné kapse, procházka po místnostech, kde otevírá pravidlo
    M = S.L.memory_image()
    n = 0
    for room in range(D.ROOMS):
        need = sorted({p[0] for conds, acts in D.script(M, room)[0]
                       for name, p in conds if name == 'carrying'})
        flags = sorted({name for conds, acts in D.script(M, room)[0] for name, p in conds
                        if name in ('flag169', 'count162', 'nocount162', 'noflag163', 'state16C')})
        for k, obj in enumerate(need):
            for variant in range(2):
                pokes = [[0x89D0 + variant, obj]]
                if variant:
                    pokes += [[0xF169, 1], [0xF162, 2], [0xF163, 1]]
                x, y = ways.get(room, [(0x58, 0x98)])[0]
                add('carry%02d_%02x%s' % (room, obj, 'ab'[variant]), walk(500 + n, 1500),
                    room=room, x=x, y=y, pokes=pokes)
                n += 1
        if flags and not need:
            for variant in range(2):
                x, y = ways.get(room, [(0x58, 0x98)])[0]
                add('flags%02d%s' % (room, 'ab'[variant]), walk(900 + n, 1500), room=room, x=x, y=y,
                    pokes=[[0xF169, variant], [0xF162, 2 * variant], [0xF163, variant]])
                n += 1
    # dva předměty naráz: laserová pistole a zdroj (místnosti 11, 27), kanystr
    # a pistole v místnosti 25 (shodí `($F164)`, další pravidlo je raketa – M4)
    for room in (11, 27):
        x, y = ways[room][0]
        for variant in range(2):
            add('laser%02d%s' % (room, 'ab'[variant]), walk(700 + room + variant, 400), room=room, x=x, y=y,
                pokes=[[0x89D0 + variant, 0x0D], [0x89D1 - variant, 0x1D], [0xF164, variant]])
    add('laser25', [(20, ''), (120, 'L'), (30, 'LJ'), (60, '')], room=25, x=0x30, y=0x88,
        pokes=[[0x89D0, 0x08], [0x89D1, 0x0D], [0xF164, 1]])
    # místnost 18: bod `$78,$60` je nad podlahou – Wally jím propadne
    for flag in range(2):
        add('high18%s' % 'ab'[flag], [(40, ''), (100, 'R'), (100, 'L')], room=18, x=0x78, y=0x58,
            pokes=[[0xF163, flag]])
    # výtah (místnost 8): čtyři stanoviště a východ podle `($F16C)`
    for state, x in enumerate((0x3D, 0x6D, 0x9D, 0xCD)):
        n = (0xE8 - x) // 2
        add('lift%d' % state, [(n, 'L'), (14, 'J'), (10, ''), (n + 6, 'R'), (14, 'RJ'), (60, ''),
                               (200, 'L'), (30, 'LJ')],
            room=8, x=0xE8, y=0x98, pokes=[[0xF162, 4]])
    return out


def record(name, sc):
    reads, pcs = set(), set()
    sim, mem = S.machine()
    mem.__class__ = PassMemory
    mem.passed = set()
    ports = Ports()
    sim.set_tracer(ports)
    r = sim.registers
    # M3: bez nepřátel a bez jídla – jediné záplaty kódu
    mem.poke(ROOM_ROUTINE, 0xC9)
    mem.poke(FOOD, 0xC9)

    def before_build(sim, mem):
        mem.poke(0xE538, sc['room'])
        for a, v in sc['pokes']:
            mem.poke(a, v)

    def before_wally(sim, mem):
        if sc['x'] is not None:
            mem.poke(0xAB7A, sc['x'])
            mem.poke(0xAB7B, sc['y'])

    S.call(sim, mem, START, stops={BUILD_CALL: before_build, WALLY_CALL: before_wally}, until=LOOP)
    keys = expand(sc['keys'])
    passes = []
    result = {'name': name, 'room': sc['room'], 'x': sc['x'], 'y': sc['y'], 'pokes': sc['pokes'],
              'start': {'screen': S.b64(mem.screen()),
                        'writes': [[a, v] for a, v in S.writes(mem).items()]}}
    in_range = lambda a: any(lo <= a < hi for lo, hi in RANGES)
    step = sim.run
    end = 'script'
    for index, held in enumerate(keys):
        ports.keys = held
        mem.passed.clear()
        events = []
        t0, extra = r[T], 0
        first, prev = True, None
        while True:
            pc = r[PC]
            if pc == LOOP and not first:
                break
            first = False
            if pc == DELAY:
                # čistá smyčka: návrat bez provedení
                sp = r[SP]
                r[PC] = mem.peek(sp) | mem.peek(sp + 1) << 8
                r[SP] = (sp + 2) & 0xFFFF
                extra += delay_t()
                events.append(['d', fnv(mem.screen())])
                pcs.add(pc)
                continue
            if pc == WIPE_STEP:
                events.append(['w', fnv(mem.screen())])
            elif pc == SOUND and prev != SOUND_LOOP:
                events.append(['s', r[B] << 8 | r[C], r[RD] << 8 | r[E], r[H] << 8 | r[RL]])
            elif pc == RANDOM:
                events.append(['r', r[A]])
            elif pc == GAME_OVER:
                end = 'gameOver'
                break
            elif pc in M4_ACTIONS:
                end = 'm4'
                result['m4'] = {'keys': held, 'action': 16 + M4_ACTIONS.index(pc)}
                break
            elif pc == TITLE or pc < 0x4000:
                # výjimka, ne SystemExit: tu by proces zásobníku spolkl a běh by visel
                raise RuntimeError('%s: pruchod %d utekl na $%04X' % (name, index, pc))
            pcs.add(pc)
            prev = pc
            step()
        if end == 'm4':
            break
        passes.append({'keys': held, 'events': events, 't': r[T] - t0 + extra,
                       'writes': [[a, mem.peek(a)] for a in sorted(mem.passed) if in_range(a)]})
        if end != 'script':
            break
    result['end'] = end
    result['passes'] = passes
    reads |= mem.data_reads()
    json.dump(result, open(os.path.join(OUT, name + '.json'), 'w'))
    plain = [p['t'] for p in passes if len(p['events']) == 1]
    print('%-14s %5d pruchodu, konec %-8s mistnost %2d, prumer bezneho pruchodu %d T'
          % (name, len(passes), end, mem.peek(0xE538), sum(plain) / max(len(plain), 1)), flush=True)
    return len(passes), reads, pcs, len(plain), sum(plain)


def record_named(name):
    return record(name, scenarios()[name])


def coverage(pcs):
    code = S.code_bytes()
    rows = sorted(a for a in code if any(lo <= a < hi for lo, hi in M3_CODE))
    # začátky instrukcí = adresy z disassembly
    import re
    starts = set()
    for line in open(os.path.join(S.L.ROOT, 'sources', 'asm', 'pyjamarama.skool')):
        m = re.match(r'^[ *a-z]\$([0-9A-F]{4}) ', line)
        if m:
            starts.add(int(m.group(1), 16))
    instr = [a for a in rows if a in starts]
    missed = [a for a in instr if a not in pcs]
    print('pokryti kodu M3: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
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
        return
    os.makedirs(OUT, exist_ok=True)
    names = args.names or list(all_sc)
    reads, pcs, total, plain, plain_t = set(), set(), 0, 0, 0
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for count, r, p, n, t in pool.imap(record_named, names):
            total += count
            reads |= r
            pcs |= p
            plain += n
            plain_t += t
    print('bezny pruchod (jen zaverecne zpozdeni): %d pruchodu, prumer %d T = %.2f ms'
          % (plain, plain_t / max(plain, 1), plain_t / max(plain, 1) / 3500))
    done, of, missed = coverage(pcs)
    if not args.names:
        json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
        json.dump({'records': names, 'passes': total, 'covered': done, 'instructions': of,
                   'missed': missed, 'delayT': delay_t()},
                  open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/physics/' % (len(names), total))


if __name__ == '__main__':
    main()
