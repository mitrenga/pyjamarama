#!/usr/bin/env python3
"""Obrazovky originálu CPC mimo hru v simulátoru → `build/cpc/screen/`.

    ./tools/cpc/tracescreen.py

- **`title`**: titulka programu – od vstupu `$2000` (rozbalení tabulky,
  obálky zvuku, `$2057`: režim 0, rámeček, 16 per) přes `$34E2` (dvě pera,
  mazání `$3142`, seznam `$3C5D` rutinou `$3A1A`) po čekání na klávesu
  `$34FE`: videopaměť, pera, rámeček, režim
- **`loading`**: obrazovka při nahrávání – kód prvního bloku kazety na
  `$2000` (seznam `$2710`) od vstupu po druhé spuštění zavaděče `$100E`;
  kreslí do obrazovky, kterou nechal BASIC (`MODE 0`, jeho pera)

`reads.json`: adresy, které kreslení četlo dřív, než je zapsalo (bez
instrukcí) – vstup `tools/cpc/dumpscreen.py`.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

OUT = os.path.join(S.L.BUILD, 'screen')
TITLE, TITLE_WAIT, LOADER = 0x34E2, 0x34FE, 0x100E
BLOCK = (0x2000, 0x2872)


def shot(m):
    f = cpcemu.HARDWARE_TO_FIRMWARE
    return {'video': S.b64(m.video()), 'mode': m.mode, 'inks': [f[i] for i in m.inks[:16]],
            'border': f[m.inks[16]]}


def executed_bytes(m, pcs):
    """Bajty instrukcí provedených na adresách `pcs`."""
    out = set()
    for a in pcs:
        line = S.L.disassemble(m.mem.ram, a, a + 1)[0]
        out.update(range(a, a + len(line.split()[1]) // 2))
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    out, reads = {}, {}

    m = S.machine('start')
    m.run(stop={TITLE}, limit_us=10_000_000)
    start = shot(m)
    low = set(m.mem.written)
    m.clear()
    m.run(stop={TITLE_WAIT}, limit_us=10_000_000)
    out['title'] = dict(shot(m), before=start,
                        firmware=[[S.FIRMWARE[f[1]], f[2], f[3], f[4]] for f in m.firmware])
    reads['title'] = sorted(m.data_reads())
    lowreads = sorted(a for a in m.mem.reads if S.LOW[0] <= a < S.LOW[1])
    if lowreads:
        raise SystemExit('titulka čte rozbalenou tabulku: $%04X…' % lowreads[0])

    m = S.machine('screen')
    m.pcs = set()
    before = shot(m)
    m.run(stop={LOADER}, limit_us=10_000_000)
    code = executed_bytes(m, [a for a in m.pcs if BLOCK[0] <= a < BLOCK[1]])
    out['loading'] = dict(shot(m), before=before,
                          writes=[[a, m.mem.ram[a]] for a in sorted(m.mem.written) if a < S.SCREEN])
    reads['loading'] = sorted(a for a in m.mem.reads - code if BLOCK[0] <= a < BLOCK[1])
    reads['loadingCode'] = sorted(code)

    json.dump(out, open(os.path.join(OUT, 'screens.json'), 'w'))
    json.dump(reads, open(os.path.join(OUT, 'reads.json'), 'w'))
    for name in ('title', 'loading'):
        print('%-8s %d čtených adres: %s' % (name, len(reads[name]), ' '.join(
            '$%04X-$%04X' % (a, b - 1) for a, b in S.segments(reads[name]))))
    print('loading zapsal: %s' % ' '.join('$%04X=%02X' % (a, v) for a, v in out['loading']['writes']))


if __name__ == '__main__':
    main()
