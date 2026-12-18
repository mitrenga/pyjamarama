#!/usr/bin/env python3
"""Kde originál drží stav: které bajty programu `$8200`–`$FC9F` se za běhu mění.

    ./tools/tracestate.py [běh ...]        # výchozí: walk walk2 rightjump leftjump

Pustí skriptované běhy originálu (`RUNS` z `tools/mkasm.py`) a po každém
snímku porovná program s obrazem po rozpletení. Změněné adresy roztřídí
podle mapy kódu (`sources/asm/code.map`): bajt **uvnitř instrukce** je
samomodifikující se kód (stav v operandu, nebo přepsaný operační kód),
ostatní jsou proměnné a tabulky. Podklad pro rozhodnutí o stylu převodu
(`sources/docs/disasm_notes.md` §7). Nahrávka RZX se nepoužívá – je z jiného
sestavení programu (`tape_layout.md` §5).
"""
import os, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L       # noqa: E402
import mkasm             # noqa: E402
import playtrace         # noqa: E402


def instructions(mem):
    """Adresa → začátek instrukce, pro každý bajt instrukcí z mapy kódu."""
    inside = {}
    with open(os.path.join(HERE, '..', 'sources', 'asm', 'code.map')) as f:
        for line in f:
            a = int(line.strip()[1:], 16)
            n = len(L.disassemble(mem, a, a + 1)[0].split()[1]) // 2
            for i in range(n):
                inside[a + i] = a
    return inside


def groups(addresses):
    out = []
    for a in sorted(addresses):
        if out and a == out[-1][1] + 1:
            out[-1][1] = a
        else:
            out.append([a, a])
    return out


def main():
    names = sys.argv[1:] or ['walk', 'walk2', 'rightjump', 'leftjump']
    mem = L.memory_image()
    image = bytes(mem[L.CODE:L.CODE_END])
    base = int.from_bytes(image, 'big')
    changed = set()
    frames = 0
    for name, script, length in mkasm.RUNS:
        if name not in names:
            continue
        mask = [0]

        def on_frame(frame, memory):
            mask[0] |= int.from_bytes(bytes(memory[L.CODE:L.CODE_END]), 'big') ^ base

        with tempfile.TemporaryDirectory() as tmp:
            playtrace.run(L.SNAPSHOT, length, tmp, None, playtrace.parse_script(script), (), None, on_frame)
        diff = mask[0].to_bytes(len(image), 'big')
        mine = set(L.CODE + i for i, v in enumerate(diff) if v)
        print('%-10s %6d snímků, změněných adres %d' % (name, length, len(mine)))
        changed |= mine
        frames += length
    inside = instructions(mem)
    code = sorted(a for a in changed if a in inside)
    data = sorted(a for a in changed if a not in inside)
    print('\ncelkem %d snímků, změněných adres %d: v instrukcích %d, v datech %d'
          % (frames, len(changed), len(code), len(data)))
    print('\nSTAV V INSTRUKCÍCH (adresa bajtu ← instrukce):')
    for a in code:
        s = inside[a]
        print('  $%04X  %s  %s' % (a, 'operační kód' if a == s else 'operand     ',
                                   L.disassemble(mem, s, s + 1)[0]))
    print('\nSTAV V DATECH (souvislé úseky):')
    for a, b in groups(data):
        print('  $%04X–$%04X  %4d B' % (a, b, b - a + 1))


if __name__ == '__main__':
    main()
