#!/usr/bin/env python3
"""Turbo zavaděč originálu C64 v simulátoru → `build/c64/loading/*.json`.

    ./tools/c64/traceloading.py

Zavaděč `$080D` ze souboru KERNAL běží v simulátoru 6502 a páska mu chodí
**pulz po pulzu** (`simlib.Machine.play_tape`: hrana nastaví příznak FLAG
v `$DC0D`). Zaznamená se každý zápis do `$D020` (zavaděč dělá `INC $D020`
na každém pulzu – pruhy přes celou zhasnutou obrazovku) s cyklem, kdy
instrukce začala, okamžiky fází a bajty, které zavaděč uložil:

- `tape`: celý turbo blok kazety – pilot, synchronizace, 41 260 bajtů,
  součet, skok na `$09F7`
- `badsum`: jeden datový pulz obrácený → součet nesedí → `$08AC`
- `timeout`: v datech chybí pulz → počitadlo Y přeteče → `$08AC`
- `falsesync`: krátký pulz v pilotu po 240 dlouhých → data začnou dřív
- `shortpilot`: krátký pulz mezi prvními 240 → počítání 240 dlouhých znovu
- `edges`: umělá páska se šířkami kolem prahů všech tří smyček a s pulzy
  kratšími než obrátka smyčky (jedno čtení příznaku vezme dvě hrany)

Čas je v cyklech od vstupu `$080D`; první hrana přijde v cyklu
`FIRST_EDGE` (na stroji přichází kdykoli – motor běží od nahrání souboru
KERNAL). ? Simulátor čte příznak na začátku instrukce `LDA $DC0D`, stroj ve
čtvrtém cyklu; proti VICE to dělá ≈ 6,5 ppm délky bloku
(`sources/docs/c64/tape_layout.md`).
"""
import json, multiprocessing, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L                                             # noqa: E402
import simlib as S                                                # noqa: E402

OUT = os.path.join(L.BUILD, 'loading')
FIRST_EDGE = 20000
FAIL, DONE = 0x08AC, 0x09F7
KINDS = ['tape', 'badsum', 'timeout', 'falsesync', 'shortpilot', 'edges']
MARKS = {0x0847: 'sync', 0x085A: 'data', 0x0885: 'sum'}


def widths(kind):
    q = L.loader_params()
    t = L.turbo_block(params=q)
    p = list(t['pulses'][t['first']:t['after'] + 8])
    data = t['bits'] - t['first']
    if kind == 'badsum':
        i = data + 8 * 20000 + 3
        p[i] = 456 if p[i] > t['threshold'] else 816
    elif kind == 'timeout':
        i = data + 8 * 300 + 5
        p[i:i + 2] = [p[i] + p[i + 1] + 3000]
    elif kind == 'falsesync':
        p[500] = 456
        del p[data + 8 * 2000:]
        p += [4000] * 4
    elif kind == 'shortpilot':
        p[100] = 456
        del p[data + 8 * 2000:]
    elif kind == 'edges':
        # umělá páska kolem prahů všech tří smyček a s pulzy kratšími, než
        # je obrátka smyčky (jedno čtení příznaku pak vezme dvě hrany)
        p = [p[0]] + [1632] * 20
        p += list(range(1400, 1500))            # práh pilotu: 131 obrátek po 11
        p += [1632] * 250
        p += list(range(930, 850, -1))          # práh konce pilotu: 68 obrátek po 13
        p += [456]
        for n in range(48):
            p += [560 + (n * 7 + i * 13) % 90 for i in range(8)]   # práh bitu: 46 obrátek
        p += [5, 6, 700, 3, 9, 4, 800, 20, 30, 456, 816] * 8
        p += [456, 816, 2600, 456] * 8          # 2600: těsně pod přetečením Y? ne – přes
    return q, t, p


def one(kind):
    q, t, p = widths(kind)
    img = bytearray(65536)
    f = q['file']
    img[f['start']:f['start'] + len(f['data'])] = f['data']
    m = S.Machine(image=img, track=False)
    m.cpu.cycles = 0
    m.play_tape(p[1:], FIRST_EDGE)
    marks = {}

    def each(c):
        name = MARKS.get(c.pc)
        if name and name not in marks:
            marks[name] = c.cycles
    m.run(L.LOADER, stop={FAIL, DONE}, limit=10 ** 9, each=each)
    border = [(c, v) for c, r, v in m.vic_log if r == 0x20]
    screen = [(c, v) for c, r, v in m.vic_log if r == 0x11]
    n = q['end'] - q['start']
    out = {'kind': kind, 'firstEdge': FIRST_EDGE, 'widths': p,
           'borderCycles': [c for c, v in border], 'borderValues': [v for c, v in border],
           'd011': screen, 'marks': marks, 'end': m.cpu.pc, 'endCycle': m.cpu.cycles,
           # při chybě se zastaví na `$08AC`, než zavaděč přečtené smaže
           'stored': (m.word(0xFD) - q['start']) if 'sum' not in marks else n,
           'bits': m.peek(0xFB), 'shift': m.peek(0x02),
           'bytes': S.b64(m.peek(q['start'], n)), 'edges': m.edges}
    json.dump(out, open(os.path.join(OUT, kind + '.json'), 'w'))
    return kind, len(p), len(border), marks, hex(m.cpu.pc), m.cpu.cycles


def main():
    os.makedirs(OUT, exist_ok=True)
    with multiprocessing.Pool(6) as pool:
        for r in pool.imap_unordered(one, KINDS):
            print(*r, flush=True)


if __name__ == '__main__':
    main()
