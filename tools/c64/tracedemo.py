#!/usr/bin/env python3
"""Ukázková hra originálu C64 průchod po průchodu, **bez záplat kódu** → `build/c64/demo/demo.json`.

    ./tools/c64/tracedemo.py [--vice]

★ Úvodní obrazovka `$5076` čeká 200 × dvě zpoždění `$4260` a dívá se na
klávesnici; když klávesa nepřijde, začne ukázková hra (`$50B3`): černý
rámeček, panel, `($51)` = 1 (zvuky hry mlčí – hraje hudba) a `($8A79)` = 1
(dotyky nepřátel neplatí). Ukázka je vlastní smyčka `$50E4` nad **deseti
úseky skriptu** (tabulka adres `$5057` / `$5061`): úsek začíná místností
a polohou Wallyho, pak bajt na průchod – `0` krok vlevo, `1` krok vpravo,
`$FE` a `$FD` let rakety, cokoli jiného skok; `$FF` je konec úseku
a `$FF $FF` konec ukázky a návrat na úvodní obrazovku. Pád a skok bajt
neberou, po skoku se jeden přeskočí. Průchod volá jen pohyb Wallyho, rutinu
místnosti `$7E93` a zpoždění `$4274` (delší než zpoždění hry `$4260`).

Originál běží v simulátoru 6502 od čekání úvodní obrazovky **sám**, bez
kláves. ★ Časovač CIA 1 stojí: hudbu hraje přerušení nezávisle na ukázce
a drží ji `tools/c64/matchsound.mjs`; je to stav stroje, ne záplata kódu.
Průchod = od příchodu na `$50E4` po další; poslední končí na úvodní
obrazovce `$5076`. Záznam má tvar záznamů `tools/c64/tracerules.py`
(události `d` – obě zpoždění –, `s`, `r`, `c`; zápisy průchodu, registry
VIC), smyčka je `d`.

`--vice` je svědek času (40 s): originál ve VICE od nahrání pásky bez kláves
– kolik cyklů čeká úvodní obrazovka, jak dlouho trvá ukázka a její průchod
(`build/c64/demo/vice.json`). ★ Simulátor nebere procesoru cykly, které mu
na stroji bere VIC, takže jeho časy jsou o 6 % kratší; čísla aplikace
(`ScreenLayout.TITLE_WAIT_MS`, `DEMO_MS`) jsou z VICE.

Vedle záznamu: `build/c64/demo/reads.json` (adresy dat, která ukázka četla
– vstup `tools/c64/dumpgame.py`) a `index.json` (průchody, pokrytí kódu
ukázky, délka čekání úvodní obrazovky a průchodu ukázky v cyklech).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as R                                            # noqa: E402

OUT = os.path.join(S.L.BUILD, 'demo')
TITLE, TITLE_WAIT, DEMO, DEMO_LOOP = 0x5076, 0x509B, 0x50B3, 0x50E4
DELAY, DELAY_DEMO = 0x4260, 0x4274
# kód ukázky: start a smyčka, její zpoždění (tělo smyčky nástroj přeskakuje),
# začátek skoku ze skriptu, návrat z letu rakety
CODE = ((0x50B3, 0x51B6), (0x4274, 0x4276), (0x46DC, 0x46EF), (0x105F, 0x1062))
# pojistka: skript má kolem tisíce bajtů, pády a skoky k tomu
LIMIT = 5000

_DELAYS = {}


def delay_cycles(address):
    """Délka zpoždění v cyklech, změřená jedním provedením."""
    if address not in _DELAYS:
        m = S.Machine()
        c0 = m.cpu.cycles
        m.call(address)
        _DELAYS[address] = m.cpu.cycles - c0
    return _DELAYS[address]


def skip_delay(m):
    """Zpoždění bez provedení: uloží X a Y, vrátí je; přičte změřenou délku."""
    c = m.cpu
    length = delay_cycles(c.pc)
    c.wr(0x0D, c.x)
    c.wr(0x0E, c.y)
    c._nz(c.y)
    lo = c.pull()
    c.pc = ((lo | c.pull() << 8) + 1) & 0xFFFF
    c.cycles += length


def record():
    m = S.at_title()
    c = m.cpu
    # hudba: přerušení stojí (stav stroje – viz hlavička)
    c.timer_at = float('inf')
    c.irq_line = False
    for a, v in P.MACHINE_STATE:
        m.poke(a, v)
    c.reads.clear()
    c.writes.clear()
    pcs = set()
    # čekání úvodní obrazovky: nikdo nic nestiskne
    c0 = c.cycles
    while c.pc != DEMO:
        if c.pc == DELAY:
            skip_delay(m)
        else:
            c.step()
    title_cycles = c.cycles - c0
    before = {'screen': S.b64(m.screen()), 'sprites': S.b64(m.sprites())}
    c.reads.clear()
    c.writes.clear()

    events = []
    heard = []
    hardware = c.io_write
    c0 = c.cycles

    def io_write(a, v):
        if 0xD400 <= a < 0xD800:
            events.append(['s', a & 0x1F, v])
            heard.extend((c.cycles - c0, a & 0x1F, v, c.pc))
        return hardware(a, v)
    c.io_write = io_write

    def run_pass(first):
        """Od PC po další příchod na smyčku, nebo na úvodní obrazovku."""
        while True:
            pc = c.pc
            if pc == DEMO_LOOP and not first:
                return 'loop'
            first = False
            if pc == TITLE:
                return 'title'
            if pc == DELAY or pc == DELAY_DEMO:
                skip_delay(m)
                events.append(['d', P.shown(m)])
                pcs.add(pc)
                continue
            if pc == R.RANDOM_READ:
                events.append(['r', c.a])
            elif pc == R.SCROLL_STEP:
                events.append(['c', P.shown(m)])
            elif pc in (R.FINALE_STEP, R.KEY_WAIT, R.LOOP, R.ARCADE):
                raise RuntimeError('ukazka dosla na $%04X' % pc)
            elif pc < 0x0800 or pc >= 0xAB00:
                raise RuntimeError('ukazka utekla na $%04X' % pc)
            pcs.add(pc)
            c.step()

    # start ukázky `$50B3` po první příchod na smyčku
    if run_pass(True) != 'loop':
        raise RuntimeError('ukazka nezacala')
    result = {'name': 'demo', 'demo': True, 'before': before,
              'start': {'screen': S.b64(m.screen()), 'sprites': S.b64(m.sprites()),
                        'writes': [[a, v] for a, v in m.writes().items()],
                        'events': [list(e) for e in events], 'c': c.cycles - c0}}
    c.write_log = []
    passes = []
    end = 'limit'
    plain = [0, 0]
    while len(passes) < LIMIT and end == 'limit':
        del c.write_log[:]
        del m.vic_log[:]
        del events[:]
        del heard[:]
        c0 = c.cycles
        if run_pass(True) == 'title':
            end = 'demo'
        written = {}
        for a, v in c.write_log:
            if not S.STACK[0] <= a < S.STACK[1]:
                written[a] = v
        vic = {}
        for _, r, v in m.vic_log:
            vic[r] = m.vic[r]
        cycles = c.cycles - c0
        kinds = ''.join(e[0] for e in events).replace('s', '').replace('r', '')
        if kinds == 'd' and end == 'limit':
            plain[0] += cycles
            plain[1] += 1
        passes.append({'keys': '', 'loop': 'd', 'events': [list(e) for e in events], 'c': cycles,
                       'writes': sorted(written.items()), 'vic': sorted(vic.items()),
                       'sound': list(heard)})
    if end != 'demo':
        raise RuntimeError('ukazka neskoncila po %d pruchodech' % LIMIT)
    result['end'] = end
    result['passes'] = passes
    result['won'] = False
    return result, m.data_reads(), pcs, title_cycles, plain


def vice(cycles=420_000_000):
    """Svědek času: originál ve VICE od nahrání pásky, bez kláves. Cyklus
    každého příchodu na čekání úvodní obrazovky `$5099`, start ukázky
    `$50B3`, smyčku `$50E4` a konec skriptu `$5103` → `build/c64/demo/vice.json`."""
    import re, statistics
    from c64emu import C64Emu
    e = C64Emu(S.L.TAPE, project=S.L.ROOT)
    marks = (0x5099, DEMO, DEMO_LOOP, 0x5103)
    for n, a in enumerate(marks, 1):
        e.brk(a)
        e.on_break(n, 'g')
    e.go()
    r = e.run(cycles=cycles, monlog=os.path.join(OUT, 'vice.log'),
              moncmds=os.path.join(OUT, 'vice.txt'))
    at = {a: [int(c) for c in re.findall(r'^\.C:%04x .* (\d+)\s*$' % a, r.log, re.M)] for a in marks}
    if len(at[0x5099]) < 2 or not at[0x5103]:
        raise SystemExit('VICE: ukázka za %d cyklů nedoběhla' % cycles)
    loops = [c for c in at[DEMO_LOOP] if at[DEMO][0] < c < at[0x5103][0]]
    deltas = [b - a for a, b in zip(loops, loops[1:])]
    out = {'titleCycles': at[DEMO][0] - at[0x5099][0],
           'demoCycles': at[0x5103][0] - at[DEMO][0],
           'roundCycles': at[0x5099][1] - at[0x5099][0],
           'passes': len(loops), 'passCyclesMean': statistics.mean(deltas),
           'passCyclesMedian': statistics.median(deltas)}
    json.dump(out, open(os.path.join(OUT, 'vice.json'), 'w'))
    clock = 985248
    print('VICE: cekani uvodni obrazovky %d cyklu = %.2f s, ukazka %.2f s, cele kolo %.2f s'
          % (out['titleCycles'], out['titleCycles'] / clock, out['demoCycles'] / clock, out['roundCycles'] / clock))
    print('VICE: %d pruchodu ukazky, prumer %.0f cyklu = %.2f ms, median %.0f = %.2f ms'
          % (len(loops), out['passCyclesMean'], out['passCyclesMean'] * 1000 / clock,
             out['passCyclesMedian'], out['passCyclesMedian'] * 1000 / clock))


def instructions():
    """Začátky instrukcí kódu ukázkové hry."""
    return sorted(a for a in P.instructions() if any(lo <= a < hi for lo, hi in CODE))


def main():
    os.makedirs(OUT, exist_ok=True)
    if '--vice' in sys.argv[1:]:
        vice()
        return
    result, reads, pcs, title_cycles, plain = record()
    json.dump(result, open(os.path.join(OUT, 'demo.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    instr = instructions()
    missed = [a for a in instr if a not in pcs]
    passes = result['passes']
    total = sum(p['c'] for p in passes)
    kinds = {}
    for p in passes:
        for e in p['events']:
            kinds[e[0]] = kinds.get(e[0], 0) + 1
    json.dump({'records': ['demo'], 'passes': len(passes), 'covered': len(instr) - len(missed),
               'instructions': len(instr), 'missed': missed, 'cycles': total,
               'titleCycles': title_cycles, 'startCycles': result['start']['c'],
               'passCycles': plain[0] / max(1, plain[1]),
               'delayCycles': delay_cycles(DELAY), 'demoDelayCycles': delay_cycles(DELAY_DEMO)},
              open(os.path.join(OUT, 'index.json'), 'w'))
    clock = 985248
    print('%d pruchodu, %.2f s originalu, udalosti: %s'
          % (len(passes), total / clock, ', '.join('%s %d' % (k, kinds[k]) for k in sorted(kinds))))
    print('cekani uvodni obrazovky %d cyklu = %.2f s; bezny pruchod ukazky %.0f cyklu = %.2f ms (%d pruchodu)'
          % (title_cycles, title_cycles / clock, plain[0] / max(1, plain[1]),
             plain[0] / max(1, plain[1]) * 1000 / clock, plain[1]))
    print('pokryti kodu ukazky: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X' % a for a in missed))
    print('-> build/c64/demo/')


if __name__ == '__main__':
    main()
