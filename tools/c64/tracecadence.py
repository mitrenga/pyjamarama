#!/usr/bin/env python3
"""Kadence hlavní smyčky verze C64: kolik cyklů trvá průchod.

    tools/c64/tracecadence.py [--vice] [--seconds N]

Hlavní smyčka hry `$4B3E` na snímek nečeká: končí zpožďovací smyčkou
`$4260` a jde znovu. Ukázková hra má vlastní smyčku `$50E4` s delším
zpožděním `$4274`.

- **VICE** (`--vice`, svědek): originál dojde na úvodní obrazovku, tam se
  mu přepíše PC na start hry za menu (`$4B09`, zásobník `$80` – záplata
  registrů, ne kódu) a zapíše se cyklus každého průchodu `$4B3E`; Wally
  stojí. Druhý běh nechá doběhnout úvod a měří smyčku ukázkové hry `$50E4`.
- **simulátor** (výchozí): skripty kláves z `playtrace.SCRIPTS`. ★ Simulátor
  nemodeluje cykly, které procesoru bere VIC (řádky se čtením znaků
  a sprajty), takže jeho průchody jsou kratší – poměr k VICE ze stojícího
  Wallyho se vypíše.
"""
import argparse, os, re, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L                                             # noqa: E402

MAIN_LOOP, DEMO_LOOP, TITLE_WAIT, AFTER_MENU = 0x4B3E, 0x50E4, 0x509B, 0x4B09
CLOCK = 985248


def stats(name, stamps):
    d = [b - a for a, b in zip(stamps, stamps[1:])]
    if not d:
        print('%s: žádný průchod' % name)
        return None
    mean = statistics.mean(d)
    print('%-28s %5d průchodů: %d–%d cyklů, průměr %.0f = %.2f ms, medián %d'
          % (name, len(d), min(d), max(d), mean, mean * 1000 / CLOCK, statistics.median(d)))
    return mean


def vice(loop, patch, cycles):
    from c64emu import C64Emu
    e = C64Emu(L.TAPE, project=L.ROOT)
    if patch:
        e.brk(TITLE_WAIT).go()
        e.cmd('del 1').cmd('r pc = %04x' % AFTER_MENU).cmd('r sp = 80')
        e.brk(loop)
        e.on_break(1, 'g')          # po smazání zastávky 1 dostane nová zase číslo 1
    else:
        e.brk(loop)
        e.on_break(1, 'g')
    e.go()
    tag = 'cadence-%04x' % loop
    r = e.run(cycles=cycles, monlog=os.path.join(L.BUILD, tag + '.log'),
              moncmds=os.path.join(L.BUILD, tag + '.txt'))
    return [int(c) for c in re.findall(r'^\.C:%04x .* (\d+)\s*$' % loop, r.log, re.M)]


def sim(script, seconds):
    import playtrace as P
    import simlib as S
    m = S.Machine(track=False)
    stamps = {MAIN_LOOP: [], DEMO_LOOP: []}
    c = m.cpu
    events = sorted(P.SCRIPTS[script])
    c.pc = L.ENTRY
    k = 0
    end = seconds * CLOCK
    while c.cycles < end:
        while k < len(events) and events[k][0] * CLOCK <= c.cycles:
            m.keys, m.joy = {P.KEYS[x] for x in events[k][1]}, events[k][2]
            k += 1
        if c.pc in stamps:
            stamps[c.pc].append(c.cycles)
        if c.cycles >= c.timer_at:
            c.on_timer(c)
        if c.irq_line and not c.i:
            c.irq()
        c.step()
    return stamps


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--vice', action='store_true')
    ap.add_argument('--seconds', type=float, default=60)
    a = ap.parse_args()
    if a.vice:
        stats('VICE hra, Wally stojí', vice(MAIN_LOOP, True, 300_000_000))
        stats('VICE ukázková hra', vice(DEMO_LOOP, False, 300_000_000))
    for script in ('demo', 'idle', 'right', 'game'):
        s = sim(script, a.seconds)
        if s[DEMO_LOOP]:
            stats('simulátor %s: ukázka' % script, s[DEMO_LOOP])
        if s[MAIN_LOOP]:
            stats('simulátor %s: hra' % script, s[MAIN_LOOP])


if __name__ == '__main__':
    main()
