"""Originál C64 v simulátoru 6502 – sdílené nástroji `trace*` verze C64.

Obdoba `tools/simlib.py` verze ZX. Paměť je obraz po rozpletení
(`pyjc64lib.memory_image()`), bez nahrávání; procesor je
`svision/tools/retro/sim6502.py`. K němu **model toho hardwaru, na který
program sahá** (`sources/docs/c64/hw_notes.md`), a nic víc:

- **VIC-II**: registry jako 64 bajtů; čte se z nich, co se zapsalo, jen
  `$D012` (a bit 7 `$D011`) je řádek rastru spočítaný z cyklů – jediný
  zdroj náhody programu (`$422D`)
- **CIA 1**: časovač A (po zapnutí 16 421 cyklů = 60 Hz, KERNAL PAL) –
  přerušení, ze kterého hraje hudba; `$DC0D` čtením shazuje příznak;
  klávesnice `$DC00` → `$DC01` a joystick v portu 1
- **SID**: zápisy se jen zaznamenávají (`sid_log`)
- **CIA 2**: banka VIC z `$DD00`

Program má ROM celou dobu odpojenou (`$01`: jen I/O) a nic z ní nebere,
takže stačí 64 KB RAM. ★ Svědek toho, co originál dělá na skutečném stroji,
je VICE (`c64emu.py`); `tools/c64/matchimage.py` drží tenhle simulátor
proti němu na rozpletení programu (obsah i počet cyklů).

    import simlib as S
    m = S.Machine()                  # paměť z kazety, stav po zavaděči
    m.call(0x4168)                   # JSR, běží do RTS
    m.run(S.L.ENTRY, stop={0x509B})  # od vstupu po adresu
    m.screen()                       # bitmapa + barvy jako bajty
"""
import base64, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L                                             # noqa: E402
sys.path.insert(0, os.path.join(L.ROOT, '..', 'svision', 'tools', 'retro'))
import datakeys as K                                              # noqa: E402
from sim6502 import CPU, Illegal, Limit                           # noqa: E402,F401

# banka VIC 3: bitmapa `$E000`, barvy (matice obrazovky) `$CC00`
BITMAP, BITMAP_END = 0xE000, 0xFF40
MATRIX, MATRIX_END = 0xCC00, 0xCFE8
STACK = (0x0100, 0x0200)
CYCLES_PER_LINE, LINES = 63, 312
TIMER_A = 0x4025                 # KERNAL, PAL: 60 Hz


class Machine:
    """CPU + paměť + model hardwaru. `keys` je množina stisknutých kláves
    jako (bit řady `$DC00`, bit sloupce `$DC01`), `joy` bity joysticku v portu 1
    (1 nahoru, 2 dolů, 4 vlevo, 8 vpravo, 16 oheň)."""

    def __init__(self, image=None, track=True, cover=False, fill=0):
        if image is None:
            image = image_start(fill)
        self.cpu = CPU(image, track=track, cover=cover, io_read=self.io_read, io_write=self.io_write)
        c = self.cpu
        c.sp, c.i = 0xF6, True                    # jak zavaděč předá řízení
        self.vic = bytearray(0x40)
        self.vic[0x11], self.vic[0x16], self.vic[0x18] = 0x0B, 0xC8, 0x15
        self.cia1 = bytearray(16)
        self.cia1[0x0E] = 0x00                    # zavaděč časovač A zastavil
        self.cia2 = bytearray(16)
        self.cia2[0] = 0x97
        self.sid_log, self.vic_log = [], []
        self.keys, self.joy = set(), 0
        self.icr = 0
        self.timer_left = TIMER_A
        c.on_timer = self.timer

    # --- hardware --------------------------------------------------------
    def raster(self):
        return (self.cpu.cycles // CYCLES_PER_LINE) % LINES

    def timer(self, c):
        self.icr |= 0x81
        c.irq_line = True
        c.timer_at += TIMER_A

    def io_read(self, a):
        if a < 0xD400:
            r = a & 0x3F
            if r == 0x12:
                return self.raster() & 0xFF
            if r == 0x11:
                return (self.vic[r] & 0x7F) | (self.raster() >> 1 & 0x80)
            return self.vic[r]
        if a < 0xD800:
            return 0
        if a < 0xDC00:
            return None                           # barevná RAM: obyčejná paměť
        if a < 0xDD00:
            r = a & 15
            if r == 0x0D:
                v, self.icr = self.icr, 0
                self.cpu.irq_line = False
                return v
            if r == 0x01:
                v = 0xFF
                rows = self.cia1[0]
                for row, col in self.keys:
                    if not rows & (1 << row):
                        v &= ~(1 << col)
                return v & ~self.joy & 0xFF
            return self.cia1[r]
        if a < 0xDE00:
            return self.cia2[a & 15]
        return 0

    def io_write(self, a, v):
        c = self.cpu
        if a < 0xD400:
            self.vic[a & 0x3F] = v
            self.vic_log.append((c.cycles, a & 0x3F, v))
        elif a < 0xD800:
            self.sid_log.append((c.cycles, a & 0x1F, v))
        elif a < 0xDC00:
            return None
        elif a < 0xDD00:
            r = a & 15
            if r == 0x0E:
                was = self.cia1[r] & 1
                if v & 1 and not was:
                    c.timer_at = c.cycles + self.timer_left
                elif was and not v & 1:
                    self.timer_left = max(1, c.timer_at - c.cycles)
                    c.timer_at = float('inf')
            self.cia1[r] = v
        elif a < 0xDE00:
            self.cia2[a & 15] = v
        return True

    # --- páska -----------------------------------------------------------
    def play_tape(self, widths, first_edge):
        """Pustí pásku: hrana pulzu nastaví příznak FLAG (`$DC0D` bit 4).
        První hrana přijde v cyklu `first_edge`, další vždy po šířce
        dalšího pulzu z `widths`. Časovač A při tom stojí (zavaděč ho
        zastavil), takže plánovač hran je ten samý jako jeho."""
        self.tape, self.tape_at = widths, 0
        self.edges = 0
        self.cpu.timer_at = first_edge
        self.cpu.on_timer = self.edge

    def edge(self, c):
        self.icr |= 0x10
        self.edges += 1
        if self.tape_at < len(self.tape):
            c.timer_at += self.tape[self.tape_at]
            self.tape_at += 1
        else:
            c.timer_at = float('inf')

    # --- běh -------------------------------------------------------------
    def call(self, addr, a=None, x=None, y=None, stop=(), limit=50_000_000):
        self.cpu.call(addr, a=a, x=x, y=y, stop=stop, limit=limit)
        return self

    def run(self, pc=None, stop=(), limit=50_000_000, each=None):
        self.cpu.run(pc, stop=stop, limit=limit, each=each)
        return self

    # --- stav ------------------------------------------------------------
    CPU_STATE = ('a', 'x', 'y', 'sp', 'pc', 'n', 'v', 'd', 'z', 'c', 'i', 'cycles',
                 'timer_at', 'irq_line')

    def save(self):
        """Stav stroje, ke kterému se dá vrátit (`load`)."""
        c = self.cpu
        return (bytes(c.mem), [getattr(c, k) for k in self.CPU_STATE], bytes(self.vic),
                bytes(self.cia1), bytes(self.cia2), self.icr, self.timer_left)

    def load(self, state):
        """Vrátí stav z `save` a vynuluje záznam čtení a zápisů."""
        c = self.cpu
        c.mem[:] = state[0]
        for k, v in zip(self.CPU_STATE, state[1]):
            setattr(c, k, v)
        self.vic[:], self.cia1[:], self.cia2[:] = state[2], state[3], state[4]
        self.icr, self.timer_left = state[5], state[6]
        c.reads.clear()
        c.writes.clear()
        del self.sid_log[:], self.vic_log[:]
        return self

    # --- paměť -----------------------------------------------------------
    @property
    def mem(self):
        return self.cpu.mem

    def peek(self, a, n=None):
        return self.cpu.mem[a] if n is None else bytes(self.cpu.mem[a:a + n])

    def poke(self, a, *values):
        """Zápis nástroje: nepočítá se mezi zápisy programu."""
        for i, v in enumerate(values):
            self.cpu.mem[a + i] = v

    def word(self, a):
        return self.cpu.mem[a] | self.cpu.mem[a + 1] << 8

    def screen(self):
        """Bitmapa 8 000 B + matice barev 1 000 B."""
        return self.peek(BITMAP, BITMAP_END - BITMAP) + self.peek(MATRIX, MATRIX_END - MATRIX)

    def sprites(self):
        """Stav sprajtů, jak ho vidí VIC: registry `$D000`–`$D02E` a osm
        ukazatelů z konce matice."""
        return bytes(self.vic[:0x2F]) + self.peek(MATRIX + 0x3F8, 8)

    def writes(self):
        """Co program zapsal mimo obraz a zásobník: {adresa: bajt}."""
        return {a: self.cpu.mem[a] for a in sorted(self.cpu.writes)
                if not (BITMAP <= a < BITMAP_END or MATRIX <= a < MATRIX_END + 24
                        or STACK[0] <= a < STACK[1])}

    def data_reads(self):
        """Adresy, které program četl dřív, než je zapsal – bez obrazu,
        zásobníku a bajtů instrukcí."""
        code = code_bytes()
        return {a for a in self.cpu.reads - code
                if not (BITMAP <= a < BITMAP_END or MATRIX <= a < MATRIX_END + 24
                        or STACK[0] <= a < STACK[1])}


TITLE_WAIT = 0x509B          # čekání na úvodní obrazovce
GAME, MENU_CALL, AFTER_MENU, MAIN_LOOP = 0x4AD8, 0x4B06, 0x4B09, 0x4B3E
WAIT_KEY, KEY_FOUND = 0x51D0, 0x51F7


def at_title(**kw):
    """Stroj dovedený od vstupu na čekání úvodní obrazovky."""
    m = Machine(**kw)
    m.run(L.ENTRY, stop={TITLE_WAIT})
    return m


def at_menu(**kw):
    """Stroj těsně před voláním menu `$5312` (klávesa na úvodu → `$4AD8`)."""
    m = at_title(**kw)
    m.run(GAME, stop={MENU_CALL})
    return m


def at_game(room=None, **kw):
    """Stroj na začátku hlavní smyčky `$4B3E`: menu přeskočené (PC za jeho
    volání – záplata registru, ne kódu). Záznam čtení a zápisů od `$4B09`."""
    m = at_start(**kw)
    m.run(stop={MAIN_LOOP})
    return m


_IMAGE = None


def image_start(fill=0):
    """Obraz paměti na vstupu `$0A02`; mimo program `fill`."""
    global _IMAGE
    if _IMAGE is None:
        _IMAGE = L.memory_image()
    m = bytearray([fill]) * 65536
    lo, hi = 0x0801, L.PROGRAM[1]
    m[lo:hi] = _IMAGE[lo:hi]
    if fill:
        # nulová stránka a zásobník zůstávají nulové i s výplní: program je
        # čte dřív, než je zapíše, jen tam, kde to hlídá `tracestate`
        m[0:0x200] = bytes(0x200)
    return m


def b64(b):
    return base64.b64encode(bytes(b)).decode('ascii')


def segments(addresses):
    """Množina adres → seznam souvislých úseků (začátek, konec)."""
    out, start, prev = [], None, None
    for a in sorted(addresses):
        if start is None:
            start = prev = a
        elif a == prev + 1:
            prev = a
        else:
            out.append((start, prev + 1))
            start = prev = a
    if start is not None:
        out.append((start, prev + 1))
    return out


ASM = os.path.join(L.ROOT, 'sources', 'asm', 'c64', 'pyjamarama.asm')
_CODE = None


def code_bytes():
    """Adresy bajtů instrukcí podle disassembly (`tools/c64/mkasm.py`)."""
    global _CODE
    if _CODE is None:
        out = set()
        if os.path.exists(ASM):
            for line in open(ASM):
                m = re.match(r'^([0-9A-F]{4}): ((?:[0-9A-F]{2} ){1,3}) ', line)
                if m and '.byte' not in line:
                    a = int(m.group(1), 16)
                    out.update(range(a, a + len(m.group(2).split())))
        _CODE = out
    return _CODE


# tabulky aplikace klíč → adresa (`svision/tools/retro/datakeys.py`): úseky hry klade do
# paměti `RoomRenderer`, obrazovky mimo hru `ScreenComposer`, seznamy hudby
# `TitleTune`
MEMORY = K.Table(L.ROOT, 'app/c64/roomRenderer.js', 'RoomRenderer.MEMORY')
SCREEN_MEMORY = K.Table(L.ROOT, 'app/c64/screenComposer.js', 'ScreenComposer.MEMORY')
TUNE_MEMORY = K.Table(L.ROOT, 'app/c64/titleTune.js', 'TitleTune.MEMORY')


def data_file(path, parts, extra=None, table=MEMORY):
    """Zapíše datový soubor z úseků paměti: `parts` = [(začátek, konec, klíč)].
    V souboru je jen klíč a bajty; adresu klíče drží tabulka aplikace
    (`table`) a nástroj ji proti ní hlídá. Klíč, který má víc úseků,
    dostane pořadí. Úsek nesmí zasahovat do instrukcí."""
    result = K.write(path, table, L.memory_image(), code_bytes(), parts, extra)
    print('%d úseků, %d B -> %s' % (len(result['segments']), sum(end - start for start, end, _ in parts),
                                    os.path.relpath(path, L.ROOT)))
    return result


def at_start(**kw):
    """Stroj na `$4B09` (start hry za menu) s vynulovaným záznamem čtení
    a zápisů: co se od teď přečte dřív, než se to zapíše, je vstup hry."""
    m = at_menu(**kw)
    m.cpu.pc = AFTER_MENU
    m.cpu.reads.clear()
    m.cpu.writes.clear()
    m.sid_log.clear()
    m.vic_log.clear()
    return m


# stav, který program drží v operandech instrukcí (`disasm_notes.md`)
OPERANDS = (0x584F, 0x5856, 0x3D8F, 0x3D90, 0x3DA3, 0x3DA4, 0x1F77, 0x1F78,
            0x57A7, 0x57A8, 0x7E75, 0x7E76)
# jejich klíče v datech (`operands` souboru `rooms.json`)
OPERAND_KEYS = [('charsetLow', 0x584F), ('charsetHigh', 0x5856),
                ('repeatedCharRoutineLow', 0x3D8F), ('repeatedCharRoutineHigh', 0x3D90),
                ('charRoutineLow', 0x3DA3), ('charRoutineHigh', 0x3DA4),
                ('listFlagLow', 0x1F77), ('listFlagHigh', 0x1F78),
                ('copiedCharLow', 0x57A7), ('copiedCharHigh', 0x57A8),
                ('vesselFlagLow', 0x7E75), ('vesselFlagHigh', 0x7E76)]
assert tuple(a for _, a in OPERAND_KEYS) == OPERANDS


def start_state(m):
    """Co hra na `$4B09` najde a z kazety to není: registry VIC, bajty,
    které se od obrazu paměti liší, operandy se stavem."""
    return {'vic': list(m.vic[:0x2F]), 'pointers': list(m.peek(MATRIX + 0x3F8, 8)),
            'screen': b64(m.screen()), 'blocks': b64(m.peek(0xC000, 0xC00)),
            'operands': [[a, m.mem[a]] for a in OPERANDS]}


def reads_file(name, reads, state):
    """`build/c64/<name>/reads.json`: čtené adresy a jejich hodnota na
    startu, liší-li se od kazety (`state`)."""
    image = L.memory_image()
    lo, hi = 0x0801, L.PROGRAM[1]
    changed = [[a, state[a]] for a in sorted(reads)
               if (image[a] if lo <= a < hi else 0) != state[a]]
    out = os.path.join(L.BUILD, name)
    os.makedirs(out, exist_ok=True)
    json.dump({'reads': sorted(reads), 'state': changed},
              open(os.path.join(out, 'reads.json'), 'w'))
    return changed
