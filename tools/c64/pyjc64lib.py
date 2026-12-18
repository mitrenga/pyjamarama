#!/usr/bin/env python3
"""Společné čtení kazety a obrazu paměti hry Pyjamarama pro Commodore 64.

Jedno místo, kde je napsané, co je na kazetě verze C64, jak se z ní skládá
obraz paměti a kde v paměti co leží (obdoba `tools/pyjlib.py` verze ZX).

Kazeta (`sources/docs/c64/tape_layout.md`):

1. **soubor KERNAL** `PYJAMARAMA`, `$0801`–`$08C8`: řádek BASICu
   `10 SYS2061` a za ním zavaděč `$080D`–`$08C8`,
2. **jeden turbo blok** – 1 024 pulzů pilotu, pak 41 260 bajtů na
   `$09D4`–`$AAFF`, bit = jeden pulz měřený smyčkou (krátký 0, dlouhý 1),
   nejnižší bit první; poslední bajt doplňuje součet všech bajtů na nulu.

Program `$0A02`–`$AAFF` je na pásce **zamíchaný**: XOR klíčem, který začíná
`$AE` a s každým bajtem roste o 1 (rutina `$09D4`, sama nezamíchaná, volaná
ze vstupu `$09F7`). Všechna čísla se čtou **z operandů zavaděče a rutiny**,
ne z konstant tady – jiná kazeta s jiným zavaděčem neprojde potichu.
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
RETRO = os.path.normpath(os.path.join(ROOT, '..', 'svision', 'tools', 'retro'))
sys.path.insert(0, RETRO)
sys.path.insert(0, os.path.join(RETRO, 'c64'))
from c64tape import pulses, kernal_files   # noqa: E402

TAPES = os.path.join(ROOT, 'sources', 'tape')
# ★ předloha C64 (návrh, potvrdí operátor): anglický originál, záznam pásky
TAPE = os.path.join(TAPES, 'Pyjamarama! (1984)(Mikro-Gen)[a].tap')
# svědci: crack s trainerem a italské vydání Jackson (obojí T64 v archivu)
CRACK_ZIP = os.path.join(TAPES, 'Pyjamarama_C64_EN.zip')
ITALIAN_ZIP = os.path.join(TAPES, 'PYJAMAR2_24091_01.zip')
BUILD = os.path.join(ROOT, 'build', 'c64')
DATA = os.path.join(ROOT, 'data', 'c64')

LOADER = 0x080D          # SYS 2061
PROGRAM = (0x0A02, 0xAB00)   # program po rozpletení; `ENTRY` je jeho první bajt
ENTRY = 0x0A02


class TapeError(Exception):
    pass


def _expect(mem, addr, pattern, what):
    """Bajty na adrese musí být `pattern` (None = operand, vrátí se)."""
    out = []
    for i, p in enumerate(pattern):
        b = mem[addr + i]
        if p is None:
            out.append(b)
        elif b != p:
            raise TapeError('%s: na $%04X je $%02X, čekal jsem $%02X'
                            % (what, addr + i, b, p))
    return out


def loader_file(path=TAPE):
    """Soubor KERNAL se zavaděčem: slovník z `c64tape.kernal_files`."""
    files = kernal_files(pulses(path))
    if len(files) != 1:
        raise TapeError('čekal jsem jeden soubor KERNAL, je jich %d' % len(files))
    f = files[0]
    if not (f['ok'] and f['data_ok'] and f['same'] and f['data_same']):
        raise TapeError('soubor KERNAL: nesedí součet nebo kopie')
    return f


def loader_params(f=None):
    """Co zavaděč `$080D` dělá, přečtené z jeho operandů:

    start, end   kam jdou bajty turbo bloku (`$FD/$FE` ← start, konec = stránka)
    pilot        kolik dlouhých pulzů pilotu chce za sebou (`$FB`)
    pilot_y      od kolika kroků smyčky je pulz pilotní (CPY)
    sync_y       pod kolik kroků je pulz konec pilotu
    bit_y        od kolika kroků je bit 1
    y0           výchozí hodnoty počitadla Y ve třech smyčkách
    entry        kam skočí po dobrém součtu
    """
    f = f or loader_file()
    m = bytearray(65536)
    m[f['start']:f['start'] + len(f['data'])] = f['data']
    # 10 SYS2061
    if bytes(m[0x0805:0x080A]) != b'\x9e2061':
        raise TapeError('BASIC není 10 SYS2061')
    lo, = _expect(m, 0x081E, [0xA9, None, 0x85, 0xFD], 'LDA #lo: STA $FD')
    hi, = _expect(m, 0x0822, [0xA9, None, 0x85, 0xFE], 'LDA #hi: STA $FE')
    pilot, = _expect(m, 0x082E, [0xA9, None, 0x85, 0xFB], 'LDA #pilot: STA $FB')
    y_pilot, = _expect(m, 0x0832, [0xA0, None, 0xC8], 'LDY #: INY')
    pilot_y, = _expect(m, 0x083F, [0xC0, None, 0x90], 'CPY #: BCC')
    y_sync, = _expect(m, 0x0847, [0xA0, None, 0xC8], 'LDY #: INY')
    sync_y, = _expect(m, 0x0856, [0xC0, None, 0xB0], 'CPY #: BCS')
    bits, = _expect(m, 0x085A, [0xA9, None, 0x85, 0xFB], 'LDA #8: STA $FB')
    y_bit, = _expect(m, 0x085E, [0xA0, None, 0xC8], 'LDY #: INY')
    bit_y, = _expect(m, 0x086A, [0xC0, None, 0x66, 0x02], 'CPY #: ROR $02')
    end_hi, = _expect(m, 0x087F, [0xA5, 0xFE, 0xC9, None, 0xD0], 'LDA $FE: CMP #: BNE')
    _expect(m, 0x0896, [0x18, 0x61, 0xFD], 'CLC: ADC ($FD,X)')
    e_lo, e_hi = _expect(m, 0x08A5, [0xC9, 0x00, 0xD0, 0x03, 0x4C, None, None], 'CMP #0: BNE: JMP')
    if bits != 8:
        raise TapeError('bajt nemá 8 bitů')
    # jeden krok měřicí smyčky: INY, BEQ, LDA $DC0D, AND #$10, BEQ = 13 cyklů
    # (pilotní smyčka nemá BEQ přetečení: 11 cyklů)
    return dict(start=lo | hi << 8, end=end_hi << 8, pilot=pilot,
                pilot_y=pilot_y - y_pilot, sync_y=sync_y - y_sync, bit_y=bit_y - y_bit,
                loop=13, pilot_loop=11, entry=e_lo | e_hi << 8, memory=m,
                file=f)


def turbo_block(path=TAPE, params=None):
    """Turbo blok tak, jak ho čte zavaděč: slovník s `data` (bajty na
    `start`..`end`), `first` (index prvního pulzu pilotu), `pilot` (kolik
    pulzů pilotu), `sync` (index pulzu, který pilot ukončí), `bits` (index
    prvního datového pulzu), `after` (index za posledním datovým), `sum`.

    Pulz se třídí šířkou v cyklech proti prahu smyčky: zavaděč počítá kroky
    po 13 cyklech a porovnává s operandem `CPY`."""
    q = params or loader_params()
    p = pulses(path)
    f = q['file']
    # za souborem KERNAL (hlavička + data, obojí dvakrát)
    i = f['pulse']
    pilot_min = q['pilot_y'] * q['pilot_loop']
    run, first = 0, None
    while i < len(p):
        if p[i] >= pilot_min:
            run += 1
            if run == 1:
                first = i
        else:
            if run >= q['pilot']:
                break
            run = 0
        i += 1
    else:
        raise TapeError('pilot turbo bloku nenalezen')
    # ★ pilot končí prvním pulzem kratším než `sync_y` kroků – a ten pulz
    # zavaděč zahodí, je to už první pulz dat? Ne: smyčka `$0847` na něm
    # skončí a první bit se měří až na dalším.
    sync = i
    if p[sync] >= q['sync_y'] * q['loop']:
        raise TapeError('za pilotem není krátký pulz')
    n = q['end'] - q['start']
    k = sync + 1
    if k + n * 8 > len(p):
        raise TapeError('páska je kratší než blok')
    threshold = q['bit_y'] * q['loop']
    data = bytearray(n)
    for b in range(n):
        v = 0
        for t in range(8):
            if p[k + b * 8 + t] >= threshold:
                v |= 1 << t
        data[b] = v
    return dict(data=bytes(data), first=first, pilot=run, sync=sync, bits=k,
                after=k + n * 8, sum=sum(data) & 0xFF, pulses=p, threshold=threshold)


def scramble_params(mem, entry):
    """Rozpletení: vstup `entry` zapne paměť a volá rutinu, ta XORuje
    `start`..`end` klíčem `key`, `key + 1`, … Vrátí (start, end, key, pokračování)."""
    _expect(mem, entry, [0xA5, 0x01, 0x09, 0x01, 0x29, 0xFD, 0x85, 0x01, 0x20], 'vstup: paměť, JSR')
    r = mem[entry + 9] | mem[entry + 10] << 8
    key, = _expect(mem, r, [0xA0, 0x00, 0xA9, None, 0x85, 0xFC], 'LDY #0: LDA #klíč: STA $FC')
    lo, = _expect(mem, r + 6, [0xA9, None, 0x85, 0xFD], 'LDA #lo: STA $FD')
    hi, = _expect(mem, r + 10, [0xA9, None, 0x85, 0xFE], 'LDA #hi: STA $FE')
    _expect(mem, r + 14, [0xB1, 0xFD, 0x45, 0xFC, 0x91, 0xFD, 0xE6, 0xFC, 0xE6, 0xFD],
            'LDA ($FD),Y: EOR $FC: STA ($FD),Y: INC $FC: INC $FD')
    end_hi, _ = _expect(mem, r + 28, [0xA5, 0xFE, 0xC9, None, 0xD0, None, 0x60], 'CMP #: BNE: RTS')
    return lo | hi << 8, end_hi << 8, key, entry + 11


def unscramble(mem, entry):
    start, end, key, go = scramble_params(mem, entry)
    for a in range(start, end):
        mem[a] ^= key
        key = (key + 1) & 0xFF
    return start, end, go


def memory_image(stage='start', path=TAPE):
    """64 KB bez pulzů a bez CPU.

    'loaded'  zavaděč a turbo blok tam, kam je zavaděč uloží (vstup `$09F7`)
    'start'   po rozpletení (vstup `$0A02`)

    Mimo `$0801`–`$08C8` a `$09D4`–`$AAFF` jsou nuly – co tam má stroj po
    zapnutí, není věc kazety."""
    q = loader_params(loader_file(path))
    t = turbo_block(path, q)
    if t['sum'] != 0:
        raise TapeError('součet turbo bloku není nula: $%02X' % t['sum'])
    m = bytearray(q['memory'])
    m[q['start']:q['end']] = t['data']
    if stage == 'loaded':
        return m
    if stage != 'start':
        raise ValueError(stage)
    start, end, go = unscramble(m, q['entry'])
    if (go, end) != (PROGRAM[0], PROGRAM[1]):
        raise TapeError('program není $%04X–$%04X' % PROGRAM)
    return m


def t64_files(zip_path):
    """Soubory z obrazu T64 v archivu: [(jméno, start, bajty)]."""
    import zipfile
    z = zipfile.ZipFile(zip_path)
    name = next(n for n in z.namelist() if n.upper().endswith('.T64'))
    d = z.read(name)
    used = d[0x24] | d[0x25] << 8
    out = []
    for i in range(max(used, 1)):
        e = d[0x40 + 32 * i:0x60 + 32 * i]
        if e[0] == 0:
            continue
        start, end = e[2] | e[3] << 8, e[4] | e[5] << 8
        off = int.from_bytes(e[8:12], 'little')
        # ★ konec v hlavičce T64 bývá špatně; soubor jde do konce obrazu
        size = (end - start) if 0 < end - start <= len(d) - off else len(d) - off
        out.append((e[16:32].decode('latin-1').rstrip(), start, d[off:off + size]))
    return out


if __name__ == '__main__':
    q = loader_params()
    t = turbo_block(params=q)
    print('zavaděč KERNAL "%s" $%04X-$%04X' % (q['file']['name'], q['file']['start'], q['file']['end']))
    print('turbo: $%04X-$%04X, pilot %d pulzů (chce %d, >= %d cyklů), sync pulz %d, '
          'bit 1 od %d cyklů, součet $%02X, vstup $%04X'
          % (q['start'], q['end'] - 1, t['pilot'], q['pilot'], q['pilot_y'] * q['pilot_loop'],
             t['sync'], t['threshold'], t['sum'], q['entry']))
    m = memory_image('loaded')
    s, e, k, go = scramble_params(m, q['entry'])
    print('rozpletení: $%04X-$%04X XOR klíč $%02X +1, pokračuje $%04X' % (s, e - 1, k, go))
