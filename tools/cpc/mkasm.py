#!/usr/bin/env python3
"""Pokrytí kódu a disassembly verze CPC → `sources/asm/cpc/`.

    tools/cpc/mkasm.py --coverage [--seconds N]   # skriptované běhy → coverage.txt
    tools/cpc/mkasm.py                            # disassembly z pokrytí a vstupů

`--coverage` přehraje skripty z `playtrace.SCRIPTS` v simulátoru (souběžně)
a sjednotí adresy instrukcí provedených **v RAM** (firmware se nepočítá) do
`sources/asm/cpc/coverage.txt`. Bez přepínače udělá disassembly Z80
(SkoolKit) nad obrazem paměti z kazety: od každé provedené instrukce, od
vstupů `ENTRIES` a od položek tabulek nepřímých skoků jde **statickým
průchodem** po `CALL` / `JP` / `JR` / `DJNZ` dál, takže zachytí i větve,
které běhy neprovedly. Co nedosáhne, zůstane jako data (`DEFB`).

Výstup `pyjamarama.asm` (řádek `$ADRESA  bajty  instrukce`, `*` = provedeno
v bězích) čte `simlib.code_bytes()`.
"""
import argparse, multiprocessing, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402

ASM = os.path.join(L.ROOT, 'sources', 'asm', 'cpc')
COVERAGE = os.path.join(ASM, 'coverage.txt')
OUT = os.path.join(ASM, 'pyjamarama.asm')

# (adresa, co) – vstupy přečtené z kódu
ENTRIES = [
    (0x2000, 'start programu'),
    (0x33D0, 'start hry'),
    (0x34E2, 'úvod a ukázková hra'),
]

# tabulky adres rutin, na které se skáče nepřímo: (adresa, počet slov, co)
JUMP_TABLES = [
    (0x2101, 10, 'podmínka skriptu místnosti'),
    (0x2115, 21, 'akce skriptu místnosti'),
    (0x452C, 38, 'rutina místnosti'),
]


def table_entries(image):
    out = []
    for address, count, what in JUMP_TABLES:
        for n in range(count):
            out.append((image[address + 2 * n] | image[address + 2 * n + 1] << 8, '%s %d' % (what, n)))
    return out


def one(args):
    name, seconds = args
    import playtrace as P
    m = P.play(P.SCRIPTS[name], seconds)
    return name, sorted(a for a in m.pcs if a < 0xA8A0)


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
        f.write('# adresy instrukcí provedených v RAM ve skriptovaných bězích (%d s stroje každý):\n# %s\n'
                % (seconds, ', '.join('%s %d' % kv for kv in sorted(per.items()))))
        f.write('\n'.join('%04X' % a for a in sorted(cov)) + '\n')
    print('%d instrukcí -> %s' % (len(cov), os.path.relpath(COVERAGE, L.ROOT)))


def read_coverage():
    if not os.path.exists(COVERAGE):
        return set()
    return {int(line, 16) for line in open(COVERAGE) if not line.startswith('#') and line.strip()}


def decoder(image):
    import types
    L.ZX.skoolkit_path()
    from skoolkit.disassembler import Disassembler

    class Instr:
        def __init__(self, address, operation, data):
            self.address, self.operation, self.bytes = address, operation, data
            self.variant = 0

    cfg = types.SimpleNamespace(asm_hex=True, asm_lower=False, defb_size=8, defm_size=66,
                                defw_size=1, handle_rst=False, imaker=Instr, opcodes='', wrap=False)
    d = Disassembler(list(image), cfg)

    def decode(a):
        i = d.disassemble(a, min(a + 4, 0x10000), 'h')[0]
        return i.operation, len(i.bytes)
    return decode


TARGET = re.compile(r'^(?:CALL|JP|JR|DJNZ) (?:[A-Z]+,)?\$([0-9A-F]{4})$')


def closure(image, starts, lo, hi):
    """Statický průchod: {adresa instrukce: (text, délka)}."""
    decode = decoder(image)
    code, todo = {}, list(starts)
    while todo:
        a = todo.pop()
        while lo <= a < hi and a not in code:
            text, length = decode(a)
            code[a] = (text, length)
            m = TARGET.match(text)
            if m:
                todo.append(int(m.group(1), 16))
            if text in ('RET', 'RETI', 'RETN', 'JP (HL)', 'JP (IX)', 'JP (IY)') \
                    or (text.startswith(('JP ', 'JR ')) and ',' not in text):
                break
            a += length
    return code


def disassemble():
    image = L.memory_image('start')
    cov = read_coverage()
    lo, hi = L.PROGRAM
    entries = ENTRIES + table_entries(image)
    code = closure(image, [a for a, _ in entries] + sorted(cov), lo, hi)
    # instrukce, které se překrývají s dřív nalezenými, jsou chyba průchodu: hlásit
    taken, overlaps = {}, 0
    for a in sorted(code):
        for k in range(code[a][1]):
            if a + k in taken and taken[a + k] != a:
                overlaps += 1
            taken[a + k] = a
    notes = dict(entries)
    os.makedirs(ASM, exist_ok=True)
    with open(OUT, 'w') as f:
        f.write('; Pyjamarama (Amstrad CPC) – obraz paměti z kazety, program $%04X-$%04X\n' % (lo, hi - 1))
        f.write('; tools/cpc/mkasm.py: * = provedeno ve skriptovaných bězích; ostatní kód statickým průchodem\n\n')
        a = lo
        while a < hi:
            if a in code and taken.get(a) == a:
                text, length = code[a]
                if a in notes:
                    f.write('\n; %s\n' % notes[a])
                f.write('$%04X  %-10s %s%s\n' % (a, bytes(image[a:a + length]).hex(), text,
                                                 '   ; *' if a in cov else ''))
                a += length
            else:
                b = a
                while b < hi and not (b in code and taken.get(b) == b) and b - a < 16:
                    b += 1
                f.write('$%04X  %-10s DEFB %s\n' % (a, '', ','.join('$%02X' % v for v in image[a:b])))
                a = b
    n = sum(v[1] for v in code.values())
    print('kód %d B z %d B, %d instrukcí (%d provedených), překryvů %d -> %s'
          % (n, hi - lo, len(code), len(cov & set(code)), overlaps, os.path.relpath(OUT, L.ROOT)))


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
