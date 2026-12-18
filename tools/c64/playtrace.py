#!/usr/bin/env python3
"""Běh originálu C64 v simulátoru se skriptem kláves.

    tools/c64/playtrace.py [--script JMÉNO] [--seconds N] [--shots DIR] [--every S]

Skript je seznam `(čas v sekundách stroje, klávesy, joystick)`; od toho času
platí, dokud nepřijde další. Klávesy jsou jména z `KEYS` (matice C64:
bit řady `$DC00`, bit sloupce `$DC01`). Hotové skripty jsou v `SCRIPTS`;
nástroje (`mkasm.py`, `tracecadence.py`) si je berou odsud.

★ Čas je čas **simulátoru** (cykly / 985 248), ne VICE: simulátor nemodeluje
cykly, které procesoru bere VIC, takže stejný skript ve VICE dojde jinam.
Na pokrytí kódu a na dívání to nevadí; měří se ve VICE.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

CLOCK = 985248                    # cyklů za sekundu, PAL
KEYS = {'RETURN': (0, 1), '1': (7, 0), '2': (7, 3), 'SPACE': (7, 4), 'O': (4, 6), 'P': (5, 1),
        'Q': (7, 6), 'A': (1, 2), 'Z': (1, 4), 'X': (2, 7)}
LEFT, RIGHT, JUMP = 'O', 'P', 'SPACE'


def walk(start, seconds, seed=1):
    """Chůze sem a tam se skoky – vlastní LCG, ať je běh opakovatelný."""
    out, t, x = [], start, seed
    while t < start + seconds:
        x = (x * 1103515245 + 12345) & 0x7FFFFFFF
        keys = [RIGHT if (x >> 8) & 3 else LEFT]
        if (x >> 12) % 5 == 0:
            keys.append(JUMP)
        out.append((t, keys, 0))
        t += 0.3 + ((x >> 16) % 20) / 10
    return out


SCRIPTS = {
    # bez kláves: úvod, pak ukázková hra dokola
    'demo': [],
    # klávesa na úvodu → menu → ENTER → hra, pak chůze
    'game': [(2.0, ['SPACE'], 0), (2.5, [], 0), (5.0, ['RETURN'], 0), (5.5, [], 0)] + walk(8, 3600, 1),
    'game2': [(2.0, ['SPACE'], 0), (2.5, [], 0), (5.0, ['RETURN'], 0), (5.5, [], 0)] + walk(8, 3600, 7),
    'right': [(2.0, ['SPACE'], 0), (2.5, [], 0), (5.0, ['RETURN'], 0), (5.5, [], 0), (8, [RIGHT], 0)],
    'left': [(2.0, ['SPACE'], 0), (2.5, [], 0), (5.0, ['RETURN'], 0), (5.5, [], 0), (8, [LEFT], 0)],
    # hra, Wally stojí
    'idle': [(2.0, ['SPACE'], 0), (2.5, [], 0), (5.0, ['RETURN'], 0), (5.5, [], 0)],
    # menu: joystick, předefinování kláves, start
    'menu': [(2.0, ['SPACE'], 0), (2.5, [], 0), (5.0, ['1'], 0), (5.5, [], 0), (7.0, ['2'], 0), (7.5, [], 0),
             (9.0, ['Q'], 0), (9.5, [], 0), (11.0, ['A'], 0), (11.5, [], 0), (13.0, ['Z'], 0), (13.5, [], 0),
             (16.0, ['RETURN'], 0), (16.5, [], 0), (18, ['A'], 0), (25, ['Q', 'Z'], 0), (30, ['A'], 0)],
    # joystick v portu 1
    'joy': [(2.0, ['SPACE'], 0), (2.5, [], 0), (5.0, ['1'], 0), (5.5, [], 0), (7.0, ['RETURN'], 0), (7.5, [], 0),
            (9, [], 8), (20, [], 8 | 16), (25, [], 4), (40, [], 4 | 16), (45, [], 8 | 1), (60, [], 2)],
}


def play(script, seconds, machine=None, on_time=None, every=1.0):
    """Přehraje skript; `on_time(machine, t)` se volá každých `every` sekund."""
    m = machine or S.Machine(cover=True)
    events = sorted(script, key=lambda e: e[0])
    marks = sorted({e[0] for e in events} | {k * every for k in range(1, int(seconds / every) + 1)} | {seconds})
    pc = S.L.ENTRY
    for t in marks:
        if t > seconds:
            break
        left = int(t * CLOCK) - m.cpu.cycles
        if left > 0:
            _run_cycles(m, pc, int(t * CLOCK))
            pc = None
        for et, keys, joy in events:
            if et == t:
                m.keys, m.joy = {KEYS[k] for k in keys}, joy
        if on_time and abs(t / every - round(t / every)) < 1e-9:
            on_time(m, t)
    return m


def _run_cycles(m, pc, until):
    c = m.cpu
    if pc is not None:
        c.pc = pc
    step = c.step
    while c.cycles < until:
        if c.cycles >= c.timer_at:
            c.on_timer(c)
        if c.irq_line and not c.i:
            c.irq()
        step()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--script', default='demo', choices=sorted(SCRIPTS))
    ap.add_argument('--seconds', type=float, default=60)
    ap.add_argument('--shots', help='adresář na snímky PNG')
    ap.add_argument('--every', type=float, default=5.0)
    a = ap.parse_args()
    import c64screen

    def shot(m, t):
        print('%6.1f s  PC $%04X  místnost %d  pokrytí %d' % (t, m.cpu.pc, m.peek(0x1C), len(m.cpu.coverage)))
        if a.shots:
            os.makedirs(a.shots, exist_ok=True)
            c64screen.save(os.path.join(a.shots, '%s_%05.1f.png' % (a.script, t)), c64screen.render(m.mem, m.vic))
    play(SCRIPTS[a.script], a.seconds, on_time=shot, every=a.every)


if __name__ == '__main__':
    main()
