#!/usr/bin/env python3
"""Ukázková hra originálu CPC v simulátoru → `build/cpc/demo/`.

    ./tools/cpc/tracedemo.py

Originál běží od vstupu `$2000` bez kláves a **bez záplat kódu**: titulka
(`$34E2`, hudba, 32 000 pohledů na klávesnici) a po ní ukázková hra
`$3509` – stav nové hry, místnost 1, Wally na (`$08`, `$48`) a smyčka
`$3533` nad skriptem `$3609`: bajt na průchod (0 nic, 1 vlevo, 2 vpravo,
3 skok, `$FF` místnost a poloha, `$FE` / `$FC` výměna předmětu, `$FD`
konec → titulka `$34E5`), Wally `$5875`, rutina místnosti `$464E`, čekání
na snímek `$5FB7`, klávesnice `$357E`.

Hranice průchodu je `$353B` (plná sklenice skáče ze `$3533` na ztrátu
života `$3E55`, ta zahodí zásobník a vrací se na `$353B`). Záznam:

- `before`: paměť `$0040`–`$A89F`, videopaměť, pera a rámeček na `$3509`
- `start`: co se změnilo po první `$353B`
- `passes`: po každém průchodu změněné bajty paměti (`w`) a videopaměti
  (`v`), události v pořadí (`e`: `['i', pero, barva, barva]` SCR SET INK,
  `['f']` MC WAIT FLYBACK, `['r', bajt]` čtení registru R) a čas v µs
- `reads.json`: adresy dat čtené dřív, než je ukázka zapsala; `state` = ty,
  které mají na `$3509` jinou hodnotu než kazeta
- `index.json`: čísla – průchody, časy, pokrytí kódu ukázky
"""
import json, os, statistics, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

OUT = os.path.join(S.L.BUILD, 'demo')
TITLE, DEMO, PASS, END = 0x34E5, 0x3509, 0x353B, 0x34E5
RAM = (0x0040, 0xA465)          # nad tím je přehrávač hudby, který běží z přerušení
R_READS = (0x4767, 0x5510, 0x5B36, 0x603D)      # LD A,R
SET_INK, FLYBACK = 0xBC32, 0xBD19
FRAME_US = 312 * 64


def main():
    os.makedirs(OUT, exist_ok=True)
    m = S.machine('start')
    ram = m.mem.ram
    f = cpcemu.HARDWARE_TO_FIRMWARE
    t0 = m.us
    m.run(stop={TITLE}, limit_us=10_000_000)
    title_at = m.us
    m.run(stop={DEMO}, limit_us=60_000_000)
    demo_at = m.us

    def colours():
        return {'inks': [f[i] for i in m.inks[:16]], 'border': f[m.inks[16]], 'mode': m.mode}

    before = dict(colours(), ram=S.b64(ram[RAM[0]:RAM[1]]), video=S.b64(m.video()))
    m.clear()
    m.pcs = set()
    events = []

    def program_call():
        s = m.r[S.SP]
        ret = ram[s] | ram[(s + 1) & 0xFFFF] << 8
        return S.PROGRAM[0] <= ret < S.PROGRAM[1]

    def ink(_):
        if program_call():
            events.append(['i', m.r[cpcemu.A], m.r[cpcemu.B], m.r[cpcemu.C]])

    def flyback(_):
        if program_call():
            events.append(['f'])

    def r_read(_):
        events.append(['r', m.r[cpcemu.A]])

    m.traps[SET_INK] = ink
    m.traps[FLYBACK] = flyback
    for a in R_READS:
        m.traps[a + 2] = r_read

    def step(stop):
        """Běh po další hranici; vrátí, co se změnilo."""
        old, old_video, at = bytes(ram[RAM[0]:RAM[1]]), m.video(), m.us
        del events[:]
        # z hranice se nejdřív vykročí
        m.step()
        m.run(stop=stop, limit_us=60_000_000)
        new, video = ram[RAM[0]:RAM[1]], m.video()
        return dict(colours(),
                    w=[[RAM[0] + i, new[i]] for i in range(len(old)) if old[i] != new[i]],
                    v=[[i, video[i]] for i in range(len(video)) if old_video[i] != video[i]],
                    e=[list(e) for e in events], us=m.us - at, pc=m.r[S.PC])

    m.run(stop={PASS}, limit_us=60_000_000)
    new, video = ram[RAM[0]:RAM[1]], m.video()
    old, old_video = S.base64.b64decode(before['ram']), S.base64.b64decode(before['video'])
    start = dict(colours(),
                 w=[[RAM[0] + i, new[i]] for i in range(len(old)) if old[i] != new[i]],
                 v=[[i, video[i]] for i in range(len(video)) if old_video[i] != video[i]],
                 e=[list(e) for e in events], us=m.us - demo_at)
    passes = []
    while True:
        p = step({PASS, END})
        passes.append(p)
        if p['pc'] == END:
            break
        if len(passes) > 5000:
            raise SystemExit('ukázka nekončí')
    demo_us = m.us - demo_at

    # data: čtené dřív než zapsané, bez instrukcí; stav = jiné než kazeta
    image = S.L.memory_image()
    code = S.code_bytes()
    reads = sorted(a for a in m.mem.reads - code if RAM[0] <= a < RAM[1])
    start_ram = S.base64.b64decode(before['ram'])
    state = [[a, start_ram[a - RAM[0]]] for a in reads
             if start_ram[a - RAM[0]] != (image[a] if a >= S.PROGRAM[0] else 0)]
    low = [a for a in reads if a < S.PROGRAM[0]]
    # operandy instrukcí, které ukázka četla jako data dřív, než je zapsala
    # (kód se sám přepisuje): ty, které program za běh titulky změnil
    operands = [[a, start_ram[a - RAM[0]]] for a in sorted(m.mem.reads & code)
                if S.PROGRAM[0] <= a < RAM[1] and start_ram[a - RAM[0]] != image[a]]

    executed = {a for a in m.pcs if S.PROGRAM[0] <= a < RAM[1]}
    us = [p['us'] for p in passes]
    frames = [round(u / FRAME_US) for u in us]
    waits = [sum(1 for e in p['e'] if e[0] == 'f') for p in passes]
    index = {
        'passes': len(passes),
        'titleUs': demo_at - title_at, 'demoUs': demo_us, 'startUs': start['us'],
        'passUsMedian': statistics.median(us), 'passUsMean': sum(us) / len(us),
        'frames': sum(frames), 'waits': sum(waits),
        'executed': len(executed),
        'randoms': sum(1 for p in passes for e in p['e'] if e[0] == 'r'),
        'inks': sum(1 for p in passes for e in p['e'] if e[0] == 'i'),
        'written': len({w[0] for p in passes for w in p['w']} | {w[0] for w in start['w']}),
        'lowReads': len(low),
    }
    json.dump({'before': before, 'start': start, 'passes': passes},
              open(os.path.join(OUT, 'demo.json'), 'w'))
    json.dump({'reads': reads, 'state': state, 'operands': operands, 'executed': sorted(executed)},
              open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), indent=1)
    print('titulka %.2f s, ukázka %.2f s: %d průchodů (medián %.1f ms, průměr %.1f ms), '
          '%d snímků, %d čekání na snímek'
          % (index['titleUs'] / 1e6, demo_us / 1e6, len(passes), index['passUsMedian'] / 1e3,
             index['passUsMean'] / 1e3, index['frames'], index['waits']))
    print('provedeno %d instrukcí programu, %d čtení R, %d nastavení pera, zapsáno %d adres'
          % (len(executed), index['randoms'], index['inks'], index['written']))
    print('čtená data: %s' % ' '.join('$%04X-$%04X' % (a, b - 1) for a, b in S.segments(reads)))
    print('stav jiný než kazeta: %s' % ' '.join('$%04X=%02X' % (a, v) for a, v in state if a >= S.PROGRAM[0]))
    print('operandy jiné než kazeta: %s' % ' '.join('$%04X=%02X' % (a, v) for a, v in operands))
    # čekání na snímek proti snímkům
    import collections
    c = collections.Counter(zip(waits, frames))
    print('čekání → snímky průchodu: %s' % ' '.join('%d→%d:%d' % (w, fr, n) for (w, fr), n in sorted(c.items())))


if __name__ == '__main__':
    main()
