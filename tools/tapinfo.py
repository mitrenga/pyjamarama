#!/usr/bin/env python3
"""Co je na kazetě Pyjamarama.

    ./tools/tapinfo.py [--basic] [kazeta.tzx]

Vypíše bloky TZX s časováním a kontrolním součtem; s `--basic` i řádky
BASICu zavaděče. Rozbor je v `sources/docs/tape_layout.md`.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L          # noqa: E402

TOKENS = {0xBE: 'PEEK', 0xF8: 'SAVE', 0xCA: 'LINE', 0xDC: 'BRIGHT', 0xDB: 'FLASH', 0xEA: 'REM', 0xF9: 'RANDOMIZE', 0xC0: 'USR', 0xFD: 'CLEAR', 0xEF: 'LOAD',
          0xAF: 'CODE', 0xF2: 'PAUSE', 0xF4: 'POKE', 0xDA: 'PAPER', 0xD9: 'INK',
          0xE7: 'BORDER', 0xFB: 'CLS', 0xF5: 'PRINT', 0xB0: 'VAL', 0xAA: 'SCREEN$', 0xEB: 'FOR', 0xCC: 'TO', 0xF3: 'NEXT', 0xAC: 'AT'}


def printable(data, minlen=8):
    """Úseky tisknutelného ASCII aspoň `minlen` znaků: (offset, text)."""
    out, s = [], None
    for i, c in enumerate(data + b'\0'):
        if 32 <= c < 127:
            if s is None:
                s = i
        else:
            if s is not None and i - s >= minlen:
                out.append((s, data[s:i].decode('ascii')))
            s = None
    return out


def listing(body):
    """Řádek BASICu čitelně: tokeny slovem, za číslem jeho skutečná hodnota
    z pěti bajtů za `$0E` jako `{=n}` (★ v řádku 2 se liší od vypsané),
    řídicí kódy barev jako `{..}`."""
    out, i = '', 0
    while i < len(body):
        c = body[i]
        if c == 0x0E:
            n = body[i + 1:i + 6]
            if len(n) == 5 and n[0] == 0 and n[4] == 0:           # celé číslo: skutečná hodnota
                out += '{=%d}' % (n[2] | (n[3] << 8))
            i += 6
            continue
        if c in TOKENS:
            out += ' %s ' % TOKENS[c]
        elif 16 <= c <= 21:
            out += '{%02X %02X}' % (c, body[i + 1])
            i += 1
        elif c in (22, 23):
            out += '{%02X %02X %02X}' % (c, body[i + 1], body[i + 2])
            i += 2
        elif 32 <= c < 127:
            out += chr(c)
        elif c == 13:
            pass
        else:
            out += '{%02X}' % c
        i += 1
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--basic', action='store_true')
    ap.add_argument('tape', nargs='?', default=L.TAPE)
    args = ap.parse_args()
    tape = args.tape
    raw = open(tape, 'rb').read(10)
    print('%s: TZX %d.%02d, %d B' % (os.path.basename(tape), raw[8], raw[9],
                                     os.path.getsize(tape)))
    for n, b in enumerate(L.tzx_all_blocks(tape), 1):
        bid = b['id']
        if bid == 0x32:
            print('%d: $32 archivni info %s' % (n, b['info']))
        elif bid in (0x30, 0x21):
            print('%d: $%02X text %r' % (n, bid, b['text']))
        elif bid == 0x12:
            print('%d: $12 ton %d T x %d' % (n, b['pulse'], b['count']))
        elif bid == 0x13:
            print('%d: $13 pulzy %s T' % (n, b['pulses']))
        elif bid == 0x20:
            print('%d: $20 pauza %d ms' % (n, b['pause']))
        elif bid == 0x24:
            print('%d: $24 smycka %dx' % (n, b['count']))
        elif bid in (0x22, 0x25):
            print('%d: $%02X konec' % (n, bid))
        else:
            line = '%d: $%02X  flag $%02X  %6d B  parita %s  pauza %d ms' % (
                n, bid, b['flag'], len(b['raw']), 'OK' if b['ok'] else 'nesedi', b['pause'])
            if b['timing'] and 'pilot' in b['timing']:
                t = b['timing']
                line += '  pilot %d T x %d, sync %d/%d, bity %d/%d T' % (
                    t['pilot'], t['pilotPulses'], t['sync1'], t['sync2'], t['zero'], t['one'])
            print(line)
            if b['header']:
                h = b['header']
                print('     %s: %r  delka %d  param1 %d  param2 %d' % (
                    h['typeName'], h['name'], h['length'], h['param1'], h['param2']))
    if args.basic:
        prog = L.basic_block(tape)
        h = L.basic_header(tape)
        print('\nBASIC na PROG $%04X, %d B, promenne od offsetu %d ($%04X):'
              % (L.PROG, len(prog), h['param2'], L.PROG + h['param2']))
        for num, addr, body, length in L.basic_lines(prog, h['param2']):
            print('  $%04X  %5d (%d B, zapsana delka %d)  %s'
                  % (addr, num, len(body) + 1, length, listing(body)))
    ld = L.loader(tape)
    print('\nzavadec: USR $%04X, presun %d B na $%04X' % (ld['usr'], ld['size'], ld['address']))
    for name in ('screen', 'program'):
        x = ld[name]
        print('  %-8s na $%04X, %5d B (cteni $%04X, soucet $%04X)'
              % (name, x['address'], x['length'], x['load'], x['sum']))
    print('  skok na $%04X' % ld['entry'])
    y = L.layout(tape)['unscramble']
    for v in y['layers']:
        print('  vrstva %-6s $%04X-$%04X (%d B)' % (v['kind'], v['address'],
                                                   v['address'] + v['length'] - 1, v['length']))
    print('  start programu $%04X' % y['start'])


if __name__ == '__main__':
    main()
