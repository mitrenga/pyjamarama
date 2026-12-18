#!/usr/bin/env python3
"""Kadence hlavní smyčky: kolik T-stavů trvá jeden průchod.

    ./tools/tracecadence.py [--passes N] [--script "..."] [--cmio] [--list]

★ Pyjamarama běží **se zakázaným přerušením** (zavaděč dělá `DI`, program
žádné `EI` neprovede; `sources/docs/hw_notes.md`) a hlavní smyčka `$B33F`
na snímek nečeká: tempo dává délka kódu a zpožďovací smyčka `$AC3C`
(`BC = $0DAC`, 26 T na krok). Tenhle nástroj dovede hru skriptem kláves
(jako `playtrace.py`) na první průchod `$B33F` a změří N průchodů
v T-stavech.

`--cmio` počítá se spornou pamětí a I/O (SkoolKit CCMIOSimulator) – program
leží nad `$8000`, ale kreslí do videopaměti a čte z ní atributy, takže
skutečné tempo originálu je jen s `--cmio`. `--list` vypíše každý průchod.
Výchozí skript: klávesa nad úvodním obrázkem, ENTER v menu, ve hře nic.
"""
import argparse, collections, contextlib, io, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import playtrace as P   # noqa: E402
import pyjlib as L      # noqa: E402

MAINLOOP = 0xB33F
GAME = '50:60:SPACE,400:410:ENTER'


def measure(script, passes, cmio=False, loop=MAINLOOP, on_pass=None):
    """[(T-stav vstupu do průchodu, snímek)] pro `passes` + 1 vstupů."""
    snapshot = P.Snapshot.get(L.SNAPSHOT)
    if cmio:
        from skoolkit.ccmiosimulator import CCMIOSimulator
        cls = CCMIOSimulator
    else:
        cls = P.CSimulator or P.Simulator
    sim = P.from_snapshot(cls, snapshot, {}, {'ay': [None] * 16},
                          {'fast_djnz': False, 'fast_ldir': False}, None)
    tracer = P.Tracer(sim, snapshot.border, snapshot.out7ffd, snapshot.outfffd,
                      list(snapshot.ay), snapshot.outfe, True)
    sim.set_tracer(tracer)
    script = P.parse_script(script)
    now = [0]

    def draw(scr, frame, border, keyboard):
        now[0] = frame
        for i in range(8):
            keyboard[i] = 0
        for a, b, key in script:
            if a <= frame < b:
                row, bit = P.KEYS[key]
                keyboard[P.ROWS[row]] |= 1 << bit
        return True

    r = sim.registers
    times = []
    pc = snapshot.pc
    for _ in range(passes + 1):
        with contextlib.redirect_stdout(io.StringIO()):
            tracer.run(pc, loop, 0, 0, False, draw, None, None, None, '$', '04X', '04X')
        pc = r[24]
        times.append((r[25], now[0]))
        if on_pass:
            on_pass(sim, len(times) - 1)
    return times, sim


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--passes', type=int, default=1000)
    ap.add_argument('--script', default=None)
    ap.add_argument('--cmio', action='store_true')
    ap.add_argument('--loop', default='0x%04X' % MAINLOOP)
    ap.add_argument('--list', action='store_true')
    args = ap.parse_args()
    script = args.script if args.script is not None else GAME
    state = []

    def on_pass(sim, n):
        m = sim.memory
        state.append((m[0xAB7A], m[0xAB7B], m[0xF16D]))

    times, sim = measure(script, args.passes, args.cmio, int(args.loop, 0), on_pass)
    frame_t = L.FRAME_T
    d = [b[0] - a[0] for a, b in zip(times, times[1:])]
    print('prvni vstup do $%04X: T %d = snimek %d' % (int(args.loop, 0), times[0][0], times[0][1]))
    if args.list:
        for i, x in enumerate(d):
            print('%5d  snimek %5d  %7d T = %.3f snimku  x %3d  y %3d  smer $%02X'
                  % (i, times[i][1], x, x / frame_t, *state[i]))
    print('%d pruchodu%s: min %d T, max %d T, prumer %.0f T = %.3f snimku = %.2f ms'
          % (len(d), ' (CMIO)' if args.cmio else '', min(d), max(d), sum(d) / len(d),
             sum(d) / len(d) / frame_t, sum(d) / len(d) / 3500))
    c = collections.Counter(round(x / frame_t, 1) for x in d)
    print('  rozlozeni (snimky): ' + ', '.join('%.1f×%d' % kv for kv in sorted(c.items())))


if __name__ == '__main__':
    main()
