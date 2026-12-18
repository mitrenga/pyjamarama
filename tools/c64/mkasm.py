#!/usr/bin/env python3
"""Pokrytí kódu a disassembly verze C64 → `sources/asm/c64/`.

    tools/c64/mkasm.py --coverage [--seconds N]   # skriptované běhy → coverage.txt
    tools/c64/mkasm.py                            # disassembly z pokrytí a vstupů

`--coverage` přehraje skripty z `playtrace.SCRIPTS` v simulátoru (souběžně)
a sjednotí adresy provedených instrukcí do `sources/asm/c64/coverage.txt`.
Bez přepínače pustí `svision/tools/retro/dis6502.py` nad obrazem paměti
z kazety: vstupy jsou `ENTRIES` (přečtené z kódu) a pokrytí; co trasování
nedosáhne, zůstane jako data. Výstup `pyjamarama.asm` čtou `simlib.code_bytes()`
a `scanhw.py`.
"""
import argparse, json, multiprocessing, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L                                             # noqa: E402

ASM = os.path.join(L.ROOT, 'sources', 'asm', 'c64')
COVERAGE = os.path.join(ASM, 'coverage.txt')
DIS = os.path.join(L.RETRO, 'dis6502.py')

# (adresa, co) – vstupy přečtené z kódu
ENTRIES = [
    (0x09D4, 'rozpletení programu (volá vstup $09F7)'),
    (0x09F7, 'vstup ze zavaděče'),
    (0x0A02, 'start programu'),
    (0x0A6E, 'NMI: jen RTI'),
    (0x0AB4, 'IRQ: hudba (vektor $FFFE)'),
    (0x5742, 'znak 8 × 8 vzhůru nohama (operand JSR v $3D8E / $3DA2, kód $F4 seznamu místnosti)'),
    (0x1997, 'sklenice mléka: doplnění'),
    (0x3E46, 'poloha sprajtu bez tabulky'),
    (0x8B06, 'výchozí tabulka $8AEC'),
    (0x8B20, 'výchozí tabulka $8AD3'),
]

# tabulky nepřímých skoků interpretu skriptů místností `$1062`:
# (adresa nižších bajtů, adresa vyšších bajtů, počet, co)
JUMP_TABLES = [
    (0x0D47, 0x0D50, 9, 'podmínka skriptu'),
    (0x0D59, 0x0D6E, 21, 'akce skriptu'),
    # rutina místnosti `$7E93`: 30 místností a 7 obrazovek vložené hry
    (0x7EA4, 0x7EC9, 37, 'rutina místnosti'),
]


def table_entries(image):
    out = []
    for lo, hi, count, what in JUMP_TABLES:
        for n in range(count):
            out.append((image[lo + n] | image[hi + n] << 8, '%s %d' % (what, n)))
    return out


def one(args):
    name, seconds = args
    import playtrace as P
    m = P.play(P.SCRIPTS[name], seconds)
    return name, sorted(m.cpu.coverage)


def coverage(seconds):
    import playtrace as P
    names = sorted(P.SCRIPTS)
    cov, per = set(), {}
    with multiprocessing.Pool(min(len(names), 6)) as pool:
        for name, pcs in pool.imap_unordered(one, [(n, seconds) for n in names]):
            per[name] = len(pcs)
            cov |= set(pcs)
            print('%-6s %5d instrukcí' % (name, len(pcs)))
    os.makedirs(ASM, exist_ok=True)
    with open(COVERAGE, 'w') as f:
        f.write('# adresy instrukcí provedených ve skriptovaných bězích (%d s stroje každý):\n# %s\n'
                % (seconds, ', '.join('%s %d' % kv for kv in sorted(per.items()))))
        f.write('\n'.join('%04X' % a for a in sorted(cov)) + '\n')
    print('%d instrukcí -> %s' % (len(cov), os.path.relpath(COVERAGE, L.ROOT)))


def disassemble():
    os.makedirs(L.BUILD, exist_ok=True)
    image = os.path.join(L.BUILD, 'image.bin')
    open(image, 'wb').write(L.memory_image())
    hints = os.path.join(L.BUILD, 'hints.json')
    entries = ENTRIES + table_entries(L.memory_image())
    json.dump({'entries': ['%04X' % a for a, _ in entries]}, open(hints, 'w'))
    out = os.path.join(ASM, 'pyjamarama.asm')
    cmd = [sys.executable, DIS, image, '--lo', '09D4', '--hi', '%04X' % L.PROGRAM[1], '--hints', hints,
           '--machine', 'c64', '-o', out,
           '--title', 'Pyjamarama (C64) – obraz paměti z kazety po rozpletení']
    if os.path.exists(COVERAGE):
        cmd += ['--coverage', COVERAGE]
    r = subprocess.run(cmd, stderr=subprocess.PIPE, text=True)
    print(r.stderr.strip())
    print('-> %s' % os.path.relpath(out, L.ROOT))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--coverage', action='store_true')
    ap.add_argument('--seconds', type=float, default=900)
    a = ap.parse_args()
    if a.coverage:
        coverage(a.seconds)
    disassemble()


if __name__ == '__main__':
    main()
