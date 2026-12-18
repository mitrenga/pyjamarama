#!/usr/bin/env python3
"""Obraz paměti z kazety CPC bez pulzů a bez CPU proti nahrání pulz po pulzu
a proti druhému svědkovi programu.

    tools/cpc/matchimage.py [--errors]

Akceptace CPC-M0 (`MILNIKY.md`). Kontroly, které musí dát **nulu**:

1. `pyjcpclib.memory_image()` ve třech okamžicích (`loader`, `screen`,
   `start`) proti **simulátoru** – ROM firmwaru čte hlavičky a data 1000
   baud, zavaděč originálu oba své bloky, pulz po pulzu
   (`build/cpc/sim-*.bin`, `tools/cpc/mksnapshot.py`): BASIC, zavaděč na
   obou adresách, kód úvodní obrazovky, program.
2. Totéž proti **MAME** `cpc464` (`build/cpc/mame-*.bin`,
   `mksnapshot.py --mame`) – jiný emulátor, jiný procesor, jiný model pásky.
3. **Druhý svědek programu**: soubor `PYJAMA2.BIN` z disku
   (`Pyjamarama_Amstrad-CPC_EN.zip`) proti programu z kazety na jeho délce.

A porovnání, která nulu dát nemůžou – jen se vypíše, jak se liší:

4. konec programu, který na disku chybí; `PYJAMA1.BIN` (úvodní obrazovka
   diskové verze) proti prvnímu bloku kazety.

`--errors`: zkouška záměrnou chybou – každá z chyb vnesených do čtení
kazety musí dát aspoň jeden rozdíl.
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402


def regions(stage, q, p):
    out = [(L.BASIC, L.BASIC + 93, 'BASIC')]
    if stage == 'loader':
        out.append((q['load'], q['load'] + q['size'], 'zavaděč'))
    elif stage == 'screen':
        out.append((q['address'], q['address'] + q['size'], 'zavaděč po přesunu'))
        out.append((q['target'], q['target'] + q['count'], 'kód úvodní obrazovky'))
    else:
        out.append((q['address'], q['address'] + q['size'], 'zavaděč po přepsání délky'))
        out.append((q['target'], q['target'] + p['count'], 'program a bajt součtu'))
    return out


def compare(image_of=L.memory_image, quiet=False):
    q = L.loader_params()
    p = L.stage2_patch(L.memory_image('screen'), q)
    checks = diffs = 0
    for witness in ('sim', 'mame'):
        for stage in ('loader', 'screen', 'start'):
            path = os.path.join(L.BUILD, '%s-%s.bin' % (witness, stage))
            if not os.path.exists(path):
                raise SystemExit('chybí %s – pusť tools/cpc/mksnapshot.py%s'
                                 % (os.path.relpath(path, L.ROOT), ' --mame' if witness == 'mame' else ''))
            ram = open(path, 'rb').read()
            image = image_of(stage)
            for lo, hi, what in regions(stage, q, p):
                if stage != 'loader' and what == 'BASIC':
                    continue                      # BASIC si po startu přepisuje proměnné
                bad = [a for a in range(lo, hi) if ram[a] != image[a]]
                checks += hi - lo
                diffs += len(bad)
                if not quiet:
                    print('%-4s %-6s $%04X-$%04X %-28s %6d B  %d rozdílů%s'
                          % (witness, stage, lo, hi - 1, what, hi - lo, len(bad),
                             '  od $%04X' % bad[0] if bad else ''))
    disk = L.amsdos_files()
    h, data = disk['PYJAMA2.BIN']
    image = image_of('start')
    bad = [k for k in range(len(data)) if image[h['address'] + k] != data[k]]
    checks += len(data)
    diffs += len(bad)
    if not quiet:
        print('disk PYJAMA2.BIN $%04X-$%04X proti programu z kazety %6d B  %d rozdílů'
              % (h['address'], h['address'] + len(data) - 1, len(data), len(bad)))
    return checks, diffs


def informative():
    disk = L.amsdos_files()
    h, data = disk['PYJAMA2.BIN']
    end = h['address'] + len(data)
    print('\nna disku chybí konec programu $%04X-$%04X (%d B: tabulky zvuku firmwaru)'
          % (end, L.PROGRAM[1] - 1, L.PROGRAM[1] - end))
    h1, d1 = disk['PYJAMA1.BIN']
    image = L.memory_image('screen')
    same = sum(1 for k in range(min(len(d1), 2161)) if image[h1['address'] + k] == d1[k])
    print('PYJAMA1.BIN (%d B) proti kódu úvodní obrazovky z kazety (2 161 B): shodných %d B – '
          'jiný kód (disková verze nemá zavaděč, který by přepisovala)' % (len(d1), same))


def errors():
    """Chyby vnesené do obrazu bez pulzů; každá musí být vidět."""
    def flip(stage, addr):
        def image(s):
            m = L.memory_image(s)
            if s == stage:
                m[addr] ^= 1
            return m
        return image

    def shifted(s):
        m = L.memory_image(s)
        if s == 'start':
            m[0x2001:L.PROGRAM[1]] = m[0x2000:L.PROGRAM[1] - 1]
        return m

    def no_move(s):
        m = L.memory_image(s)
        if s != 'loader':
            m[0x1000:0x1100] = bytes(256)
        return m

    def no_patch(s):
        m = L.memory_image(s)
        if s == 'start':
            q = L.loader_params()
            m[q['operands']['count']] ^= 0xFF
        return m

    cases = [('bit v BASICu', flip('loader', L.BASIC + 5)),
             ('bit v zavaděči na $2000', flip('loader', 0x2040)),
             ('bit v kódu úvodní obrazovky', flip('screen', 0x2400)),
             ('bit součtu prvního bloku', flip('screen', 0x2871)),
             ('bit na začátku programu', flip('start', 0x2000)),
             ('bit na konci programu', flip('start', L.PROGRAM[1] - 1)),
             ('bit v části, kterou disk nemá', flip('start', 0xA800)),
             ('program o bajt posunutý', shifted),
             ('zavaděč nepřesunutý', no_move),
             ('zavaděč bez přepsané délky', no_patch)]
    found = 0
    for name, image in cases:
        checks, diffs = compare(image, quiet=True)
        print('%-34s %s (%d rozdílů)' % (name, 'nalezeno' if diffs else 'NENALEZENO', diffs))
        found += 1 if diffs else 0
    print('zkouška chybami: %d z %d' % (found, len(cases)))
    return found == len(cases)


if __name__ == '__main__':
    if '--errors' in sys.argv:
        sys.exit(0 if errors() else 1)
    checks, diffs = compare()
    informative()
    print('\nmatchimage: %d kontrol / %d rozdílů' % (checks, diffs))
    sys.exit(1 if diffs else 0)
