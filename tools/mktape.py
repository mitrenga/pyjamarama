#!/usr/bin/env python3
"""Z kazety udělá podklady pro LOAD TAPE verze ZX: `data/zx/tape.json`
a `data/zx/loading.json`.

    ./tools/mktape.py [--dir data/zx]

**`tape.json`** – čtyři znějící bloky v pořadí kazety
(`sources/docs/tape_layout.md`) a u každého, **jak zní**: hlavička a BASIC
jsou standardní (TZX `$10`, časování ROM: pilot 2168 T, synchronizace
667 / 735 T, bity 855 / 1710 T), obrázek a program jsou turbo bloky (TZX
`$11`, časování z bloku: bity 595 / 1190 T). Bajty nese jen **hlavička**
(19 B s flagem a součtem). BASIC a program v datech nejsou – hrají se jako
šum v časování bloku; `durationMs` je přitom z bajtů kazety, jak zní.
Za každým turbo blokem má kazeta 32 „dummy“ pulzů (`after`); remake je
nehraje.

**`loading.json`** – co LOAD TAPE kreslí:

- `screen`: turbo blok obrázku tak, jak leží na pásce (flag, 6912 B obrázku,
  bajt součtu zavaděče, parita), base64 – zvuk bloku jsou právě tyhle bajty
  a obrázek z nich přibývá ve videopaměti bajt po bajtu
- `address`, `length`: kam a kolik zavaděč čte (z operandů jeho kódu)
- `basic`: co řádek 10 udělá s obrazovkou, **odečtené z něj**: `BORDER` /
  `PAPER` / `INK`, `CLS`, `PRINT AT r,c;"text"`
- `border`: barvy pruhů zavaděče při pilotu a při datech, z jeho kódu
"""
import argparse, base64, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L                                                # noqa: E402
import tapinfo                                                    # noqa: E402

ROM = {'pilot': 2168, 'sync': [667, 735], 'zero': 855, 'one': 1710}
ROM_PILOT_PULSES = {0x00: 8063, 0xFF: 3223}   # podle flagu: hlavička / data


def sounding():
    """Znějící bloky kazety (`$10`, `$11`) a co za každým následuje do dalšího
    (pulzy `$13` ve smyčce `$24`, pauza `$20`)."""
    out = []
    loop = 1
    for blk in L.tzx_all_blocks():
        if blk['id'] in (0x10, 0x11):
            out.append({'blk': blk, 'pulses': [], 'pause': blk['pause']})
        elif blk['id'] == 0x24:
            loop = blk['count']
        elif blk['id'] == 0x13 and out:
            out[-1]['pulses'] += list(blk['pulses']) * loop
        elif blk['id'] == 0x25:
            loop = 1
        elif blk['id'] == 0x20 and out:
            out[-1]['pause'] += blk['pause']
    return out


def tape():
    blocks = []
    for n, item in enumerate(sounding(), 1):
        blk = item['blk']
        data = bytes(blk['raw'])
        if not blk['ok']:
            raise SystemExit('blok %d: nesedi parita' % n)
        if blk['id'] == 0x10:
            t = dict(ROM, pilotPulses=ROM_PILOT_PULSES[blk['flag']])
        else:
            tm = blk['timing']
            if tm['lastBits'] != 8:
                raise SystemExit('blok %d: posledni bajt neni cely' % n)
            t = {'pilot': tm['pilot'], 'pilotPulses': tm['pilotPulses'],
                 'sync': [tm['sync1'], tm['sync2']], 'zero': tm['zero'], 'one': tm['one']}
        out = {'block': n, 'turbo': blk['id'] == 0x11, 'flag': blk['flag'], 'length': len(data),
               'pauseMs': item['pause'], 'pilot': t['pilot'], 'pilotPulses': t['pilotPulses'],
               'sync': t['sync'], 'zero': t['zero'], 'one': t['one']}
        if item['pulses']:
            out['after'] = item['pulses']
        if blk['header']:
            h = blk['header']
            # ★ the only bytes of the tape in this file: the header
            out.update({'header': True, 'type': h['typeName'], 'name': h['name'],
                        'dataLength': h['length'], 'param1': h['param1'], 'bytes': data.hex()})
        ones = sum(bin(b).count('1') for b in data)
        tstates = (out['pilot'] * out['pilotPulses'] + sum(out['sync'])
                   + 2 * (ones * out['one'] + (8 * len(data) - ones) * out['zero']) + 945)
        out['durationMs'] = round(tstates / 3500)
        blocks.append(out)
    if [b['turbo'] for b in blocks] != [False, False, True, True]:
        raise SystemExit('cekam hlavicku, BASIC a dva turbo bloky')
    return {'blocks': blocks}


def basic():
    """Co řádek 10 dělá s obrazovkou – z jeho textu, ne z hlavy."""
    lines = {num: tapinfo.listing(body)
             for num, _, body, _ in L.basic_lines(L.basic_block(), L.basic_header()['param2'])}
    text = lines[10]
    value = lambda m: int(m.group(1))                              # noqa: E731

    def one(pattern):
        m = re.search(pattern, text)
        if not m:
            raise SystemExit('BASIC: nenasel jsem %r v %r' % (pattern, text))
        return m

    num = r'[\d.]*\{=(\d+)\}'
    out = {'border': value(one(r'BORDER\s+' + num)),
           'paper': value(one(r'PAPER\s+' + num)),
           'ink': value(one(r'INK\s+' + num)),
           'bright': value(one(r'BRIGHT\s+' + num)),
           'flash': value(one(r'FLASH\s+' + num))}
    one(r'FLASH[^:]*:\s*CLS\s*:\s*PRINT')
    m = one(r'PRINT\s+AT\s+' + num + ',' + num + r';"([^"]*)"')
    out['print'] = {'row': int(m.group(1)), 'col': int(m.group(2)), 'text': m.group(3)}
    return out


def border(code):
    """★ Barvy pruhů zavaděče z jeho kódu. Hledání okraje (`LD-EDGE-1`) dává
    na port `C AND 7 OR 8` a `C` po každé hraně neguje; při pilotu je v `C`
    barva `$02` (`OR $02`), po synchronizaci `XOR $02` – tedy `$00`."""
    code = bytes(code)
    i = code.find(bytes([0xE6, 0x20, 0xF6]))            # AND $20 : OR n : LD C,A
    if i < 0 or code[i + 4] != 0x4F:
        raise SystemExit('zavadec: nenasel jsem barvu pilotu')
    pilot = code[i + 3] & 7
    j = code.find(bytes([0x79, 0xEE]))                  # LD A,C : XOR n : LD C,A
    if j < 0 or code[j + 3] != 0x4F:
        raise SystemExit('zavadec: nenasel jsem barvu dat')
    data = (pilot ^ code[j + 2]) & 7
    return {'pilot': [pilot, pilot ^ 7], 'data': [data, data ^ 7]}


def loading():
    ld = L.loader()
    raw = None
    for item in sounding():
        if item['blk']['id'] == 0x11:
            raw = bytes(item['blk']['raw'])
            break
    picture = L.loading_screen()
    if raw[1:6913] != bytes(picture) or len(raw) != ld['screen']['length'] + 2:
        raise SystemExit('turbo blok obrazku neodpovida zavadeci')
    return {'screen': base64.b64encode(raw).decode('ascii'),
            'address': ld['screen']['address'], 'length': ld['screen']['length'],
            'basic': basic(), 'border': border(ld['code'])}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=os.path.join(L.ROOT, 'data', 'zx'))
    args = ap.parse_args()
    os.makedirs(args.dir, exist_ok=True)

    result = tape()
    dst = os.path.join(args.dir, 'tape.json')
    with open(dst, 'w') as f:
        json.dump(result, f, indent=1)
        f.write('\n')
    for b in result['blocks']:
        print('%d  %-10s %6d B  pilot %4d×%d T  bity %d/%d T  %6d ms  pauza %d ms%s'
              % (b['block'], (b.get('name') or '').strip() or '-', b['length'],
                 b['pilotPulses'], b['pilot'], b['zero'], b['one'], b['durationMs'], b['pauseMs'],
                 '  (bajty v datech)' if 'bytes' in b else ''))
    print('-> %s' % dst)

    result = loading()
    dst = os.path.join(args.dir, 'loading.json')
    with open(dst, 'w') as f:
        json.dump(result, f, indent=1)
        f.write('\n')
    print('obrazek %d B na $%04X, BASIC %r, border %r'
          % (result['length'], result['address'], result['basic'], result['border']))
    print('-> %s' % dst)


if __name__ == '__main__':
    main()
