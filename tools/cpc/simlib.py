"""Originál CPC v simulátoru – sdílené nástroji `trace*` verze Amstrad CPC.

Stroj je `svision/tools/retro/cpc/cpcemu.py` (Z80 SkoolKitu s časováním
CPC, hradlové pole, CRTC, PPI, AY, klávesnice) s **ROM firmwaru** a se
stavem, do kterého ho dovedlo skutečné nahrání kazety
(`tools/cpc/mksnapshot.py` → `build/cpc/state-*.pkl`). Program volá firmware
(barvy, klávesnice, zvuk, čekání na snímek), takže rutina volaná takhle běží
stejně jako ve hře jen tehdy, když pod ní firmware opravdu je.

`machine()` vrátí stroj se sledovanou pamětí: `mem.reads` je, co se četlo
dřív, než se to zapsalo (z toho jsou úseky dat pro `data/cpc/*.json`),
`mem.written`, co se zapsalo. `m.firmware` je záznam volání firmwaru
programem (adresa vstupu ve skokové tabulce, registry), `m.ga` záznam zápisů
do hradlového pole.
"""
import base64, json, os, pickle, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402
sys.path.insert(0, os.path.join(L.ROOT, '..', 'svision', 'tools', 'retro'))
import datakeys as K                                              # noqa: E402
import cpcemu                                                     # noqa: E402
from cpcemu import PC, SP, IFF                                    # noqa: E402,F401

PROGRAM = L.PROGRAM
LOW = (0x0040, 0x2000)          # tabulka, kterou si program na startu rozbalí pod sebe
SCREEN, SCREEN_END = 0xC000, 0x10000
FIRMWARE_RAM = (0xA8A0, 0xC000) # zásobník programu `$A8DC`, proměnné firmwaru a skoková tabulka

# vstupy firmwaru, které program volá (skoková tabulka v RAM)
FIRMWARE = {
    0xBB03: 'KM RESET', 0xBB09: 'KM READ CHAR', 0xBB1B: 'KM READ KEY', 0xBB1E: 'KM TEST KEY',
    0xBC0E: 'SCR SET MODE', 0xBC32: 'SCR SET INK', 0xBC38: 'SCR SET BORDER',
    0xBC3E: 'SCR SET FLASHING', 0xBCAA: 'SOUND QUEUE', 0xBCBC: 'SOUND AMPL ENVELOPE',
    0xBCBF: 'SOUND TONE ENVELOPE', 0xBCE9: 'KL ADD TICKER', 0xBCEC: 'KL DEL TICKER',
    0xBCEF: 'KL INIT EVENT', 0xBD19: 'MC WAIT FLYBACK',
}

_STATES = {}


def state(stage='start'):
    if stage not in _STATES:
        path = os.path.join(L.BUILD, 'state-%s.pkl' % stage)
        if not os.path.exists(path):
            raise SystemExit('chybí %s – pusť tools/cpc/mksnapshot.py' % os.path.relpath(path, L.ROOT))
        _STATES[stage] = pickle.load(open(path, 'rb'))
    return _STATES[stage]


_ROM = None


class Game(cpcemu.Machine):
    """Stroj se záznamem volání firmwaru a zápisů do hradlového pole."""

    def __init__(self, track=True, tape=None):
        global _ROM
        if _ROM is None:
            _ROM = L.rom()
        super().__init__(_ROM, tape, memory=cpcemu.TrackedMemory if track else cpcemu.Memory)
        self.firmware = []
        self.ga = []
        self.psg_log = []
        self.on_ga = lambda m, v: m.ga.append((m.us, v))
        self.on_psg = lambda m, r, v: m.psg_log.append((m.us, r, v))
        for address in FIRMWARE:
            self.traps[address] = self._firmware

    def _firmware(self, m):
        r = self.r
        # jen volání z programu (ne firmware sám sebe přes skokovou tabulku)
        s = r[SP]
        ret = self.mem.ram[s] | self.mem.ram[(s + 1) & 0xFFFF] << 8
        if PROGRAM[0] <= ret < PROGRAM[1]:
            self.firmware.append((self.us, r[PC], r[cpcemu.A], r[cpcemu.B], r[cpcemu.C],
                                  r[cpcemu.D], r[cpcemu.E], r[cpcemu.H], r[cpcemu.L], ret))

    def clear(self):
        """Zapomene záznamy (čtení, zápisy, firmware, hradlové pole, AY)."""
        if hasattr(self.mem, 'forget'):
            self.mem.forget()
        del self.firmware[:], self.ga[:], self.psg_log[:]
        return self

    # --- paměť -----------------------------------------------------------
    def peek(self, a, n=None):
        return self.mem.ram[a] if n is None else bytes(self.mem.ram[a:a + n])

    def word(self, a):
        return self.mem.ram[a] | self.mem.ram[a + 1] << 8

    def poke(self, a, *values):
        """Zápis nástroje: nepočítá se mezi zápisy programu."""
        for i, v in enumerate(values):
            self.mem.poke(a + i, v)

    def video(self):
        """16 KB videopaměti `$C000`–`$FFFF`."""
        return self.peek(SCREEN, SCREEN_END - SCREEN)

    def writes(self):
        """Co program zapsal mimo videopaměť a paměť firmwaru: {adresa: bajt}."""
        return {a: self.mem.ram[a] for a in sorted(self.mem.written)
                if a < FIRMWARE_RAM[0]}

    def data_reads(self):
        """Adresy programu čtené dřív, než je program zapsal – bez instrukcí."""
        code = code_bytes()
        return {a for a in self.mem.reads - code if PROGRAM[0] <= a < PROGRAM[1]}


def machine(stage='start', track=True, tape=None):
    """Stroj ve stavu po nahrání (`start` = vstup programu `$2000`)."""
    m = Game(track=track, tape=tape)
    m.restore(state(stage))
    m.clear()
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


ASM = os.path.join(L.ROOT, 'sources', 'asm', 'cpc', 'pyjamarama.asm')
_CODE = None


def code_bytes():
    """Adresy bajtů instrukcí podle disassembly (`tools/cpc/mkasm.py`)."""
    global _CODE
    if _CODE is None:
        out = set()
        if os.path.exists(ASM):
            for line in open(ASM):
                m = re.match(r'^\$([0-9A-F]{4})  ([0-9a-f]+) +(\S+)', line)
                if m and m.group(3) not in ('DEFB', 'DEFM', 'DEFS', 'DEFW'):
                    a = int(m.group(1), 16)
                    out.update(range(a, a + len(m.group(2)) // 2))
        _CODE = out
    return _CODE


# tabulky aplikace klíč → adresa (`svision/tools/retro/datakeys.py`): úseky hry klade do
# paměti `RoomRenderer`, obrazovky mimo hru `ScreenComposer` (program
# a první blok kazety zvlášť), data zvuku `TitleTune`
MEMORY = K.Table(L.ROOT, 'app/cpc/roomRenderer.js', 'RoomRenderer.MEMORY')
SCREEN_MEMORY = K.Table(L.ROOT, 'app/cpc/screenComposer.js', 'ScreenComposer.MEMORY')
TAPE_MEMORY = K.Table(L.ROOT, 'app/cpc/screenComposer.js', 'ScreenComposer.TAPE_MEMORY')
TUNE_MEMORY = K.Table(L.ROOT, 'app/cpc/titleTune.js', 'TitleTune.MEMORY')


def data_file(path, parts, extra=None, table=MEMORY):
    """Zapíše datový soubor z úseků paměti: `parts` = [(začátek, konec, klíč)].
    V souboru je jen klíč a bajty; adresu klíče drží tabulka aplikace
    (`table`) a nástroj ji proti ní hlídá. Klíč, který má víc úseků,
    dostane pořadí. Úsek nesmí zasahovat do instrukcí."""
    result = K.write(path, table, L.memory_image(), code_bytes(), parts, extra)
    print('%d úseků, %d B -> %s' % (len(result['segments']), sum(end - start for start, end, _ in parts),
                                    os.path.relpath(path, L.ROOT)))
    return result


# --- hra: stavy, ze kterých nástroje `trace*` volají rutiny ---------------------

INIT_END, GAME, BUILD_ROOM, BUILT, WALLY = 0x202C, 0x33D0, 0x340A, 0x340D, 0x341C
KEY_SPACE = 47
UNPACKED = (0x0041, 0x0041 + 2 * 0x0F60)     # kam `$2000` rozbalí tabulku `$60E3`
# stav v operandech instrukcí: sloupec a šířka spritu `$213F`, znaková sada
# `$5E5D` / `$5C68`, znaková rutina volaná z `$5F55`
OPERANDS = (0x2177, 0x21B7, 0x2186, 0x21C6, 0x5E79, 0x5E7A, 0x5F9E, 0x5F9F, 0x5FAE, 0x5FAF)
# jejich klíče v datech (`operands` souboru `rooms.json`)
OPERAND_KEYS = [('spriteColumn1', 0x2177), ('spriteColumn2', 0x21B7),
                ('spriteLineBytes1', 0x2186), ('spriteLineBytes2', 0x21C6),
                ('charsetLow', 0x5E79), ('charsetHigh', 0x5E7A),
                ('repeatedCharRoutineLow', 0x5F9E), ('repeatedCharRoutineHigh', 0x5F9F),
                ('charRoutineLow', 0x5FAE), ('charRoutineHigh', 0x5FAF)]
assert tuple(a for _, a in OPERAND_KEYS) == OPERANDS
CHAR_ROUTINES = (0x5E5D, 0x5C68)
# volání firmwaru, která převod obrazovky dělá, a registry, na kterých záleží
CALL_REGISTERS = {0xBC0E: 'A', 0xBC38: 'BC', 0xBC3E: 'HL', 0xBC32: 'ABC', 0xBB03: ''}
# zvuk (CPC-M6): obálky `$20C7` na startu programu
SOUND = (0xBCAA, 0xBCBC, 0xBCBF, 0xBCE9, 0xBCEC, 0xBCEF)

_AT = {}


def _copy(name, make):
    if name not in _AT:
        _AT[name] = make().state()
    m = Game()
    m.restore(_AT[name])
    m.clear()
    return m


def at_init():
    """Stroj po startu programu `$2000`, před skokem na úvod (`$202C`)."""
    def make():
        m = machine('start')
        m.run(stop={INIT_END}, limit_us=10_000_000)
        return m
    return _copy('init', make)


def at_game():
    """Stroj na startu hry `$33D0`: úvod, po třech sekundách mezerník."""
    def make():
        m = machine('start', track=False)
        m.run_us(3_000_000)
        m.press(KEY_SPACE)
        m.run(stop={GAME}, limit_us=5_000_000)
        m.release()
        return m
    return _copy('game', make)


def at_loop():
    """Stroj po startu hry v místnosti 1, před kreslením Wallyho (`$341C`)."""
    def make():
        m = at_game()
        m.run(stop={WALLY}, limit_us=5_000_000)
        return m
    return _copy('loop', make)


def calls(m, sound=False):
    """Volání firmwaru programem, jak je vede převod: `[vstup, registry…]`."""
    out = []
    for us, pc, a, b, c, d, e, h, l, ret in m.firmware:
        if pc in SOUND and not sound:
            continue
        regs = {'A': a, 'B': b, 'C': c, 'H': h, 'L': l}
        out.append([pc] + [regs[x] for x in CALL_REGISTERS.get(pc, '')])
    return out


def reads_file(name, reads, poked, chars=()):
    """`build/cpc/<name>/reads.json`: adresy dat a operandů čtené dřív, než je
    program zapsal; `state` = ty z nich, které má hra na startu jiné než kazeta
    (a nástroj je nenastavil); `chars` = znaky, které se tiskly."""
    image, game = L.memory_image(), at_game().mem.ram
    reads = sorted(set(reads) - set(poked))
    state = [[a, game[a]] for a in reads if game[a] != image[a] and a not in OPERANDS]
    json.dump({'reads': reads, 'state': state, 'poked': sorted(poked),
               'chars': sorted(set(chars))},
              open(os.path.join(L.BUILD, name, 'reads.json'), 'w'))
    return state


class Recorder:
    """Případy jednoho nástroje `trace*`: stav, zápisy nástroje, volání rutiny,
    co po ní zbylo."""

    def __init__(self, base):
        self.base = base().state()
        self.m = Game()
        self.cases, self.reads, self.poked, self.chars = [], set(), set(), set()
        for address in CHAR_ROUTINES:
            self.m.traps[address] = self._char

    def _char(self, m):
        ram = m.mem.ram
        self.chars.add((m.r[PC], ram[0x5E79] | ram[0x5E7A] << 8, m.r[cpcemu.A]))

    def reset(self):
        self.m.restore(self.base)
        self.m.clear()
        return self.m

    def poke(self, pokes):
        for a, v in pokes:
            self.m.poke(a, v)
            self.poked.add(a)

    def result(self):
        m = self.m
        self.reads |= m.data_reads() | (m.mem.reads & set(OPERANDS))
        low = sorted(a for a in m.mem.reads - self.poked if UNPACKED[0] <= a < UNPACKED[1])
        if low:
            raise SystemExit('rutina čte rozbalenou tabulku: $%04X' % low[0])
        return {'video': b64(m.video()), 'calls': calls(m),
                'writes': [[a, v] for a, v in m.writes().items()]}

    def case(self, kind, inputs, pokes, address, regs=None, stop=None, keep=False):
        """Jedno volání rutiny nad základním stavem (nebo `keep`: nad tím, co je)."""
        if not keep:
            self.reset()
        else:
            self.m.clear()
        self.poke(pokes)
        self.m.call(address, regs=regs, stop=stop)
        item = dict(kind=kind, pokes=[list(p) for p in pokes], regs=regs or {}, **inputs)
        item.update(self.result())
        self.cases.append(item)
        return item

    def save(self, name):
        out = os.path.join(L.BUILD, name)
        os.makedirs(out, exist_ok=True)
        json.dump({'cases': self.cases}, open(os.path.join(out, name + '.json'), 'w'))
        state = reads_file(name, self.reads, self.poked, self.chars)
        kinds = {}
        for c in self.cases:
            kinds[c['kind']] = kinds.get(c['kind'], 0) + 1
        print('%d případů %s -> build/cpc/%s/%s.json, %d čtených adres, %d znaků'
              % (len(self.cases), kinds, name, name, len(self.reads - self.poked), len(self.chars)))
        if state:
            print('stav hry čtený rutinami: %s' % ' '.join('$%04X=%02X' % (a, v) for a, v in state))
        return state
