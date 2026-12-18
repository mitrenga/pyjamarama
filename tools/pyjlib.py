#!/usr/bin/env python3
"""Společné čtení kazety a obrazu paměti hry Pyjamarama.

Jedno místo, kde je napsané, co je na kazetě, jak se z ní skládá obraz paměti
a kde v paměti co leží. Nástroje `dump*`, `trace*` a `match*` to berou odsud,
aby se ta znalost nemusela opakovat (a rozcházet).

Kazetu a zavaděč popisuje `sources/docs/tape_layout.md`, původ souborů
`sources/docs/provenance.md`, mapu paměti `sources/docs/disasm_notes.md`.

Čtení TZX je převzaté z `penetrator/tools/penlib.py` (ten z `f.i.r.e.`,
`bobbybearing` a `thunderbirds`) a rozšířené o bloky `$12`–`$14`, `$20`–`$25`;
je to pátý konzument téhož kódu, takže je kandidát do `svision/tools/retro/`
(R-008) – nejpozději se sourozenci série Wally Week.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAPES = os.path.join(ROOT, 'sources', 'tape')
# ★ předloha (operátor 2026-12-13): druhé vydání – jiná úvodní hudba než
# „Popcorn“, ukázková hra; `sources/docs/tape_layout.md` §5
TAPE = os.path.join(TAPES, 'Pyjamarama - v2.tzx')
# ★ druhý převod téže kazety (jiný člověk, jiný rok) – týž program
TAPE_TRADE = os.path.join(TAPES, 'Pyjamarama - Trade Copy.tzx')
# ★ italské vydání Jackson – JINÉ sestavení programu, není svědek předlohy
TAPE_ITALIAN = os.path.join(TAPES, 'Pyjamarama (Italian).tzx')
# ★ nahrávka partie (SPIN), vložený snapshot Z80
RZX = os.path.join(ROOT, 'sources', 'rzx', 'pyjama.rzx')
BUILD = os.path.join(ROOT, 'build')
# snapshoty z kazety (tools/mksnapshot.sh)
SNAPSHOT_LOADED = os.path.join(BUILD, 'pyjamarama-loaded.z80')   # PC = ENTRY_LOADED
SNAPSHOT = os.path.join(BUILD, 'pyjamarama.z80')                 # PC = ENTRY


def _skoolkit():
    """SkoolKit vendorovaný ve svision (R-008), přes symlink `app/svision`,
    nebo ze sdíleného checkoutu vedle."""
    for base in (os.path.join(ROOT, 'app', 'svision'),
                 os.path.join(ROOT, '..', 'svision')):
        p = os.path.join(base, 'sources', 'skoolkit')
        if os.path.isdir(p):
            return os.path.normpath(p)
    raise FileNotFoundError('SkoolKit ve svision/sources/skoolkit neni '
                            '(stahne ho svision/tools/retro/fetchsources.py)')


SKOOLKIT = _skoolkit()
# the shared offline tools of svision (scr2png, pngread …)
RETRO = os.path.normpath(os.path.join(SKOOLKIT, '..', '..', 'tools', 'retro'))
TAP2SNA = os.path.join(SKOOLKIT, 'skoolkit-10.1.data', 'scripts', 'tap2sna.py')

# --- kazeta -----------------------------------------------------------------

TYPES = {0: 'Program', 1: 'Number array', 2: 'Character array', 3: 'Bytes'}

ARCHIVE_INFO = {0x00: 'title', 0x01: 'publisher', 0x02: 'author', 0x03: 'year',
                0x04: 'language', 0x05: 'type', 0x06: 'price',
                0x07: 'loader', 0x08: 'origin', 0xFF: 'comment'}


def tzx_all_blocks(path=TAPE):
    """TZX → seznam **všech** bloků, i těch bez dat (archivní info, tóny,
    smyčky). Datové bloky (`$10`, `$11`, `$14`) mají `raw` = bajty na pásce
    včetně příznaku a parity."""
    raw = open(path, 'rb').read()
    if raw[:8] != b'ZXTape!\x1a':
        raise ValueError('%s neni TZX' % path)
    w = lambda k: raw[k] | (raw[k + 1] << 8)   # noqa: E731
    out, i = [], 10
    while i < len(raw):
        bid = raw[i]
        offset = i
        i += 1
        blk = {'id': bid, 'offset': offset}
        if bid == 0x32:
            length = w(i)
            body = raw[i + 2:i + 2 + length]
            info, k = {}, 1
            for _ in range(body[0]):
                tid, n = body[k], body[k + 1]
                info[ARCHIVE_INFO.get(tid, '%02X' % tid)] = body[k + 2:k + 2 + n].decode('latin1')
                k += 2 + n
            blk['info'] = info
            i += 2 + length
        elif bid in (0x30, 0x21):
            length = raw[i]
            blk['text'] = raw[i + 1:i + 1 + length].decode('latin1')
            i += 1 + length
        elif bid == 0x12:
            blk.update(pulse=w(i), count=w(i + 2))
            i += 4
        elif bid == 0x13:
            n = raw[i]
            blk['pulses'] = [w(i + 1 + 2 * k) for k in range(n)]
            i += 1 + 2 * n
        elif bid == 0x20:
            blk['pause'] = w(i)
            i += 2
        elif bid == 0x24:
            blk['count'] = w(i)
            i += 2
        elif bid in (0x22, 0x25):
            pass
        elif bid in (0x10, 0x11, 0x14):
            timing = None
            if bid == 0x10:
                pause, length = w(i), w(i + 2)
                i += 4
            elif bid == 0x11:
                timing = {'pilot': w(i), 'sync1': w(i + 2), 'sync2': w(i + 4),
                          'zero': w(i + 6), 'one': w(i + 8), 'pilotPulses': w(i + 10),
                          'lastBits': raw[i + 12]}
                pause = w(i + 13)
                length = raw[i + 15] | (raw[i + 16] << 8) | (raw[i + 17] << 16)
                i += 18
            else:
                timing = {'zero': w(i), 'one': w(i + 2), 'lastBits': raw[i + 4]}
                pause = w(i + 5)
                length = raw[i + 7] | (raw[i + 8] << 8) | (raw[i + 9] << 16)
                i += 10
            data = raw[i:i + length]
            i += length
            acc = 0
            for b in data[:-1]:
                acc ^= b
            flag, body = data[0], data[1:-1]
            header = None
            if flag == 0 and len(body) == 17:
                header = {
                    'type': body[0],
                    'typeName': TYPES.get(body[0], str(body[0])),
                    'name': body[1:11].decode('latin1'),
                    'length': body[11] | (body[12] << 8),
                    'param1': body[13] | (body[14] << 8),
                    'param2': body[15] | (body[16] << 8),
                }
            blk.update(flag=flag, data=body, raw=data, checksum=data[-1],
                       ok=acc == data[-1], header=header, pause=pause, timing=timing)
        else:
            # schválně spadne: blok, který se tiše přeskočí, je ztracený blok
            raise NotImplementedError('blok ID $%02X na offsetu %d' % (bid, offset))
        out.append(blk)
    return out


def tzx_blocks(path=TAPE):
    """Jen bloky s daty (`$10`, `$11`), v pořadí na kazetě."""
    return [b for b in tzx_all_blocks(path) if b['id'] in (0x10, 0x11)]


# ★ Všechny tři kazety mají čtyři datové bloky: hlavička a tělo BASICu
# (standardní, ROM) a dva turbo bloky bez hlaviček (zavaděč z BASICu).
BLOCK_HEADER, BLOCK_BASIC, BLOCK_SCREEN, BLOCK_CODE = 0, 1, 2, 3

PROG = 23755            # začátek programu v BASICu (bez mikrodrivu)
FRAME_T = 69888
INT_T = 32


def basic_block(path=TAPE):
    """★ Program `PYJAMARAMA` tak, jak ho ROM nahraje na PROG (i s oblastí
    proměnných, ve které je strojový kód zavaděče)."""
    blocks = tzx_blocks(path)
    h = blocks[BLOCK_HEADER]['header']
    assert h and h['type'] == 0, h
    assert len(blocks[BLOCK_BASIC]['data']) == h['length']
    return blocks[BLOCK_BASIC]['data']


def basic_header(path=TAPE):
    return tzx_blocks(path)[BLOCK_HEADER]['header']


def basic_lines(prog, end):
    """[(číslo řádku, adresa, tělo bez čísla, délky a koncového ENTER,
    délka zapsaná v řádku)] – jen do offsetu `end` (začátek proměnných,
    `param2` hlavičky).

    ★ Řádky se hledají **po koncovém ENTER**, ne podle zapsané délky: řádek
    10 má délku zapsanou jako 0 (ochrana proti výpisu – `LIST` se ztratí,
    interpret jde po příkazech a délku nepotřebuje)."""
    out, i = [], 0
    while i + 4 <= end:
        num = (prog[i] << 8) | prog[i + 1]
        length = prog[i + 2] | (prog[i + 3] << 8)
        k = i + 4
        while k < end and prog[k] != 0x0D:
            k += 6 if prog[k] == 0x0E else 1
        out.append((num, PROG + i, prog[i + 4:k], length))
        i = k + 1
    return out


# --- zavaděč (strojový kód v proměnných BASICu) -------------------------------
#
# ★ `RANDOMIZE USR (PEEK 23627+256*PEEK 23628+6)` = VARS+6:
#
#     DI : LD SP,$0000
#     LD HL,(VARS) : LD DE,$001C : ADD HL,DE      ; zbytek kódu = VARS+$1C
#     LD DE,$8016 : LD BC,$00E7 : LDIR : JP $8016 ; přesun na $8016
#   $8016:
#     LD IX,scr : LD DE,n : CALL load             ; turbo blok 1
#     LD HL,scr : LD BC,n-1 : CALL sum            ; součet bajtů = poslední bajt
#     LD IX,code : LD DE,m : CALL load            ; turbo blok 2
#     LD HL,code : LD BC,m-1 : CALL sum
#     JP entry
#
# Čísla se čtou z operandů (s kontrolou operačních kódů), neopisují se.

LOADER_VARS_OFFSET = 6          # ★ `+6` v řádku BASICu
LOADER_BODY_OFFSET = 0x1C       # ★ `LD DE,$001C`


def _word(mem, a):
    return mem[a] | (mem[a + 1] << 8)


def _expect(mem, a, opcodes, what):
    got = bytes(mem[a:a + len(opcodes)])
    if got != bytes(opcodes):
        raise ValueError('%s: na $%04X je %s, cekam %s' % (what, a, got.hex(), bytes(opcodes).hex()))


def loader(path=TAPE):
    """Parametry zavaděče z jeho kódu: kam se přesouvá, co a kam nahrává,
    kam skáče."""
    prog = basic_block(path)
    vars_ = basic_header(path)['param2']
    c = vars_ + LOADER_VARS_OFFSET
    _expect(prog, c, [0xF3, 0x31, 0x00, 0x00, 0x2A, 0x4B, 0x5C, 0x11], 'zavadec: uvod')
    assert _word(prog, c + 8) == LOADER_BODY_OFFSET
    _expect(prog, c + 10, [0x19, 0x11], 'zavadec: presun')
    dest = _word(prog, c + 12)
    _expect(prog, c + 14, [0x01], 'zavadec: presun')
    size = _word(prog, c + 15)
    _expect(prog, c + 17, [0xED, 0xB0, 0xC3], 'zavadec: presun')
    assert _word(prog, c + 20) == dest
    b = vars_ + LOADER_BODY_OFFSET
    body = prog[b:b + size]
    assert len(body) == size, 'zavadec presahuje blok BASICu'
    loads, k = [], 0
    for _ in range(2):
        _expect(body, k, [0xDD, 0x21], 'zavadec: LD IX')
        _expect(body, k + 4, [0x11], 'zavadec: LD DE')
        _expect(body, k + 7, [0xCD], 'zavadec: CALL load')
        _expect(body, k + 10, [0x21], 'zavadec: LD HL')
        _expect(body, k + 13, [0x01], 'zavadec: LD BC')
        _expect(body, k + 16, [0xCD], 'zavadec: CALL sum')
        addr, length = _word(body, k + 2), _word(body, k + 5)
        assert _word(body, k + 11) == addr and _word(body, k + 14) == length - 1
        loads.append({'address': addr, 'length': length,
                      'load': _word(body, k + 8), 'sum': _word(body, k + 17)})
        k += 19
    _expect(body, k, [0xC3], 'zavadec: JP entry')
    return {'usr': PROG + c, 'address': dest, 'size': size, 'code': bytes(body),
            'screen': loads[0], 'program': loads[1], 'entry': _word(body, k + 1)}


def turbo_block(n, path=TAPE):
    """★ Turbo blok tak, jak ho zavaděč uloží: příznak se zahodí (zavaděč ho
    nekontroluje), `length` bajtů jde do paměti, bajt parity se načte
    a zahodí. Co je na pásce za ním (Trade Copy má 2 B navíc), zavaděč
    nečte."""
    ld = loader(path)
    spec = ld['screen'] if n == BLOCK_SCREEN else ld['program']
    raw = tzx_blocks(path)[n]['raw']
    assert len(raw) >= spec['length'] + 2, (len(raw), spec)
    data = raw[1:1 + spec['length']]
    # ★ kontrola zavaděče: součet všech bajtů kromě posledního = poslední
    assert sum(data[:-1]) & 0xFF == data[-1], 'soucet bloku %d nesedi' % n
    return spec['address'], data


# --- rozpletení programu ------------------------------------------------------
#
# ★ Program na pásce je zamíchaný ve dvou vrstvách; rozplétá se sám:
#
#   entry (konec bloku):  LD HL,a : LD DE,$4000 : LD BC,$1B00
#                         (HL) ^= (DE) … : JP stage2      ; XOR úvodním obrázkem
#   stage2:               LD SP,$0000 : CALL dec : JP start
#   dec:                  DI : LD BC,n1 : LD HL,a1 : CALL loop
#                         LD BC,n2 : LD HL,a2
#   loop:                 XOR A : LD R,A
#                         LD A,R : XOR (HL) : LD (HL),A : DEC BC : INC HL
#                         LD A,B : OR C : JR NZ,-10 : RET  ; XOR registrem R
#
# Registr R se po `LD R,A` počítá od nuly: první `LD A,R` čte 2, každý další
# průchod smyčky přidá 9 instrukčních cyklů M1 (mod 128).

R_FIRST, R_STEP = 2, 9


def unscramble(mem, entry=None):
    """Provede nad 64K `mem` (bytearray) totéž co kód na vstupu zavaděče
    (`entry`, výchozí je vstup předlohy). Vrátí popis vrstev a adresu, kam
    program skáče (start hry)."""
    ld_entry = loader()['entry'] if entry is None else entry
    a = ld_entry
    _expect(mem, a, [0x21], 'vrstva 1')
    _expect(mem, a + 3, [0x11], 'vrstva 1')
    _expect(mem, a + 6, [0x01], 'vrstva 1')
    _expect(mem, a + 9, [0x1A, 0xAE, 0x77, 0x23, 0x13, 0x0B, 0x78, 0xB1, 0x20, 0xF6, 0xC3], 'vrstva 1')
    dst, src, n = _word(mem, a + 1), _word(mem, a + 4), _word(mem, a + 7)
    stage2 = _word(mem, a + 20)
    layers = [{'kind': 'screen', 'address': dst, 'length': n, 'source': src}]
    for i in range(n):
        mem[dst + i] ^= mem[src + i]
    _expect(mem, stage2, [0x31, 0x00, 0x00, 0xCD], 'vrstva 2')
    dec = _word(mem, stage2 + 4)
    _expect(mem, stage2 + 6, [0xC3], 'vrstva 2')
    start = _word(mem, stage2 + 7)
    _expect(mem, dec, [0xF3, 0x01], 'vrstva 2: dec')
    _expect(mem, dec + 4, [0x21], 'vrstva 2: dec')
    _expect(mem, dec + 7, [0xCD], 'vrstva 2: dec')
    loop = _word(mem, dec + 8)
    _expect(mem, dec + 10, [0x01], 'vrstva 2: dec')
    _expect(mem, dec + 13, [0x21], 'vrstva 2: dec')
    assert loop == dec + 16
    _expect(mem, loop, [0xAF, 0xED, 0x4F, 0xED, 0x5F, 0xAE, 0x77, 0x0B, 0x23, 0x78, 0xB1,
                        0x20, 0xF6, 0xC9], 'vrstva 2: smycka')
    for n, addr in ((_word(mem, dec + 2), _word(mem, dec + 5)),
                    (_word(mem, dec + 11), _word(mem, dec + 14))):
        r = R_FIRST
        for i in range(n):
            mem[addr + i] ^= r
            r = (r + R_STEP) & 0x7F
        layers.append({'kind': 'R', 'address': addr, 'length': n})
    return {'entry': ld_entry, 'stage2': stage2, 'decoder': dec,
            'layers': layers, 'start': start}


def loading_screen(path=TAPE):
    """★ 6912 B úvodního obrázku tak, jak jdou do videopaměti (blok má navíc
    bajt součtu, ten padne na `$5B00`)."""
    addr, data = turbo_block(BLOCK_SCREEN, path)
    assert addr == 0x4000
    return data[:6912]


def memory_image(path=TAPE, stage='start'):
    """64K paměti složené z kazety **bez pulzů a bez CPU**.

    `stage='loaded'` – na vstupu zavaděče (`loader()['entry']`): ROM, oba
    turbo bloky na svých adresách, zavaděč přesunutý na `$8016`.
    `stage='start'` – na startu programu (`unscramble()['start']`): totéž po
    rozpletení obou vrstev.

    Oblast `$5B01`–`$8015` (systémové proměnné, BASIC, zásobník ROM) a konec
    paměti za programem (zásobník zavaděče od `$0000` dolů) jsou nulové – co
    v nich po nahrání opravdu je, mají snapshoty `build/*.z80`."""
    mem = bytearray(rom48()) + bytearray(0xC000)
    ld = loader(path)
    mem[ld['address']:ld['address'] + ld['size']] = ld['code']
    for n in (BLOCK_SCREEN, BLOCK_CODE):
        addr, data = turbo_block(n, path)
        mem[addr:addr + len(data)] = data
    if stage == 'start':
        unscramble(mem, ld['entry'])
    else:
        assert stage == 'loaded', stage
    return bytes(mem)


def layout(path=TAPE):
    """Adresy, které plynou z kazety: bloky, vstupy, vrstvy."""
    ld = loader(path)
    mem = bytearray(memory_image(path, 'loaded'))
    un = unscramble(mem, ld['entry'])
    return {'loader': ld, 'unscramble': un,
            'code': ld['program']['address'],
            'codeEnd': ld['program']['address'] + ld['program']['length'],
            'entryLoaded': ld['entry'], 'start': un['start']}


# ★ rozsah programu na předloze a jeho vstupy (kontroluje je `layout()`)
CODE = 0x8200
CODE_END = 0xFCA0           # první adresa za programem
ENTRY_LOADED = 0xFC89       # kam skáče zavaděč
ENTRY = 0x8200              # start programu po rozpletení


# --- kontrolní soubory ----------------------------------------------------------

def rzx_snapshot(path=RZX):
    """(přípona, bajty) snapshotu vloženého v nahrávce RZX (blok `$30`)."""
    import zlib
    raw = open(path, 'rb').read()
    if raw[:4] != b'RZX!':
        raise ValueError('%s neni RZX' % path)
    i = 10
    while i < len(raw):
        bid = raw[i]
        length = int.from_bytes(raw[i + 1:i + 5], 'little')
        if bid == 0x30:
            flags = int.from_bytes(raw[i + 5:i + 9], 'little')
            ext = raw[i + 9:i + 13].rstrip(b'\0').decode()
            data = raw[i + 17:i + length]
            if flags & 2:
                data = zlib.decompress(data)
            return ext, data
        i += length
    raise ValueError('v %s neni snapshot' % path)


def snapshot_from_bytes(data, ext):
    """(RAM `$4000`–`$FFFF`, info) ze snapshotu v paměti."""
    import tempfile
    with tempfile.NamedTemporaryFile(suffix='.' + ext.lower()) as f:
        f.write(data)
        f.flush()
        info = snapshot_info(f.name)
        return bytes(info.ram(-1)), info


# --- pomůcky ------------------------------------------------------------------

def rom48():
    return open(os.path.join(SKOOLKIT, 'skoolkit', 'resources', '48.rom'), 'rb').read()


def skoolkit_path():
    import sys
    if SKOOLKIT not in sys.path:
        sys.path.insert(0, SKOOLKIT)


def snapshot_info(path=SNAPSHOT):
    skoolkit_path()
    from skoolkit.snapshot import Snapshot
    return Snapshot.get(path)


def ram(path=SNAPSHOT):
    """RAM `$4000`–`$FFFF` snapshotu jako bytes (48 KB)."""
    return bytes(snapshot_info(path).ram(-1))


def memory64(path=SNAPSHOT):
    """64K: ROM 48K + RAM snapshotu."""
    return rom48() + ram(path)


def disassemble(mem, start, end):
    """Řádky `ADDR  bajty  instrukce` z 64K obrazu `mem` (SkoolKit)."""
    import types
    skoolkit_path()
    from skoolkit.disassembler import Disassembler

    class Instr:
        def __init__(self, address, operation, data):
            self.address, self.operation, self.bytes = address, operation, data
            self.variant = 0

    cfg = types.SimpleNamespace(asm_hex=True, asm_lower=False, defb_size=8,
                                defm_size=66, defw_size=1, handle_rst=False,
                                imaker=Instr, opcodes='', wrap=False)
    out = []
    for i in Disassembler(list(mem), cfg).disassemble(start, end, 'h'):
        out.append('$%04X  %-12s %s' % (i.address, bytes(i.bytes).hex(), i.operation))
    return out
