#!/usr/bin/env python3
"""Snapshot předlohy ve stavu, ve kterém začíná nahrávka RZX.

    ./tools/mkrzxsnapshot.py            # → build/pyjamarama-rzx.z80

★ Nahrávka `sources/rzx/pyjama.rzx` je z **jiného sestavení** programu než
předloha (`sources/docs/provenance.md`), takže její snapshot na předlohu
nesedí. Začíná ale v menu po nastavení kláves Q / W / M, v čekání na klávesu
(její PC `$B374` = `RET NZ` ve smyčce, které na předloze odpovídá `$B37C`).
Tenhle nástroj dovede **předlohu** skriptem kláves do téhož stavu (titulka,
`3`, Q, W, M), zastaví ji na `$B37C` a uloží snapshot s registry z nahrávky
(včetně R – z něj je náhoda hry); PC a SP zůstávají předlohy.

`tools/tracebuilds.py` pak přehraje vstupy nahrávky nad oběma sestaveními
a najde první instrukci, ve které se rozejdou.
"""
import contextlib, io, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L          # noqa: E402
import playtrace as P       # noqa: E402
from skoolkit.snapshot import write_snapshot   # noqa: E402

OUT = os.path.join(L.BUILD, 'pyjamarama-rzx.z80')
SCRIPT = '50:60:SPACE,300:310:3,450:460:Q,600:610:W,750:760:M'
FRAMES = 1000
WAIT_RZX, WAIT = 0xB374, 0xB37C     # `RET NZ` čekání na klávesu v obou sestaveních


def main():
    ext, data = L.rzx_snapshot()
    rram, rinfo = L.snapshot_from_bytes(data, ext)
    assert rinfo.pc == WAIT_RZX, hex(rinfo.pc)
    snapshot = P.Snapshot.get(L.SNAPSHOT)
    sim = P.from_snapshot(P.CSimulator or P.Simulator, snapshot, {}, {'ay': [None] * 16},
                          {'fast_djnz': False, 'fast_ldir': False}, None)
    tracer = P.Tracer(sim, snapshot.border, snapshot.out7ffd, snapshot.outfffd,
                      list(snapshot.ay), snapshot.outfe, True)
    sim.set_tracer(tracer)
    script = P.parse_script(SCRIPT)

    def draw(scr, frame, border, keyboard):
        for i in range(8):
            keyboard[i] = 0
        for a, b, key in script:
            if a <= frame < b:
                row, bit = P.KEYS[key]
                keyboard[P.ROWS[row]] |= 1 << bit
        return frame < FRAMES

    r = sim.registers
    with contextlib.redirect_stdout(io.StringIO()):
        tracer.run(snapshot.pc, -1, 0, 0, False, draw, None, None, None, '$', '04X', '04X')
        tracer.run(r[24], WAIT, 0, 0, False, lambda *a: True, None, None, None, '$', '04X', '04X')
    assert r[24] == WAIT, hex(r[24])
    mem = sim.memory
    same = sum(1 for i in range(6912) if mem[0x4000 + i] == rram[i])
    print('obraz predlohy x snapshot nahravky: %d z 6912 B shodnych' % same)
    assert same == 6912
    sp = r[12]
    regs = ['a=%d' % rinfo.a, 'f=%d' % rinfo.f, 'bc=%d' % rinfo.bc, 'de=%d' % rinfo.de,
            'hl=%d' % rinfo.hl, 'ix=%d' % rinfo.ix, 'iy=%d' % rinfo.iy,
            '^a=%d' % rinfo.a2, '^f=%d' % rinfo.f2, '^bc=%d' % rinfo.bc2,
            '^de=%d' % rinfo.de2, '^hl=%d' % rinfo.hl2,
            'i=%d' % rinfo.i, 'r=%d' % rinfo.r, 'sp=%d' % sp, 'pc=%d' % WAIT]
    state = ['iff=%d' % rinfo.iff1, 'im=%d' % rinfo.im, 'border=%d' % rinfo.border,
             'tstates=%d' % rinfo.tstates]
    write_snapshot(OUT, list(mem[0x4000:0x10000]), regs, state)
    print('zapsano %s (PC $%04X, SP $%04X, R $%02X z nahravky)' % (OUT, WAIT, sp, rinfo.r))


if __name__ == '__main__':
    main()
