"""Volání rutin originálu v simulátoru Z80 – sdílené nástroji `trace*`.

Paměť je obraz po rozpletení (`pyjlib.memory_image()`), bez nahrávání.
`Watched` si pamatuje, co se četlo dřív, než se to zapsalo (z toho jsou
úseky dat pro `data/zx/*.json`), a co se zapsalo (stav, který musí převod
napsat stejně). `call()` zavolá rutinu a vrátí se na adresu `RETURN`.

★ Originál má přerušení celou hru zakázaná a z ROM nic nebere, takže rutina
volaná takhle běží stejně jako ve hře.
"""
import base64, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L                                                # noqa: E402
sys.path.insert(0, os.path.join(L.ROOT, '..', 'svision', 'tools', 'retro'))
import datakeys as K                                              # noqa: E402

L.skoolkit_path()
from skoolkit.simulator import Simulator                          # noqa: E402
from skoolkit.simutils import (A, B, C, D, E, H, L as RL, PC, SP)  # noqa: E402

RETURN = 0x0000
STACK_TOP = 0x6100          # zásobník nástroje: oblast, kterou program nepoužívá
STACK = (0x6000, 0x6100)
SCREEN, SCREEN_END = 0x4000, 0x5B00
REG = {'A': A, 'B': B, 'C': C, 'D': D, 'E': E, 'H': H, 'L': RL}


class Watched(bytearray):
    """64K paměti: první čtení před zápisem, zápisy a adresy instrukcí."""

    def __init__(self, data):
        super().__init__(data)
        self.reads = set()
        self.written = set()
        self.pcs = set()

    def code(self):
        """Bajty instrukcí: podle disassembly, a u provedených instrukcí,
        které v ní jsou vedené jako data, od adresy po další provedenou
        (nejvýš 4 bajty)."""
        known = code_bytes()
        out = set(known)
        pcs = sorted(self.pcs)
        for pc, nxt in zip(pcs, pcs[1:] + [0x10000]):
            if pc not in known:
                out.update(range(pc, min(pc + 4, nxt)))
        return out

    def data_reads(self):
        """Čtení bez bajtů instrukcí a bez videopaměti a zásobníku."""
        code = self.code()
        return {a for a in self.reads - code
                if not (SCREEN <= a < SCREEN_END or STACK[0] <= a < STACK[1])}

    def __getitem__(self, i):
        if isinstance(i, int) and i >= 0x4000 and i not in self.written:
            self.reads.add(i)
        return bytearray.__getitem__(self, i)

    def __setitem__(self, i, v):
        if isinstance(i, int):
            self.written.add(i)
        bytearray.__setitem__(self, i, v)

    def poke(self, a, v):
        """Zápis nástroje: nepočítá se mezi zápisy programu."""
        bytearray.__setitem__(self, a, v)

    def peek(self, a, n=None):
        if n is None:
            return bytearray.__getitem__(self, a)
        return bytes(bytearray.__getitem__(self, slice(a, a + n)))

    def screen(self):
        return self.peek(SCREEN, SCREEN_END - SCREEN)


IMAGE = None


def machine():
    """Nová paměť s programem a simulátor nad ní."""
    global IMAGE
    if IMAGE is None:
        IMAGE = L.memory_image()
    mem = Watched(IMAGE)
    sim = Simulator(mem, {'PC': RETURN, 'SP': STACK_TOP})
    return sim, mem


def call(sim, mem, address, regs=None, stops=None, until=None, limit=50_000_000):
    """CALL address s návratem na `RETURN` (nebo po dosažení `until`).

    `regs` = {'A': n, 'HL': nn, …}; `stops` = {adresa: funkce(sim, mem)}.
    Vrátí počet instrukcí."""
    r = sim.registers
    r[SP] = STACK_TOP - 2
    mem.poke(STACK_TOP - 2, RETURN & 255)
    mem.poke(STACK_TOP - 1, RETURN >> 8)
    for name, value in (regs or {}).items():
        if len(name) == 2:
            r[REG[name[0]]] = value >> 8
            r[REG[name[1]]] = value & 255
        else:
            r[REG[name]] = value
    r[PC] = address
    n = 0
    while r[PC] != RETURN and r[PC] != until:
        mem.pcs.add(r[PC])
        if stops and r[PC] in stops:
            stops[r[PC]](sim, mem)
        sim.run()
        n += 1
        if n > limit:
            raise RuntimeError('$%04X: nevratilo se (PC $%04X)' % (address, r[PC]))
    return n


def b64(b):
    return base64.b64encode(bytes(b)).decode('ascii')


def writes(mem):
    """Co program zapsal mimo videopaměť a zásobník nástroje: {adresa: bajt}."""
    return {a: mem.peek(a) for a in sorted(mem.written)
            if not (SCREEN <= a < SCREEN_END or STACK[0] <= a < STACK[1])}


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


_CODE = None


def code_bytes():
    """Adresy bajtů instrukcí podle disassembly `sources/asm/pyjamarama.skool`
    (`tools/mkasm.py`) – data pro `data/` mezi nimi být nesmějí."""
    global _CODE
    if _CODE is not None:
        return _CODE
    import re
    rows = []
    for line in open(os.path.join(L.ROOT, 'sources', 'asm', 'pyjamarama.skool')):
        m = re.match(r'^[ *a-z]\$([0-9A-F]{4}) (\S+)', line)
        if m:
            rows.append((int(m.group(1), 16), m.group(2) not in ('DEFB', 'DEFM', 'DEFS', 'DEFW')))
    out = set()
    for (a, is_code), (b, _) in zip(rows, rows[1:] + [(L.CODE_END, False)]):
        if is_code:
            out.update(range(a, b))
    _CODE = out
    return out


# tabulka aplikace klíč → adresa (`svision/tools/retro/datakeys.py`): datové soubory nesou
# jen klíče; kde úsek v paměti originálu leží, ví jen `RoomRenderer.MEMORY`
MEMORY = K.Table(L.ROOT, 'app/zx/roomRenderer.js', 'RoomRenderer.MEMORY')


def check_keys(pairs):
    """`pairs` = [(klíč, adresa)]: každý klíč je v tabulce aplikace na téže
    adrese. Jinak vypíše řádky, které do ní patří, a skončí."""
    MEMORY.check(pairs)


def segment_range(segment):
    """Úsek datového souboru → (začátek, konec) v paměti originálu."""
    return MEMORY.range(segment)


def values(pairs):
    """[(klíč, adresa)] → `[{key, value}]` s bajty z obrazu paměti: stav
    v operandech instrukcí a stav, který program čte a nikdy nezapíše."""
    return MEMORY.values(pairs, L.memory_image())


def value_addresses(data):
    """Adresy bajtů `operands` a `state` datového souboru."""
    return MEMORY.value_addresses(data)


def data_file(path, parts, extra=None):
    """Zapíše datový soubor z úseků paměti: `parts` = [(začátek, konec, klíč)].

    V souboru je jen klíč a bajty; adresu klíče drží `RoomRenderer.MEMORY`
    aplikace a nástroj ji proti ní hlídá. Poznámky v datech nejsou – co
    úsek je, říká jeho klíč a komentář u něj v nástroji.

    Úsek nesmí zasahovat do instrukcí; operandy se stavem se zapisují přes
    `extra['operands']` (`values()`), ne jako úsek."""
    result = K.write(path, MEMORY, L.memory_image(), code_bytes(), parts, extra)
    print('%d useku, %d B -> %s' % (len(result['segments']), sum(end - start for start, end, _ in parts),
                                    os.path.relpath(path, L.ROOT)))
    return result
