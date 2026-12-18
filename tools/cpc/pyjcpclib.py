#!/usr/bin/env python3
"""Společné čtení kazety a obrazu paměti hry Pyjamarama pro Amstrad CPC.

Jedno místo, kde je napsané, co je na kazetě verze CPC, jak se z ní skládá
obraz paměti a kde v paměti co leží (obdoba `tools/pyjlib.py` verze ZX
a `tools/c64/pyjc64lib.py`).

Kazeta (`sources/docs/cpc/tape_layout.md`) – v záznamu kompilace jsou to
bloky 2–7:

1. **soubor firmwaru `PYJ`** (BASIC, 93 B na `$0170`): hlavička a data
   zavaděčem ROM, 1000 baud, synchronizace `$2C` / `$16`, úseky po 256 B
   se součtem CRC,
2. **soubor firmwaru beze jména** (binární, 256 B na `$2000`, vstup
   `$2000`) – zavaděč; nahraje ho `LOAD"!"` z BASICu,
3. **dva bloky vlastním zavaděčem** (ten se přesune na `$1000`): bajt
   příznaku, data, bajt součtu (prostý součet dat modulo 256). První
   (`$43`) je kód úvodní obrazovky na `$2000`, který zavaděči přepíše
   délku a pustí ho znovu; druhý (`$F1`) je program `$2000`–`$A89E`.

Program se **nerozplétá** – na pásce je tak, jak běží. Všechna čísla se čtou
z operandů zavaděče a kódu úvodní obrazovky s kontrolou operačních kódů, ne
z konstant tady: jiná kazeta s jiným zavaděčem neprojde potichu.
"""
import os, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = os.path.dirname(HERE)
ROOT = os.path.dirname(TOOLS)
# na konec cesty: `tools/` má stejnojmenné moduly verze ZX (`simlib`, `playtrace`)
sys.path.append(TOOLS)
import pyjlib as ZX                                              # noqa: E402

RETRO = ZX.RETRO
sys.path.append(RETRO)
sys.path.append(os.path.join(RETRO, 'cpc'))

TAPES = os.path.join(ROOT, 'sources', 'tape')
# ★ předloha CPC (návrh, potvrdí operátor): záznam originální kazety, kompilace 1987
TAPE = os.path.join(TAPES, 'Classic Collection No 1 (UK) (Face A) (1987) '
                           '[Original] [TAPE] [COMPILATION].cdt')
# svědek: soubory z disku s hlavičkami AMSDOS (původ neznámý)
DISK_ZIP = os.path.join(TAPES, 'Pyjamarama_Amstrad-CPC_EN.zip')
ROM = os.path.join(ROOT, 'sources', 'rom', 'cpc464.rom')
BUILD = os.path.join(ROOT, 'build', 'cpc')
DATA = os.path.join(ROOT, 'data', 'cpc')

TITLE = 'Pyjamarama'            # textový blok `$30` před hrou v kompilaci
BASIC = 0x0170                  # sem firmware nahrává program v BASICu
LOADER = 0x1000
LOADER_LOAD = 0x2000            # sem se nahraje zavaděč
PROGRAM = (0x2000, 0xA89F)      # program; `ENTRY` je jeho první bajt
ENTRY = 0x2000


class TapeError(Exception):
    pass


def rom():
    return open(ROM, 'rb').read()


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


def _word(pair):
    return pair[0] | pair[1] << 8


# --- páska ----------------------------------------------------------------------

def tape_blocks(path=TAPE):
    """Bloky hry z kazety: všechno od textového bloku s jejím jménem po další
    textový blok (kompilace má za hrou další hru)."""
    blocks = ZX.tzx_all_blocks(path)
    start = next((i for i, b in enumerate(blocks)
                  if b['id'] == 0x30 and b.get('text', '').strip() == TITLE), None)
    if start is None:
        raise TapeError('na kazetě není blok „%s“' % TITLE)
    out = []
    for b in blocks[start + 1:]:
        if b['id'] == 0x30:
            break
        out.append(b)
    return out


def all_blocks(path=TAPE):
    """Celá kazeta od začátku po konec hry (i s mezerou před ní)."""
    blocks = ZX.tzx_all_blocks(path)
    out, seen = [], False
    for b in blocks:
        if b['id'] == 0x30:
            if seen:
                break
            seen = b.get('text', '').strip() == TITLE
        out.append(b)
    return out


def crc16(data):
    """Součet úseku firmwaru: CRC-CCITT (polynom `$1021`, start `$FFFF`),
    na pásce doplněk."""
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc ^ 0xFFFF


def firmware_record(block):
    """Záznam zavaděče firmwaru: synchronizační bajt, úseky po 256 B, za
    každým dva bajty CRC, na konci čtyři bajty `$FF`. Vrátí (sync, data)."""
    raw = block['raw']
    sync, body = raw[0], raw[1:]
    data = bytearray()
    k = 0
    while k + 258 <= len(body) - 4:
        seg = body[k:k + 256]
        crc = body[k + 256] << 8 | body[k + 257]
        if crc16(seg) != crc:
            raise TapeError('CRC úseku %d nesedí' % (k // 258))
        data += seg
        k += 258
    if body[k:] != b'\xff\xff\xff\xff':
        raise TapeError('za záznamem nejsou čtyři bajty $FF')
    return sync, bytes(data)


def firmware_header(data):
    """Hlavička souboru firmwaru (64 B, zbytek úseku jsou nuly)."""
    return {'name': data[0:16].rstrip(b'\x00').decode('latin-1'),
            'block': data[16], 'last': data[17], 'type': data[18],
            'length': _word(data[19:21]), 'address': _word(data[21:23]),
            'first': data[23], 'total': _word(data[24:26]), 'entry': _word(data[26:28])}


def firmware_files(path=TAPE):
    """Soubory nahrané zavaděčem ROM: [(hlavička, data)]."""
    out, header = [], None
    for b in tape_blocks(path):
        if b['id'] != 0x11 or b['raw'][0] not in (0x2C, 0x16):
            continue
        sync, data = firmware_record(b)
        if sync == 0x2C:
            header = firmware_header(data)
        else:
            if header is None:
                raise TapeError('data bez hlavičky')
            out.append((header, data[:header['length']]))
            header = None
    return out


def turbo_blocks(path=TAPE):
    """Bloky vlastního zavaděče (všechny, které nezačínají synchronizací
    firmwaru), jak jsou na pásce."""
    return [b for b in tape_blocks(path)
            if b['id'] == 0x11 and b['raw'][0] not in (0x2C, 0x16)]


# --- zavaděč ----------------------------------------------------------------------

def loader_params(code=None, path=TAPE):
    """Parametry zavaděče z jeho operandů (256 B, nahraný na `$2000`,
    přesouvá se). Adresy ve výsledku jsou po přesunu."""
    if code is None:
        files = firmware_files(path)
        code = files[1][1]
    m = bytearray(65536)
    m[LOADER_LOAD:LOADER_LOAD + len(code)] = code
    a = LOADER_LOAD
    src = _word(_expect(m, a, [0x21, None, None], 'LD HL,zdroj')[0:2])
    dst = _word(_expect(m, a + 3, [0x11, None, None], 'LD DE,cíl')[0:2])
    size = _word(_expect(m, a + 6, [0x01, None, None], 'LD BC,délka')[0:2])
    _expect(m, a + 9, [0xED, 0xB0, 0xC3], 'LDIR / JP')
    go = _word(_expect(m, a + 11, [0xC3, None, None], 'JP zavaděč')[0:2])
    if src != LOADER_LOAD or go != dst + 14:
        raise TapeError('zavaděč se nepřesouvá, jak čekám')
    m[dst:dst + size] = m[src:src + size]
    q = {'load': src, 'address': dst, 'size': size, 'start': go, 'code': bytes(code)}
    _expect(m, go, [0xF3], 'DI')
    q['motor'] = _expect(m, dst + 0x19, [0x3E, None, 0x06, 0xF6, 0xED, 0x79], 'motor')[0]
    q['target'] = _word(_expect(m, dst + 0x1F, [0xDD, 0x21, None, None], 'LD IX,cíl'))
    q['count'] = _word(_expect(m, dst + 0x23, [0x11, None, None], 'LD DE,počet'))
    q['pilotDelay'] = _expect(m, dst + 0x26, [0x3E, None, 0x32], 'prodleva pilotu')[0]
    q['delayOperand'] = _word(_expect(m, dst + 0x28, [0x32, None, None], 'LD (prodleva),A'))
    q['edge2'] = dst + 0x7B
    q['edge1'] = dst + 0x7F
    _expect(m, q['edge1'], [0x3E, None, 0x3D, 0x20, 0xFD, 0xA7, 0x04, 0xC8], 'LD-EDGE-1')
    q['settle'] = _word(_expect(m, dst + 0x40, [0x21, None, None, 0x10, 0xFE], 'ustálení'))
    q['pilotB'] = _expect(m, dst + 0x4F, [0x06, None, 0xCD], 'B pilotu')[0]
    q['pilotLimit'] = _expect(m, dst + 0x56, [0x3E, None, 0xB8], 'mez pilotu')[0]
    q['syncB'] = _expect(m, dst + 0x5E, [0x06, None, 0xCD], 'B synchronizace')[0]
    q['syncLimit'] = _expect(m, dst + 0x65, [0x78, 0xFE, None], 'mez synchronizace')[0]
    q['dataDelay'] = _expect(m, dst + 0x70, [0x3E, None, 0x32], 'prodleva dat')[0]
    q['firstB'] = _expect(m, dst + 0x77, [0x06, None, 0x18], 'B prvního bitu')[0]
    q['bitB'] = _expect(m, dst + 0xAB, [0x06, None, 0x2E, 0x01], 'B bajtu')[0]
    q['bitLimit'] = _expect(m, dst + 0xB5, [0x3E, None, 0xB8, 0xCB, 0x15, 0x06, None], 'mez bitu')[0]
    q['nextB'] = m[dst + 0xBB]
    q['sumFrom'] = _word(_expect(m, dst + 0xC6, [0x21, None, None], 'LD HL,součet od'))
    q['sumCount'] = _word(_expect(m, dst + 0xC9, [0x01, None, None], 'LD BC,součet'))
    _expect(m, dst + 0xCC, [0x3E, 0x00, 0x86], 'součet = prostý součet')
    q['entry'] = _word(_expect(m, dst + 0xE9, [0xC3, None, None], 'JP start'))
    q['error'] = dst + 0xEC
    q['operands'] = {'target': dst + 0x21, 'count': dst + 0x24,
                     'sumFrom': dst + 0xC7, 'sumCount': dst + 0xCA}
    return q


LOADER_NUMBERS = ('target', 'count', 'pilotDelay', 'settle', 'pilotB', 'pilotLimit', 'syncB',
                  'syncLimit', 'dataDelay', 'firstB', 'bitB', 'bitLimit', 'nextB', 'sumFrom',
                  'sumCount', 'entry')


def loader_numbers(ram=None):
    """Čísla zavaděče pro jeho převod (`app/cpc/turboLoader.js`): operandy
    kódu na `$1000` – z kazety, nebo z paměti stroje (druhý blok je čte po
    přepsání kódem úvodní obrazovky)."""
    q = loader_params() if ram is None else loader_params(bytes(ram[LOADER:LOADER + 0x100]))
    return {k: q[k] for k in LOADER_NUMBERS}


def stage2_patch(mem, q):
    """Co kód úvodní obrazovky (první turbo blok, na `$2000`) přepíše
    zavaděči, než ho pustí znovu: počet bajtů a délku součtu. Hledá se konec
    kódu `LD HL,nn / LD (sumCount),HL / INC HL / LD (count),HL / JP start`."""
    ops = q['operands']
    tail = bytes([0xED, 0x63, ops['sumCount'] & 255, ops['sumCount'] >> 8, 0x23,
                  0xED, 0x63, ops['count'] & 255, ops['count'] >> 8,
                  0xC3, q['start'] & 255, q['start'] >> 8])
    code = bytes(mem[q['target']:q['target'] + q['sumCount']])
    k = code.find(tail)
    if k < 3 or code[k - 3] != 0x21:
        raise TapeError('kód úvodní obrazovky nekončí přepsáním zavaděče')
    n = code[k - 2] | code[k - 1] << 8
    return {'address': q['target'] + k - 3, 'sumCount': n, 'count': n + 1}


def turbo_data(block, count):
    """Blok vlastního zavaděče → (příznak, `count` bajtů včetně součtu, zbytek)."""
    raw = block['raw']
    return raw[0], raw[1:1 + count], raw[1 + count:]


def memory_image(stage='start', path=TAPE, fill=0):
    """64 KB bez pulzů a bez CPU.

    'basic'   po nahrání souboru `PYJ` (jen BASIC na `$0170`)
    'loader'  po `LOAD"!"`: zavaděč na `$2000`
    'screen'  po prvním bloku: zavaděč na `$1000`, kód úvodní obrazovky
              na `$2000` (vstup `$2000`)
    'start'   po druhém bloku: program na `$2000`–`$A89E` (vstup `$2000`)

    Všude jinde je `fill` – co tam má stroj po zapnutí a po BASICu, není věc
    kazety (to ví jen simulátor s ROM, `simlib.py`)."""
    files = firmware_files(path)
    if len(files) != 2:
        raise TapeError('čekal jsem dva soubory firmwaru, je jich %d' % len(files))
    (bh, basic), (lh, loader) = files
    if (bh['type'] & 0x0E, bh['address'], lh['address'], lh['entry']) != (0, BASIC, LOADER_LOAD, LOADER_LOAD):
        raise TapeError('soubory firmwaru nejsou BASIC na $0170 a zavaděč na $2000')
    m = bytearray([fill]) * 65536
    m[BASIC:BASIC + len(basic)] = basic
    if stage == 'basic':
        return m
    m[lh['address']:lh['address'] + len(loader)] = loader
    if stage == 'loader':
        return m
    q = loader_params(loader)
    m[q['address']:q['address'] + q['size']] = loader[:q['size']]
    t = turbo_blocks(path)
    if len(t) != 2:
        raise TapeError('čekal jsem dva bloky vlastního zavaděče, je jich %d' % len(t))
    flag, data, rest = turbo_data(t[0], q['count'])
    if sum(data[:q['sumCount']]) & 255 != data[q['sumCount']]:
        raise TapeError('součet prvního bloku nesedí')
    m[q['target']:q['target'] + len(data)] = data
    if stage == 'screen':
        return m
    if stage != 'start':
        raise ValueError(stage)
    p = stage2_patch(m, q)
    # zavaděč po přepsání: stejná adresa, jiná délka
    for name in ('sumCount', 'count'):
        a = q['operands'][name]
        m[a], m[a + 1] = p[name] & 255, p[name] >> 8
    flag, data, rest = turbo_data(t[1], p['count'])
    if sum(data[:p['sumCount']]) & 255 != data[p['sumCount']]:
        raise TapeError('součet druhého bloku nesedí')
    m[q['target']:q['target'] + len(data)] = data
    if (q['target'], q['target'] + p['sumCount']) != PROGRAM or q['entry'] != ENTRY:
        raise TapeError('program není $%04X–$%04X' % (PROGRAM[0], PROGRAM[1] - 1))
    return m


def program(path=TAPE):
    """Bajty programu `$2000`–`$A89E`."""
    return bytes(memory_image('start', path)[PROGRAM[0]:PROGRAM[1]])


# --- svědek: soubory z disku ------------------------------------------------------

def amsdos_files(zip_path=DISK_ZIP):
    """Soubory s hlavičkou AMSDOS z archivu: {jméno: (hlavička, data)}."""
    z = zipfile.ZipFile(zip_path)
    out = {}
    for name in z.namelist():
        d = z.read(name)
        if len(d) < 128 or sum(d[:67]) & 0xFFFF != _word(d[67:69]):
            continue
        h = {'type': d[18], 'address': _word(d[21:23]), 'length': _word(d[24:26]),
             'entry': _word(d[26:28])}
        out[name.upper()] = (h, d[128:128 + h['length']])
    return out


# --- pomůcky ----------------------------------------------------------------------

def disassemble(mem, start, end):
    return ZX.disassemble(mem, start, end)


if __name__ == '__main__':
    for h, d in firmware_files():
        print('soubor firmwaru "%s": typ $%02X, %d B na $%04X, vstup $%04X'
              % (h['name'], h['type'], h['length'], h['address'], h['entry']))
    q = loader_params()
    print('zavaděč: $%04X -> $%04X (%d B), start $%04X, cíl $%04X, %d B, součet %d B, vstup $%04X'
          % (q['load'], q['address'], q['size'], q['start'], q['target'], q['count'],
             q['sumCount'], q['entry']))
    p = stage2_patch(memory_image('screen'), q)
    print('kód úvodní obrazovky přepisuje zavaděč na $%04X: %d B, součet %d B'
          % (p['address'], p['count'], p['sumCount']))
    for b in turbo_blocks():
        t = b['timing']
        print('blok $%02X: %d B, pilot %d × %d, sync %d + %d, bit %d / %d (T 3,5 MHz)'
              % (b['raw'][0], len(b['raw']), t['pilotPulses'], t['pilot'], t['sync1'],
                 t['sync2'], t['zero'], t['one']))
    print('program $%04X-$%04X, %d B' % (PROGRAM[0], PROGRAM[1] - 1, len(program())))
    for name, (h, d) in sorted(amsdos_files().items()):
        print('disk %-12s typ %d, %5d B na $%04X, vstup $%04X' % (name, h['type'], len(d), h['address'], h['entry']))
