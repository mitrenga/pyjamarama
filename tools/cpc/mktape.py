#!/usr/bin/env python3
"""Z kazety CPC a ze záznamů nahrávání udělá podklady pro LOAD TAPE:
`data/cpc/tape.json`.

    ./tools/cpc/traceloading.py && ./tools/cpc/mktape.py [--dir data/cpc]

Co LOAD TAPE verze CPC potřebuje (`sources/docs/cpc/tape_layout.md`):

- `loader`, `program`: čísla zavaděče originálu `$100E` **z operandů jeho
  kódu**, jak je má stroj při čtení prvního bloku (kód úvodní obrazovky)
  a druhého bloku (program – operandy přepsal kód úvodní obrazovky), a úroveň
  linky kazety při vstupu
- `tape.screen`, `tape.program`: jak blok vypadá na pásce – co na ní dobíhá
  před mezerou (`before`: šířka a počet; první je zbytek pulzu, ve kterém
  zavaděč zapnul motor), mezera, počet
  a šířka pulzů pilotu, dva pulzy synchronizace, šířka pulzu nuly
  a jedničky, počet datových pulzů a kolik z nich patří jedničkám; šířky
  jsou v 1/7 µs. **Bajty bloků v datech nejsou** – remake místo nich hraje
  šum se stejným podílem jedniček. `us` jsou okamžiky zavaděče od vstupu
- `firmware`: co stroj píše po zapnutí a co firmware při čtení kazety –
  **přečtené z obrazovky stroje v simulátoru** znakovou sadou z ROM (zprávy
  kazety jsou v ROM složené ze slov, v jednom kuse tam nejsou); barvy per
  a rámečku po zapnutí
- `basic`: program `PYJ` z kazety rozložený na příkazy
- `file`: jméno a číslo bloku prvního souboru
- `us`: okamžiky celého nahrání v simulátoru od zapnutí stroje

CPC kazetu do reproduktoru nepřehrává a zavaděč originálu do rámečku nic
nekreslí: nahrávání je němé a bez pruhů.
"""
import argparse, base64, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402

LOADING = os.path.join(L.BUILD, 'loading')
FONT = 0x3800                   # znaková sada v dolní ROM, 256 znaků po 8 bajtech
TOKENS = {0xAA: 'MEMORY', 0xBB: 'PEN', 0x82: 'BORDER', 0xA2: 'INK', 0xAD: 'MODE',
          0xA9: 'LOCATE', 0xBF: 'PRINT', 0xA8: 'LOAD', 0x83: 'CALL'}
# znaky sady CPC mimo ASCII, které se na obrazovce objeví
CHARS = {0xA4: '©'}


def statements(code):
    """Řádek tokenizovaného BASICu → čísla řádků a příkazy `[jméno, parametry…]`."""
    out, at = [], 0
    while True:
        size = code[at] | code[at + 1] << 8
        if size == 0:
            break
        line, end = at + 4, at + size - 1
        if code[end] != 0:
            raise SystemExit('řádek BASICu nekončí nulou')
        cur = None
        while line < end:
            b = code[line]
            line += 1
            if b in TOKENS:
                cur = [TOKENS[b]]
                out.append(cur)
            elif b in (0x20, 0x2C):
                pass
            elif b == 0x01:
                cur = None
            elif 0x0E <= b <= 0x17:
                cur.append(b - 0x0E)
            elif b == 0x19:
                cur.append(code[line])
                line += 1
            elif b in (0x1A, 0x1C):
                cur.append(code[line] | code[line + 1] << 8)
                line += 2
            elif b == 0x22:
                close = code.index(0x22, line)
                cur.append(code[line:close].decode('ascii'))
                line = close + 1
            else:
                raise SystemExit('neznámý bajt BASICu $%02X' % b)
        at += size
    return out


def glyphs():
    rom = L.rom()
    return {bytes(rom[FONT + 8 * c:FONT + 8 * c + 8]): c for c in range(255, 31, -1)}


def rows(shot, font):
    """Text obrazovky režimu 1 (40 × 25) podle znakové sady ROM; kurzor je `None`."""
    video = base64.b64decode(shot['video'])
    out, cursor = [], None
    for row in range(25):
        text = ''
        for column in range(40):
            glyph = bytearray(8)
            for line in range(8):
                at = line * 0x800 + row * 80 + column * 2
                for k in range(2):
                    b = video[at + k]
                    # režim 1: čtyři body v bajtu, pero 1 má jen horní půlbajt
                    if b & 0x0F:
                        raise SystemExit('na obrazovce je jiné pero než 0 a 1')
                    glyph[line] |= (b >> 4) << (4 - 4 * k)
            glyph = bytes(glyph)
            if glyph == b'\xff' * 8:
                cursor = [column, row]
                text += ' '
            elif glyph not in font:
                raise SystemExit('znak na řádku %d sloupci %d není v ROM' % (row, column))
            else:
                c = font[glyph]
                text += CHARS.get(c, chr(c))
        out.append(text.rstrip())
    return out, cursor


def shape(record, count):
    """Tvar bloku na pásce ze šířek pulzů, které zavaděč dostal."""
    p = record['widths']
    # mezera před blokem je nejdelší pulz začátku; před ní dobíhá předchozí soubor
    gap = p.index(max(p[:200]))
    before, pilot = [], p[gap + 1]
    for w in p[:gap]:
        if before and before[-1][0] == w:
            before[-1][1] += 1
        else:
            before.append([w, 1])
    n = gap + 1
    while p[n] == pilot:
        n += 1
    data = p[n + 2:n + 2 + 16 * (count + 2)]
    widths = sorted(set(data))
    if len(widths) != 2 or len(data) != 16 * (count + 2):
        raise SystemExit('data bloku: %d šířek pulzu, %d pulzů' % (len(widths), len(data)))
    return {'before': before, 'gap': p[gap], 'pilotPulses': n - gap - 1, 'pilotWidth': pilot,
            'sync1': p[n], 'sync2': p[n + 1],
            'dataPulses': len(data), 'zeroWidth': widths[0], 'oneWidth': widths[1],
            'onePulses': sum(1 for w in data if w == widths[1]),
            'us': {'motor': record['motorUs'], 'pilot': record['marks']['pilot'],
                   'data': record['marks']['data'], 'end': record['endUs']}}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    record = {k: json.load(open(os.path.join(LOADING, k + '.json'))) for k in ('screen', 'program')}
    out = {'note': 'kazeta CPC: zavaděč originálu, tvar bloků, firmware a BASIC (tools/cpc/mktape.py)'}
    tape = {}
    for name, kind in (('loader', 'screen'), ('program', 'program')):
        out[name] = dict(record[kind]['params'], level=record[kind]['level'])
        tape[kind] = shape(record[kind], record[kind]['params']['count'])
    out['tape'] = tape

    files = L.firmware_files()
    header, code = files[0]
    basic = statements(code)
    out['basic'] = basic
    out['file'] = {'name': header['name'], 'block': header['block']}

    screens = json.load(open(os.path.join(LOADING, 'screens.json')))
    shots = screens['shots']
    font = glyphs()
    keys = [k[0] for k in screens['keys'] if k[1] == 'press']
    # stroj po zapnutí: poslední obraz před `RUN"`
    ready = [s for s in shots if s['us'] <= keys[0]][-1]
    text, cursor = rows(ready, font)
    banner = text[:cursor[1]]
    # po `RUN"`: výzva; po klávese a hlavičce souboru: `Loading PYJ block 1`
    prompt = [s for s in shots if s['us'] <= keys[1]][-1]
    text, cursor = rows(prompt, font)
    command, press = text[len(banner)], text[len(banner) + 1]
    found = [s for s in shots if s['motor'] and s['us'] < screens['loaders'][0] and s['mode'] == 1
             and s['border'] == ready['border']][-1]
    text, none = rows(found, font)
    loading = text[len(banner) + 2]
    name = '%s block %d' % (header['name'], header['block'])
    if not loading.endswith(' ' + name) or none is not None:
        raise SystemExit('firmware nepíše jméno a blok souboru: %r' % loading)
    out['firmware'] = {'mode': ready['mode'], 'border': ready['border'], 'inks': ready['inks'][:14],
                       # pera 14 a 15 po zapnutí blikají: dvojice barev
                       'flashing': sorted({(s['inks'][14], s['inks'][15]) for s in shots
                                           if s['us'] <= keys[0] and s['inks'][1] != s['inks'][0]}),
                       'banner': banner, 'command': command, 'pressPlay': press,
                       'loading': loading[:-len(name)]}
    first = lambda test: next(s['us'] for s in shots if test(s))                 # noqa: E731
    out['us'] = {'ready': first(lambda s: s['us'] > 500000 and rows(s, font)[1] is not None),
                 'command': keys[0], 'key': keys[1], 'found': found['us'],
                 'basic': first(lambda s: s['us'] > found['us'] and s['border'] != ready['border']),
                 'entry': screens['entries'][0], 'screenLoader': screens['loaders'][0],
                 'screen': screens['entries'][1], 'programLoader': screens['loaders'][1],
                 'start': screens['entries'][2], 'frame': 19968}
    os.makedirs(args.dir, exist_ok=True)
    path = os.path.join(args.dir, 'tape.json')
    with open(path, 'w') as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    for kind in ('screen', 'program'):
        t = tape[kind]
        print('%s: pilot %d × %d, synchronizace %d + %d, data %d pulzů (%d jedniček), konec %.2f s'
              % (kind, t['pilotPulses'], t['pilotWidth'], t['sync1'], t['sync2'], t['dataPulses'],
                 t['onePulses'], t['us']['end'] / 1e6))
    print('BASIC: %s' % ' : '.join(' '.join(str(x) for x in s) for s in basic))
    print('firmware: %r' % out['firmware'])
    print('-> %s' % os.path.relpath(path, L.ROOT))


if __name__ == '__main__':
    main()
