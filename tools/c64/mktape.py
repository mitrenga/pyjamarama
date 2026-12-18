#!/usr/bin/env python3
"""Z kazety C64 udělá podklady pro LOAD TAPE: `data/c64/tape.json`.

    ./tools/c64/mktape.py [--dir data/c64]

Co LOAD TAPE verze C64 potřebuje (`sources/docs/c64/tape_layout.md`):

- `loader`: čísla turbo zavaděče `$080D` **z operandů jeho kódu** – kam
  ukládá, kolik dlouhých pulzů pilotu chce, výchozí hodnoty počitadla Y
  a s čím je srovnává ve třech smyčkách
- `tape`: jak turbo blok vypadá na pásce – počet a šířka pulzů pilotu,
  šířka krátkého a dlouhého pulzu, počet datových pulzů a kolik z nich je
  dlouhých, mezera před blokem. **Bajty bloku v datech nejsou** – je to
  program; remake místo nich hraje šum se stejným podílem jedniček
- `kernal`: jméno souboru z hlavičky a zprávy, které při nahrávání píše
  KERNAL – přečtené z ROM (`sources/rom`, tabulka `$F0BD`)
- `cycles`: změřené okamžiky nahrání ve VICE (`tools/c64/mksnapshot.py`):
  start zavaděče, první pulz, začátek dat, konec, start programu, úvodní
  obrazovka; a délka rozpletení `$09F7` → `$0A02`

C64 kazetu nepřehrává do reproduktoru: nahrávání je němé.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L                                             # noqa: E402

KERNAL = os.path.join(L.ROOT, 'sources', 'rom', 'kernal.901227-03.bin')
MESSAGES = 0xF0BD
NAMES = {'SEARCHING ': 'searching', 'FOR ': 'for', 'PRESS PLAY ON TAPE': 'pressPlay',
         'LOADING': 'loading', 'FOUND ': 'found', 'OK': 'ok'}


def kernal_messages():
    rom = open(KERNAL, 'rb').read()
    out, cur = {}, ''
    for b in rom[MESSAGES - 0xE000:MESSAGES - 0xE000 + 0x6E]:
        cur += chr(b & 0x7F)
        if b & 0x80:
            text = cur.strip('\r')
            if text in NAMES:
                out[NAMES[text]] = text
            cur = ''
    if len(out) != len(NAMES):
        raise SystemExit('v ROM chybí zprávy: %s' % (set(NAMES.values()) - set(out)))
    return out


def one(values, what):
    values = set(values)
    if len(values) != 1:
        raise SystemExit('%s: čekal jsem jednu šířku, je jich %d' % (what, len(values)))
    return values.pop()


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    q = L.loader_params()
    t = L.turbo_block(params=q)
    m, p = q['memory'], t['pulses']
    loader = {'start': q['start'], 'end': q['end'], 'entry': q['entry'],
              'pilot': q['pilot'], 'pilotY0': m[0x0833], 'pilotY': m[0x0840],
              'syncY0': m[0x0848], 'syncY': m[0x0857],
              'bits': m[0x085B], 'bitY0': m[0x085F], 'bitY': m[0x086B],
              # KERNAL: `$D020` po zapnutí
              'border': 14}
    data = p[t['bits']:t['after']]
    widths = sorted(set(data))
    if len(widths) != 2:
        raise SystemExit('data mají %d šířek pulzu' % len(widths))
    pilot = one(p[t['first'] + 1:t['sync']], 'pilot')
    tail = p[t['after']:-1]
    tape = {'gapCycles': p[t['first']], 'pilotPulses': t['sync'] - t['first'] - 1,
            'pilotWidth': pilot, 'syncWidth': p[t['sync']],
            'shortWidth': widths[0], 'longWidth': widths[1],
            'dataPulses': len(data), 'longPulses': sum(1 for w in data if w == widths[1]),
            'tailPulses': len(tail), 'tailWidth': one(tail, 'pulzy za blokem'),
            'cycles': sum(p[t['first'] + 1:t['after']])}
    stops = json.load(open(os.path.join(L.BUILD, 'vice-load.json')))['stops']
    by = {s['address']: s['cycles'] for s in stops}
    cycles = {'loader': by[0x080D], 'firstPulse': by[0x083C], 'data': by[0x085A],
              'loaded': by[0x09F7], 'start': by[0x0A02], 'title': by[0x509B],
              'unscramble': by[0x0A02] - by[0x09F7], 'perSecond': 985248, 'perLine': 63,
              'lines': 312}
    f = q['file']
    out = {'note': 'kazeta C64: turbo zavaděč, tvar bloku, zprávy KERNAL (tools/c64/mktape.py)',
           'loader': loader, 'tape': tape,
           'kernal': {'name': f['name'], 'start': f['start'], 'end': f['end'],
                      'sys': 'SYS%d' % L.LOADER, 'messages': kernal_messages()},
           'cycles': cycles}
    os.makedirs(args.dir, exist_ok=True)
    path = os.path.join(args.dir, 'tape.json')
    with open(path, 'w') as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    print('pilot %d × %d, data %d pulzů (%d dlouhých), blok %.1f s -> %s'
          % (tape['pilotPulses'], pilot, len(data), tape['longPulses'],
             tape['cycles'] / 985248, os.path.relpath(path, L.ROOT)))


if __name__ == '__main__':
    main()
