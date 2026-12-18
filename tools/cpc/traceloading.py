#!/usr/bin/env python3
"""Nahrávání kazety CPC v simulátoru → `build/cpc/loading/*.json`.

    ./tools/cpc/traceloading.py

Dvě věci:

**Obrazovky** (`screens.json`): stroj po zapnutí, `RUN"` (CTRL + malý
ENTER), klávesa po výzvě, soubor `PYJ` čtený firmwarem, BASIC, druhý soubor
a oba bloky zavaděče originálu – celé jako `mksnapshot.py`. Každých 20 ms se
vezme videopaměť, režim, pera a rámeček; do záznamu jde každá **změna**
s časem. Z toho je vidět, co která část kazety na obrazovce udělá a kdy.

**Zavaděč originálu `$100E`** (`<případ>.json`): běží v simulátoru a páska
mu chodí pulz po pulzu. Čas je v mikrosekundách stroje od vstupu `$100E`,
páska v jednotkách 1/7 µs od zapnutí motoru (`OUT` na `$101D`). Zaznamená se
každý uložený bajt s časem (`LD (IX+0),L` na `$1099`), okamžiky fází a konec:

- `screen`: první blok kazety (kód úvodní obrazovky, 2 162 B)
- `program`: druhý blok (program, 34 976 B) – parametry přepsané kódem
  úvodní obrazovky `$2862`
- `badsum`: první blok s jedním bitem obráceným → součet nesedí
- `timeout`: v datech chybí hrany → počitadlo B přeteče
- `shortpilot`: krátký pulz v pilotu → hledání pilotu znovu
- `glitch`: dvojice hran hustších než obrátka čtecí smyčky v pilotu i datech
- `edges`: bity se šířkami kolem prahu jedničky
- `pilot<µs>`, `sync<µs>`: dvojice pulzů pilotu a první krátký pulz se
  šířkou kolem prahu smyčky (umělé pásky mají mezeru před pilotem 3 ms)

★ Zavaděč chybu nehlásí: při špatném součtu i přetečení vypne motor a skočí
na `$2000` stejně (`$10EC` → `CALL $10DA`).

? Simulátor čte pásku (`IN` portu B) v mikrosekundě, kdy instrukce začíná;
stroj o necelé tři později.
"""
import json, multiprocessing, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402

OUT = os.path.join(L.BUILD, 'loading')
LOADER, MOTOR_ON, STORE, FAIL = 0x100E, 0x101D, 0x1099, 0x10EC
MARKS = {0x104F: 'pilot', 0x105E: 'sync', 0x1070: 'data', 0x10C6: 'sum', FAIL: 'failed'}
KINDS = (['screen', 'program', 'badsum', 'timeout', 'shortpilot', 'glitch', 'edges']
         + ['pilot%d' % w for w in [380, 470] + list(range(396, 446, 2))]
         + ['sync%d' % w for w in [200, 300] + list(range(230, 282, 2))])
REAL = ('screen', 'program', 'badsum', 'timeout')
KEY_CTRL, KEY_ENTER, KEY_SPACE = 23, 6, 47


def tape():
    return cpcemu.cdt_pulses(L.all_blocks())[0]


def widths(kind, m, pulses):
    """Pulzy pásky od polohy stroje `m` – pro případ `kind` upravené."""
    m._tape_sync()
    i = m.tape_index
    p = [m.tape_left] + list(pulses[i + 1:])
    if kind in ('screen', 'program'):
        return p
    t = L.turbo_blocks()[0]['timing']
    zero, one, pilot = t['zero'] * 2, t['one'] * 2, t['pilot'] * 2
    # mezera a zbytek pásky před blokem, pilot, dva pulzy synchronizace
    lead = p.index(t['sync1'] * 2, 1) + 2
    p = p[:lead + 2 * 8 * (L.loader_params()['count'] + 2) + 1]
    if kind == 'badsum':
        k = lead + 2 * (8 * 700 + 3)
        p[k] = p[k + 1] = one if p[k] == zero else zero
    elif kind == 'timeout':
        k = lead + 2 * (8 * 300 + 5)
        p[k:k + 3] = [sum(p[k:k + 3]) + 9000 * 7]
    elif kind == 'shortpilot':
        # krátký pulz mezi 256 dvojicemi pilotu (po vteřině ustálení)
        p[700] = zero
        del p[lead + 2 * 8 * 200:]
        p += [9000 * 7] * 3
    elif kind == 'glitch':
        # dvě hrany 3 µs od sebe: čtecí smyčka (15 µs na obrátku) je nevidí
        for k in (lead + 2 * 8 * 130 + 7, lead + 2 * 8 * 90 + 1, lead + 2 * 8 * 50, 601, 600):
            w = p[k]
            p[k:k + 1] = [w // 2, 21, w - w // 2 - 21]
        del p[lead + 6 + 2 * 8 * 260:]
        p += [9000 * 7] * 3
    else:
        # umělé pásky: mezera před pilotem jen 3 ms
        gap = p.index(max(p[:lead]))
        p[gap] = 3000 * 7
        if kind == 'edges':
            # bity kolem prahu jedničky
            del p[lead:]
            for n in range(96):
                for b in range(8):
                    w = (300 + (n * 11 + b * 29) % 260) * 7
                    p += [w, w]
        elif kind.startswith('pilot'):
            # dvojice pulzů pilotu kolem prahu: kratší začne hledání znovu
            p[gap + 1200] = p[gap + 1201] = int(kind[5:]) * 7
            del p[lead + 2 * 8 * 40:]
        elif kind.startswith('sync'):
            # první krátký pulz kolem prahu konce pilotu
            p[lead - 2] = int(kind[4:]) * 7
            del p[lead + 2 * 8 * 40:]
        else:
            raise ValueError(kind)
        p += [9000 * 7] * 3
    return p


def one(kind):
    pulses = tape()
    block = 'screen' if kind == 'program' else 'loader'
    m = S.machine(block, track=False)
    m.run(stop={LOADER}, limit_us=5_000_000)
    p = widths(kind, m, pulses)
    m.tape = [0] * m.tape_index + p
    m.tape_left = p[0]
    t0 = m.us
    out = {'kind': kind, 'level': m.tape_level, 'motor': m.motor,
           'params': params(m), 'marks': {}, 'storeUs': [], 'stored': []}
    ram = m.mem.ram

    def mark(mm, pc):
        name = MARKS[pc]
        if name not in out['marks']:
            out['marks'][name] = mm.us - t0

    for pc in MARKS:
        m.traps[pc] = lambda mm, pc=pc: mark(mm, pc)
    m.traps[MOTOR_ON] = lambda mm: out.__setitem__('motorUs', mm.us - t0)
    m.traps[STORE] = lambda mm: (out['storeUs'].append(mm.us - t0), out['stored'].append(mm.r[cpcemu.L]))
    m.step()
    try:
        # umělá páska nemusí zavaděč dovést do konce: ten pak hledá pilot napořád
        m.run(stop={L.ENTRY}, limit_us=400_000_000 if kind in REAL else sum(p) // 7 + 3_000_000)
        out['endUs'] = m.us - t0
    except cpcemu.Limit:
        out['endUs'] = None
        out['limitUs'] = m.us - t0
    used = m.tape_index - (len(m.tape) - len(p)) + 2
    out.update(widths=p[:used], motorEnd=m.motor,
               registers={'b': m.r[cpcemu.B], 'c': m.r[cpcemu.C], 'h': m.r[cpcemu.H], 'l': m.r[cpcemu.L],
                          'de': m.r[cpcemu.D] << 8 | m.r[cpcemu.E]})
    out['stored'] = S.b64(out['stored'])
    json.dump(out, open(os.path.join(OUT, kind + '.json'), 'w'))
    return kind, len(out['storeUs']), out['marks'], out['endUs']


def params(m):
    """Čísla zavaděče z operandů jeho kódu na `$1000`, jak je má stroj teď."""
    ram = m.mem.ram
    return L.loader_numbers(ram)


def screens():
    """Celé nahrání: každá změna obrazu s časem."""
    pulses = tape()
    m = S.Game(track=False, tape=pulses)
    shots, last = [], None
    events = [(1_500_000, 'press', (KEY_CTRL, KEY_ENTER)), (1_600_000, 'release', ()),
              (2_000_000, 'press', (KEY_SPACE,)), (2_100_000, 'release', ())]
    stops, entries = [], [0]
    m.traps[L.ENTRY] = lambda mm: (stops.append(mm.us), entries.__setitem__(0, entries[0] + 1))
    m.traps[LOADER] = lambda mm: stops.append(-mm.us)
    step = 20_000
    while entries[0] < 3:
        for at, what, keys in events:
            if m.us <= at < m.us + step:
                m.run_us(at - m.us)
                m.press(*keys) if what == 'press' else m.release()
        m.run_us(step - m.us % step)
        shot = (bytes(m.video()), m.mode, tuple(m.inks))
        if shot != last:
            last = shot
            shots.append({'us': m.us, 'mode': m.mode,
                          'inks': [cpcemu.HARDWARE_TO_FIRMWARE[i] for i in m.inks[:16]],
                          'border': cpcemu.HARDWARE_TO_FIRMWARE[m.inks[16]],
                          'motor': m.motor, 'video': S.b64(shot[0])})
    json.dump({'shots': shots, 'entries': [s for s in stops if s > 0],
               'loaders': [-s for s in stops if s < 0], 'keys': [[a, w, list(k)] for a, w, k in events]},
              open(os.path.join(OUT, 'screens.json'), 'w'))
    return 'screens', len(shots), [s['us'] for s in shots]


def run(kind):
    return screens() if kind == 'screens' else one(kind)


def main():
    os.makedirs(OUT, exist_ok=True)
    kinds = sys.argv[1:] or KINDS + ['screens']
    with multiprocessing.Pool(6) as pool:
        for r in pool.imap_unordered(run, kinds):
            print(*r, flush=True)


if __name__ == '__main__':
    main()
