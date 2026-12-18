#!/usr/bin/env python3
"""Kazeta C64 nahraná ve VICE pulz po pulzu → obrazy paměti v `build/c64/`.

    tools/c64/mksnapshot.py [obraz [prefix]]

Není to build aplikace: je to svědek pro `matchimage.py` a `traceloading.py`.
Jeden běh emulátoru se třemi zastávkami, na každé celých 64 KB RAM a čítač
cyklů:

| zastávka | soubor | co je v paměti |
|---|---|---|
| `$080D` vstup zavaděče (SYS 2061) | `<prefix>-loader.bin` | soubor KERNAL |
| `$083C` první pulz, který zavaděč uvidí | `<prefix>-pulse.bin` | totéž (jde o cyklus) |
| `$085A` před prvním bitem dat | `<prefix>-data.bin` | totéž (jde o cyklus) |
| `$09F7` vstup po turbo bloku | `<prefix>-loaded.bin` | program zamíchaný |
| `$0A02` start programu | `<prefix>-start.bin` | program rozpletený procesorem |

| `$509B` čekání na úvodní obrazovce | `<prefix>-title.bin` | úvodní obrazovka nakreslená |

Cykly zastávek zapíše do `<prefix>-load.json`.

    tools/c64/mksnapshot.py --crack

Druhý svědek programu: crack Commo Bam (`Pyjamarama_C64_EN.zip`, obraz T64,
zabalený, s trainerem). Na dotaz traineru `UNLIMITED LIVES [Y/N]` odpoví `N`
(do fronty klávesnice v okamžiku, kdy se trainer poprvé ptá přes `$FFE4`)
a zastaví na téže adrese úvodní obrazovky → `build/c64/crack-title.bin`.
"""
import argparse, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L                                             # noqa: E402
from c64emu import C64Emu                                         # noqa: E402

TITLE_WAIT = 0x509B
FIRST_PULSE = 0x083C      # INC $D020 po prvním pulzu, který zavaděč uvidí
DATA = 0x085A             # první bit dat: pilot a jeho konec jsou za zavaděčem
STOPS = [(L.LOADER, 'loader'), (FIRST_PULSE, 'pulse'), (DATA, 'data'), (0x09F7, 'loaded'), (L.ENTRY, 'start'),
         (TITLE_WAIT, 'title')]


def snapshot(image, prefix, stops, cycles=600_000_000):
    os.makedirs(L.BUILD, exist_ok=True)
    e = C64Emu(image, project=L.ROOT)
    for addr, _ in stops:
        e.brk(addr)
    for n, (addr, name) in enumerate(stops):
        e.go()
        e.cmd('del %d' % (n + 1))          # každá zastávka jen jednou
        e.regs()
        e.bsave(os.path.join(L.BUILD, '%s-%s.bin' % (prefix, name)), 0, 0xFFFF, bank='ram')
    r = e.run(cycles=cycles, monlog=os.path.join(L.BUILD, '%s-monitor.log' % prefix),
              moncmds=os.path.join(L.BUILD, '%s-moncmds.txt' % prefix))
    hits = re.findall(r'^\.C:([0-9a-f]{4}) .* (\d+)\s*$', r.log, re.M)
    out = {'image': os.path.relpath(image, L.ROOT),
           'stops': [{'address': int(a, 16), 'cycles': int(c)} for a, c in hits]}
    if [s['address'] for s in out['stops']] != [a for a, _ in stops]:
        raise SystemExit('VICE nedošel na všechny zastávky: %s\n%s' % (out['stops'], r.log[-2000:]))
    json.dump(out, open(os.path.join(L.BUILD, '%s-load.json' % prefix), 'w'), indent=1)
    for s, (_, name) in zip(out['stops'], stops):
        print('$%04X %-7s cyklus %d' % (s['address'], name, s['cycles']))
    return out


def crack():
    import zipfile
    d = os.path.join(L.BUILD, 't64')
    os.makedirs(d, exist_ok=True)
    z = zipfile.ZipFile(L.CRACK_ZIP)
    name = next(n for n in z.namelist() if n.upper().endswith('.T64'))
    image = os.path.join(d, name)
    open(image, 'wb').write(z.read(name))
    e = C64Emu(image, project=L.ROOT)
    e.brk(0xFFE4).go()
    e.cmd('del 1').cmd('keybuf n')
    e.brk(TITLE_WAIT).go().regs()
    out = os.path.join(L.BUILD, 'crack-title.bin')
    if os.path.exists(out):
        os.remove(out)
    e.bsave(out, 0, 0xFFFF, bank='ram')
    r = e.run(cycles=300_000_000, monlog=os.path.join(L.BUILD, 'crack-monitor.log'),
              moncmds=os.path.join(L.BUILD, 'crack-moncmds.txt'))
    if not os.path.exists(out):
        raise SystemExit('crack nedošel na $%04X\n%s' % (TITLE_WAIT, r.log[-1500:]))
    print('crack: $%04X -> %s' % (TITLE_WAIT, os.path.relpath(out, L.ROOT)))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('image', nargs='?', default=L.TAPE)
    ap.add_argument('prefix', nargs='?', default='vice')
    ap.add_argument('--break', dest='brk', action='append', metavar='ADR')
    ap.add_argument('--cycles', type=int, default=600_000_000)
    ap.add_argument('--crack', action='store_true')
    a = ap.parse_args()
    if a.crack:
        return crack()
    stops = [(int(x, 16), 'stop%d' % i) for i, x in enumerate(a.brk)] if a.brk else STOPS
    snapshot(a.image, a.prefix, stops, a.cycles)


if __name__ == '__main__':
    main()
