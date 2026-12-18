"""Záznam zvuku originálu CPC – sdílené `tracesound.py` a `tracerules.py`.

Zvuk dělá **firmware**: program volá `SOUND QUEUE` a čip AY-3-8912 řídí
správce zvuku v ROM z přerušení (300 za sekundu, každé třetí je krok obálek).
`SoundLog` zapisuje v pořadí všechno, co o zvuku rozhoduje a co z něj vyjde:

- `['i', n]`   n přerušení správce zvuku za sebou (ROM `$1F61`)
- `['s']`, `['x']`  začátek a konec události správce zvuku (ROM `$1F03`)
- `['w', registr, bajt]`  zápis do čipu
- `['q', adresa, [9 bajtů]]`  volání `SOUND QUEUE`
- `['c', jméno, …]`  jiné volání správce zvuku (jen umělé zvuky nástroje)
- `['a']`  uvnitř volání: kanály, kterým začal zvuk, se přidaly k hrajícím
  (ROM `$2037`, konec `$201E`) – přerušení po tomhle místě už je počítá
- `['d', bity]`  uvnitř volání nebo události: kanály přestaly hrát (ROM
  `$228A` v `$227F`, `$1ED3` v `SOUND HOLD`) – přerušení po tomhle místě
  už je nepočítá, i když zápis ticha do čipu teprve přijde
- `['e', výsledek]`  návrat z volání
- `['p']`  konec průchodu hry

★ Přerušení může přijít i **uprostřed** `SOUND QUEUE` (ROM zakazuje přerušení
jen na pár instrukcí) – proto je v záznamu začátek i konec volání a zápisy
mezi nimi.

`state()` je paměť správce zvuku `$B550`–`$B7F9` (příznaky, tři kanály po
63 bajtech s frontami, směšovač, obálky) – model se z ní nastaví na začátku
záznamu a porovná na konci (`tools/cpc/soundlib.mjs`).
"""
import base64

import cpcemu

STATE = (0xB550, 0xB7FA)
INTERRUPT, EVENT, EVENT_END, ACTIVATED = 0x1F61, 0x1F03, 0x1F60, 0x2037
SILENCED, HELD = 0x228A, 0x1ED3
RESET, QUEUE, CHECK, RELEASE, HOLD, CONTINUE, AMPL, TONE = (
    0xBCA7, 0xBCAA, 0xBCAD, 0xBCB3, 0xBCB6, 0xBCB9, 0xBCBC, 0xBCBF)


def chain(m, address, trap):
    """Past na adrese, před tou, která tam už je."""
    old = m.traps.get(address)
    if old is None:
        m.traps[address] = trap
    else:
        def both(mm):
            trap(mm)
            old(mm)
        m.traps[address] = both


class SoundLog:

    def __init__(self, m, program=True):
        """`program`: zapisovat volání `SOUND QUEUE`, která dělá program."""
        self.m = m
        self.events = []
        self.returns = {}
        self.inside = 0
        self.in_event = 0
        ram = m.mem.ram
        events = self.events

        def interrupt(_):
            if m.mem.lower_on:
                if events and events[-1][0] == 'i':
                    events[-1][1] += 1
                else:
                    events.append(['i', 1])

        def event(_):
            if m.mem.lower_on:
                events.append(['s'])
                self.in_event += 1

        def event_end(_):
            if m.mem.lower_on:
                events.append(['x'])
                self.in_event -= 1

        def activated(_):
            if m.mem.lower_on and self.inside:
                events.append(['a'])

        def silenced(_):
            if m.mem.lower_on and (self.inside or self.in_event):
                ix = m.r[cpcemu.IXH] << 8 | m.r[cpcemu.IXL]
                events.append(['d', ram[(ix + 1) & 0xFFFF]])

        def held(_):
            if m.mem.lower_on and self.inside:
                events.append(['d', 7])

        def queue(_):
            s = m.r[cpcemu.SP]
            ret = ram[s] | ram[(s + 1) & 0xFFFF] << 8
            if m.mem.lower_on and ret < 0x4000:
                return                      # firmware sám sebe
            hl = m.r[cpcemu.H] << 8 | m.r[cpcemu.L]
            events.append(['q', hl, list(ram[hl:hl + 9])])
            if ret not in self.returns:
                chain(m, ret, self._returned)
            self.returns[ret] = self.returns.get(ret, 0) + 1
            self.inside += 1

        chain(m, INTERRUPT, interrupt)
        chain(m, EVENT, event)
        chain(m, EVENT_END, event_end)
        chain(m, ACTIVATED, activated)
        chain(m, SILENCED, silenced)
        chain(m, HELD, held)
        if program:
            chain(m, QUEUE, queue)
        old = m.on_psg

        def psg(mm, r, v):
            events.append(['w', r, v])
            if old:
                old(mm, r, v)

        m.on_psg = psg

    def _returned(self, m):
        pc = m.r[cpcemu.PC]
        if pc < 0x4000 and m.mem.lower_on:
            return                          # táž adresa v ROM
        if self.returns.get(pc):
            self.returns[pc] -= 1
            self.inside -= 1
            self.events.append(['e', m.r[cpcemu.F] & 1])

    def state(self):
        return base64.b64encode(bytes(self.m.mem.ram[STATE[0]:STATE[1]])).decode('ascii')

    def mark(self):
        self.events.append(['p'])

    # --- umělé zvuky: volání firmwaru nástrojem -------------------------------
    def call(self, name, address, event, regs, result='F'):
        m = self.m
        self.events.append(event)
        self.inside += 1
        m.call(address, regs=regs, limit_us=2_000_000)
        self.inside -= 1
        value = m.r[cpcemu.F] & 1 if result == 'F' else (m.r[cpcemu.A] if result == 'A' else 0)
        self.events.append(['e', value])
        return value
