#!/usr/bin/env python3
"""Běh originálu CPC v simulátoru se skriptem kláves.

    tools/cpc/playtrace.py [--script JMÉNO] [--seconds N] [--shots DIR] [--every S]

Skript je seznam `(čas v sekundách od startu programu, klávesy)`; od toho
času platí, dokud nepřijde další. Klávesy jsou jména z `KEYS` (čísla kláves
firmwaru: řada × 8 + bit matice). Hotové skripty jsou v `SCRIPTS`; nástroje
(`mkasm.py`, `tracecadence.py`) si je berou odsud.

Stroj startuje ze stavu po nahrání kazety (`build/cpc/state-start.pkl`), čas
je čas simulátoru v mikrosekundách stroje.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

KEYS = {'UP': 0, 'RIGHT': 1, 'DOWN': 2, 'LEFT': 8, 'SPACE': 47, 'ESC': 66, 'RETURN': 18,
        'O': 34, 'P': 27, 'Q': 67, 'W': 59, 'A': 69, 'Z': 71, 'F.': 7, 'F0': 15,
        'JOY_UP': 72, 'JOY_DOWN': 73, 'JOY_LEFT': 74, 'JOY_RIGHT': 75, 'JOY_FIRE': 76}
LEFT, RIGHT, JUMP = 'O', 'P', 'SPACE'


def walk(start, seconds, seed=1, left=LEFT, right=RIGHT, jump=JUMP):
    """Chůze sem a tam se skoky – vlastní LCG, ať je běh opakovatelný."""
    out, t, x = [], start, seed
    while t < start + seconds:
        x = (x * 1103515245 + 12345) & 0x7FFFFFFF
        keys = [right if (x >> 8) & 3 else left]
        if (x >> 12) % 5 == 0:
            keys.append(jump)
        out.append((t, keys))
        t += 0.3 + ((x >> 16) % 20) / 10
    return out


START = [(3.0, ['SPACE']), (3.5, [])]       # klávesa na úvodu / v ukázkové hře → hra
SCRIPTS = {
    # bez kláves: úvod, pak ukázková hra dokola
    'demo': [],
    'game': START + walk(6, 3600, 1),
    'game2': START + walk(6, 3600, 7),
    'game3': START + walk(6, 3600, 23, 'LEFT', 'RIGHT', 'UP'),
    'right': START + [(6, [RIGHT])],
    'left': START + [(6, [LEFT])],
    'idle': START,
    'joy': START + walk(6, 3600, 5, 'JOY_LEFT', 'JOY_RIGHT', 'JOY_FIRE'),
    # ESC ve hře vrací na začátek
    'esc': START + walk(6, 20, 3) + [(26, ['ESC']), (26.5, []), (40, ['SPACE']), (40.5, [])] + walk(43, 3600, 11),
}


def play(script, seconds, machine=None, on_time=None, every=1.0):
    """Přehraje skript; `on_time(machine, t)` se volá každých `every` sekund."""
    m = machine or S.machine(track=False)
    if m.pcs is None:
        m.pcs = set()
    t0 = m.us
    events = sorted(script, key=lambda e: e[0])
    marks = sorted({e[0] for e in events} | {k * every for k in range(1, int(seconds / every) + 1)} | {seconds})
    for t in marks:
        if t > seconds:
            break
        left = t0 + int(t * 1_000_000) - m.us
        if left > 0:
            m.run_us(left)
        for et, keys in events:
            if et == t:
                m.release()
                m.press(*[KEYS[k] for k in keys])
        if on_time and abs(t / every - round(t / every)) < 1e-9:
            on_time(m, t)
    return m


ROOM = 0x4456        # číslo místnosti


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--script', default='demo', choices=sorted(SCRIPTS))
    ap.add_argument('--seconds', type=float, default=60)
    ap.add_argument('--shots', help='adresář na snímky PNG')
    ap.add_argument('--every', type=float, default=5.0)
    a = ap.parse_args()
    import cpcscreen

    def shot(m, t):
        print('%6.1f s  PC $%04X  místnost %d  pokrytí %d' % (t, m.r[S.PC], m.peek(ROOM), len(m.pcs)))
        if a.shots:
            os.makedirs(a.shots, exist_ok=True)
            cpcscreen.machine_png(os.path.join(a.shots, '%s_%05.1f.png' % (a.script, t)), m)
    play(SCRIPTS[a.script], a.seconds, on_time=shot, every=a.every)


if __name__ == '__main__':
    main()
