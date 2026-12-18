#!/usr/bin/env python3
"""Obraz paměti verze C64 z kazety bez pulzů a bez CPU proti nahrání ve VICE
a proti druhému svědkovi programu.

    tools/c64/mksnapshot.py && tools/c64/mksnapshot.py --crack    # svědci
    tools/c64/matchimage.py

Akceptace C64-M0 (`MILNIKY.md`). Kontroly, které musí dát **nulu**:

1. soubor KERNAL z pásky (`c64tape.kernal_files`) proti paměti VICE na
   vstupu zavaděče `$080D` – `$0801`–`$08C8`
2. `memory_image('loaded')` proti VICE na `$09F7` (turbo blok nahraný pulz
   po pulzu kódem zavaděče) – zavaděč + `$09D4`–`$AAFF`
3. `memory_image('start')` (rozpletení výpočtem) proti VICE na `$0A02`
   (rozpletl procesor) – tytéž oblasti
4. **simulátor** (`sim6502`): rozpletení `$09F7` → `$0A02` nad obrazem
   'loaded' proti obrazu 'start', a počet cyklů proti VICE (rozpletení běží
   se zhasnutým obrazem a zakázaným přerušením, takže musí sedět na cyklus)
5. program se před úvodní obrazovkou **nemění**: VICE na `$509B` proti
   obrazu 'start', `$0A02`–`$AAFF`
6. **druhý svědek**: crack Commo Bam (1996, zabalený, s trainerem) na téže
   adrese úvodní obrazovky proti originálu tamtéž, `$0A02`–`$AA66`

Mimo kontroly se jen popíše: konec programu `$AA67`–`$AAFF` (text
`COPYRIGHT 1984 MIKRO-GEN` a výplň), který crack nemá, a italské vydání
Jackson (jiné sestavení – přeložené texty).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L   # noqa: E402
import simlib as S      # noqa: E402

LOADER = (0x0801, 0x08C9)
BLOCK = (0x09D4, 0xAB00)
CRACK_END = 0xAA67


def load(name):
    p = os.path.join(L.BUILD, name)
    if not os.path.exists(p):
        raise SystemExit('chybí %s – tools/c64/mksnapshot.py%s'
                         % (os.path.relpath(p, L.ROOT), ' --crack' if 'crack' in name else ''))
    return open(p, 'rb').read()


class Report:
    def __init__(self):
        self.checks = self.diffs = 0

    def region(self, what, a, b, lo, hi):
        bad = [x for x in range(lo, hi) if a[x] != b[x]]
        self.checks += hi - lo
        self.diffs += len(bad)
        print('%-62s %6d kontrol, %d rozdílů' % (what, hi - lo, len(bad)))
        for s, e in S.segments(bad)[:8]:
            print('    $%04X-$%04X' % (s, e - 1))

    def value(self, what, got, want):
        self.checks += 1
        if got != want:
            self.diffs += 1
        print('%-62s %6d kontrol, %d rozdílů%s' % (what, 1, got != want,
              '' if got == want else '   (%s místo %s)' % (got, want)))


def main():
    r = Report()
    f = L.loader_file()
    tape = bytearray(65536)
    tape[f['start']:f['start'] + len(f['data'])] = f['data']
    loaded, start = L.memory_image('loaded'), L.memory_image('start')
    v_loader, v_loaded, v_start, v_title = (load('vice-%s.bin' % n) for n in ('loader', 'loaded', 'start', 'title'))
    cycles = {s['address']: s['cycles'] for s in json.load(open(os.path.join(L.BUILD, 'vice-load.json')))['stops']}

    r.region('1. soubor KERNAL × VICE na $080D', tape, v_loader, *LOADER)
    r.region('2. obraz loaded × VICE na $09F7: zavaděč', loaded, v_loaded, *LOADER)
    r.region('2. obraz loaded × VICE na $09F7: turbo blok', loaded, v_loaded, *BLOCK)
    r.region('3. obraz start × VICE na $0A02: zavaděč', start, v_start, *LOADER)
    r.region('3. obraz start × VICE na $0A02: program', start, v_start, *BLOCK)

    m = S.Machine(image=loaded, track=False)
    m.run(0x09F7, stop={L.ENTRY})
    r.region('4. simulátor: rozpletení $09F7 → $0A02 × obraz start', m.mem, start, *BLOCK)
    r.value('4. simulátor: cykly rozpletení × VICE', m.cpu.cycles, cycles[L.ENTRY] - cycles[0x09F7])

    r.region('5. VICE na $509B × obraz start: program se nemění', v_title, start, *L.PROGRAM)
    crack = load('crack-title.bin')
    r.region('6. crack na $509B × originál na $509B', crack, v_title, L.PROGRAM[0], CRACK_END)

    print()
    tail = [x for x in range(CRACK_END, L.PROGRAM[1]) if crack[x] != v_title[x]]
    text = bytes(start[CRACK_END:CRACK_END + 24]).decode('ascii', 'replace')
    print('mimo kontroly: konec programu $%04X-$%04X crack nemá (%d B jiných; originál tam má „%s“ a výplň)'
          % (CRACK_END, L.PROGRAM[1] - 1, len(tail), text))
    for name, s, d in L.t64_files(L.ITALIAN_ZIP):
        hit = sum(1 for x in range(L.PROGRAM[0], L.PROGRAM[1] - 16, 16) if d.find(bytes(start[x:x + 16])) >= 0)
        print('mimo kontroly: italské vydání „%s“ $%04X, %d B: zabalené, šestnáctic programu nalezeno %d'
              % (name, s, len(d), hit))
    print('\nmatchimage (C64): %d kontrol, %d rozdílů' % (r.checks, r.diffs))
    sys.exit(1 if r.diffs else 0)


if __name__ == '__main__':
    main()
