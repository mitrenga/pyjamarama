#!/usr/bin/env python3
"""Ukázková hra originálu průchod po průchodu, **bez záplat kódu** → `build/demo/demo.json`.

    ./tools/tracedemo.py

★ Ukázková hra je vlastní smyčka `$F834` nad skriptem `$F905`: titulka
`$B2C5` do ní skočí (`$F80E`), když úvodní melodie dohraje bez klávesy.
Skript jsou bajty po průchodech – `0` krok vlevo, `1` krok vpravo, `$FE`
a `$FD` let rakety, cokoli jiného skok; `$FF místnost x y` postaví
místnost a Wallyho; `$FF $FF` je konec a návrat na titulku. Průchod bez
kláves volá jen pohyb Wallyho, rutinu místnosti `$E735` a zpoždění `$AC3C`
– kroky, energie, životy, jídlo ani skripty místností v ní nejsou
(`($8210)` = 1, `($F16B)` = 1).

Originál běží v simulátoru od `$F80E` nad pamětí po nahrání **sám**, bez
kláves. Průchod = od příchodu na `$F834` po další; poslední končí na
titulce. Záznam má tvar záznamů `tools/tracerules.py` (události `d`, `w`,
`s`, `r`, `c`, zápisy průchodu), smyčka je `d`.

Vedle záznamu: `build/demo/reads.json` (adresy dat, která ukázka četla –
vstup `tools/dumpgame.py`) a `index.json` (průchody, pokrytí kódu ukázky).
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as R                                            # noqa: E402
from skoolkit.simutils import A, B, C, D as RD, E, H, L as RL, PC, SP, T   # noqa: E402

OUT = os.path.join(S.L.BUILD, 'demo')
DEMO, DEMO_LOOP, DEMO_END = 0xF80E, 0xF834, 0xF905
# pojistka: skript má 817 kroků, pády a skoky k tomu
LIMIT = 5000


def record():
    sim, mem = S.machine()
    mem.__class__ = P.PassMemory
    mem.passed = set()
    ports = P.Ports()
    sim.set_tracer(ports)
    r = sim.registers
    S.call(sim, mem, DEMO, until=DEMO_LOOP)
    result = {'name': 'demo', 'demo': True,
              'start': {'screen': S.b64(mem.screen()),
                        'writes': [[a, v] for a, v in S.writes(mem).items()]}}
    in_range = lambda a: any(lo <= a < hi for lo, hi in R.RANGES)
    pcs = mem.pcs
    passes = []
    end = 'limit'
    while len(passes) < LIMIT and end == 'limit':
        mem.passed.clear()
        events = []
        t0, extra = r[T], 0
        first, prev = True, None
        while True:
            pc = r[PC]
            if pc == DEMO_LOOP and not first:
                break
            first = False
            if pc == R.DELAY:
                sp = r[SP]
                r[PC] = mem.peek(sp) | mem.peek(sp + 1) << 8
                r[SP] = (sp + 2) & 0xFFFF
                extra += P.delay_t()
                events.append(['d', P.fnv(mem.screen())])
                pcs.add(pc)
                continue
            if pc == R.WIPE_STEP:
                events.append(['w', P.fnv(mem.screen())])
            elif pc == R.SOUND:
                if prev != R.SOUND_LOOP:
                    events.append(['s', r[B] << 8 | r[C], r[RD] << 8 | r[E], r[H] << 8 | r[RL]])
            elif pc == R.NOISE:
                raise RuntimeError('ukazka: sum $AFE2 v pruchodu %d' % len(passes))
            elif pc in R.RANDOM:
                events.append(['r', r[A]])
            elif pc == R.SCROLL_STEP:
                events.append(['c', P.fnv(mem.screen())])
            elif pc == R.TITLE:
                end = 'demo'
                break
            elif pc < 0x4000:
                raise RuntimeError('ukazka: pruchod %d utekl na $%04X' % (len(passes), pc))
            pcs.add(pc)
            prev = pc
            sim.run()
        passes.append({'keys': '', 'loop': 'd', 'events': events, 't': r[T] - t0 + extra,
                       'writes': [[a, mem.peek(a)] for a in sorted(mem.passed) if in_range(a)]})
    if end != 'demo':
        raise RuntimeError('ukazka neskoncila po %d pruchodech' % LIMIT)
    result['end'] = end
    result['passes'] = passes
    result['won'] = False
    return result, mem.data_reads(), set(pcs)


def instructions():
    """Začátky instrukcí kódu ukázkové hry `$F80E`–`$F904`."""
    out = []
    for line in open(os.path.join(S.L.ROOT, 'sources', 'asm', 'pyjamarama.skool')):
        m = re.match(r'^[ *a-z]\$([0-9A-F]{4}) ', line)
        if m and DEMO <= int(m.group(1), 16) < DEMO_END:
            out.append(int(m.group(1), 16))
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    result, reads, pcs = record()
    json.dump(result, open(os.path.join(OUT, 'demo.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    instr = instructions()
    missed = [a for a in instr if a not in pcs]
    passes = result['passes']
    total = sum(p['t'] for p in passes)
    kinds = {}
    for p in passes:
        for e in p['events']:
            kinds[e[0]] = kinds.get(e[0], 0) + 1
    json.dump({'records': ['demo'], 'passes': len(passes), 'covered': len(instr) - len(missed),
               'instructions': len(instr), 'missed': missed, 't': total},
              open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d pruchodu, %.2f s originalu, udalosti: %s'
          % (len(passes), total / 3500000, ', '.join('%s %d' % (k, kinds[k]) for k in sorted(kinds))))
    print('pokryti kodu ukazky: %d z %d instrukci' % (len(instr) - len(missed), len(instr)))
    if missed:
        print('  neprovedene: ' + ' '.join('$%04X' % a for a in missed))
    print('-> build/demo/')


if __name__ == '__main__':
    main()
