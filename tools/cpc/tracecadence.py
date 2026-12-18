#!/usr/bin/env python3
"""Kadence hlavní smyčky verze CPC: kolik mikrosekund trvá průchod.

    tools/cpc/tracecadence.py [--seconds N]

Hlavní smyčka hry `$3422` **čeká na snímek**: `$5FB7` volá `MC WAIT FLYBACK`
(`$BD19`) a pak krátkou zpožďovací smyčku; Wallyho kreslí `$5C26` po dalším
čekání na zpětný běh. Průchod je tak celý počet snímků stroje (19 968 µs).
Ukázková hra jde smyčkou `$3533` se stejným čekáním.

Simulátor (`svision/tools/retro/cpc/cpcemu.py`) počítá instrukce v celých
mikrosekundách a přerušení 300 Hz bere firmware stroje, takže čas je čas
stroje. Skripty kláves jsou z `playtrace.SCRIPTS`.
"""
import argparse, collections, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import playtrace as P                                             # noqa: E402
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

MAIN_LOOP, DEMO_LOOP = 0x3422, 0x3533
FRAME_US = 19968


def stats(name, stamps):
    d = [b - a for a, b in zip(stamps, stamps[1:])]
    if not d:
        print('%-22s žádný průchod' % name)
        return
    frames = collections.Counter(round(x / FRAME_US) for x in d)
    mean = statistics.mean(d)
    print('%-22s %5d průchodů: %d–%d µs, průměr %.0f µs = %.2f ms, medián %d µs; snímků na průchod: %s'
          % (name, len(d), min(d), max(d), mean, mean / 1000, statistics.median(d),
             ', '.join('%d× %d' % (n, f) for f, n in sorted(frames.items()))))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--seconds', type=float, default=60)
    a = ap.parse_args()
    for script in ('demo', 'idle', 'right', 'game'):
        m = S.machine(track=False)
        stamps = {MAIN_LOOP: [], DEMO_LOOP: []}
        for pc in stamps:
            m.traps[pc] = lambda mm, pc=pc: stamps[pc].append(mm.us)
        P.play(P.SCRIPTS[script], a.seconds, machine=m)
        stats('%s: ukázková hra' % script, stamps[DEMO_LOOP])
        stats('%s: hra' % script, stamps[MAIN_LOOP])


if __name__ == '__main__':
    main()
