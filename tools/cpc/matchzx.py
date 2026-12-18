#!/usr/bin/env python3
"""Co má verze CPC společného s verzí ZX: rutina ZX ↔ adresa CPC.

    tools/cpc/matchzx.py [--all]

Týž autor, týž procesor: velká část kódu CPC je kód verze ZX přeložený na
jiné adresy. Nástroj vezme každou rutinu disassembly ZX
(`sources/asm/pyjamarama.skool`), z jejích prvních instrukcí udělá vzor –
operační kódy a krátké operandy doslova, **šestnáctibitové operandy
libovolné** (adresy se liší) – a hledá ho v programu CPC. Jednoznačný nález
je dvojice adres.

Výpis: rutina ZX, adresa CPC, kolik instrukcí od začátku sedí (se stejnou
maskou), a u rutin, které má `app/zx/roomRenderer.js`, jejich jméno. `--all`
vypíše i rutiny bez nálezu. Tabulka patří do
`sources/docs/cpc/disasm_notes.md`; nic neměří, je to mapa pro převod.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402
ZX = L.ZX

SKOOL = os.path.join(L.ROOT, 'sources', 'asm', 'pyjamarama.skool')
WORD = re.compile(r'\$([0-9A-F]{4})')


def zx_code():
    """[(adresa, text, je začátek rutiny)] instrukcí ZX."""
    rows = []
    for line in open(SKOOL):
        m = re.match(r'^([ *a-z])\$([0-9A-F]{4}) (.*?)\s*;', line)
        if not m:
            m = re.match(r'^([ *a-z])\$([0-9A-F]{4}) (.*?)\s*$', line)
        if m:
            text = m.group(3).strip()
            rows.append((int(m.group(2), 16), text, m.group(1) == 'c',
                         text.split()[0] in ('DEFB', 'DEFM', 'DEFS', 'DEFW')))
    return rows


def pattern(image, rows, k, count):
    """Vzor `count` instrukcí od řádku `k`: bajty, slova operandů jako `..`."""
    out, n = b'', 0
    while n < count and k + 1 < len(rows):
        a, text, _, is_data = rows[k]
        if is_data:
            break
        length = rows[k + 1][0] - a
        raw = bytes(image[a:a + length])
        words = [int(w, 16) for w in WORD.findall(text)]
        piece, i = b'', 0
        while i < len(raw):
            if i + 1 < len(raw) and (raw[i] | raw[i + 1] << 8) in words and i > 0:
                piece += b'..'
                i += 2
            else:
                piece += re.escape(raw[i:i + 1])
                i += 1
        out += piece
        n += 1
        k += 1
        if text in ('RET', ) or text.startswith('JP ') and ',' not in text:
            break
    return out, n


def match():
    image = ZX.memory_image()
    cpc = bytes(L.memory_image('start'))
    prog = cpc[L.PROGRAM[0]:L.PROGRAM[1]]
    rows = zx_code()
    result = []
    for k, (a, text, is_start, is_data) in enumerate(rows):
        if not is_start or is_data:
            continue
        found, depth = None, 0
        for count in (6, 10, 16, 24, 40):
            pat, n = pattern(image, rows, k, count)
            if n < 3:
                break
            hits = [m.start() for m in re.finditer(pat, prog, re.S)]
            if len(hits) == 1:
                found, depth = L.PROGRAM[0] + hits[0], n
                break
            if not hits:
                break
        if found is not None:
            # jak daleko shoda pokračuje
            for count in (60, 120, 240, 480):
                pat, n = pattern(image, rows, k, count)
                if re.match(pat, prog[found - L.PROGRAM[0]:], re.S):
                    depth = n
                else:
                    break
        result.append((a, found, depth))
    return result


def renderer_methods():
    path = os.path.join(L.ROOT, 'app', 'zx', 'roomRenderer.js')
    out = {}
    for m in re.finditer(r'^  ([a-zA-Z]+?)([0-9A-F]{4})\(', open(path).read(), re.M):
        out[int(m.group(2), 16)] = m.group(1) + m.group(2)
    return out


if __name__ == '__main__':
    names = renderer_methods()
    res = match()
    hit = [r for r in res if r[1] is not None]
    for a, c, depth in res:
        if c is None and '--all' not in sys.argv:
            continue
        print('$%04X  %-6s %3s  %s' % (a, '$%04X' % c if c is not None else '–',
                                        depth or '', names.get(a, '')))
    print('%d rutin ZX, %d s jednoznačným protějškem v programu CPC' % (len(res), len(hit)))
