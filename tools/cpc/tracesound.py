#!/usr/bin/env python3
"""Zvuk originálu CPC v simulátoru → `build/cpc/sound/`.

    ./tools/cpc/tracesound.py [--no-tune] [--no-firmware] [--no-games] [--keep] [záznam …]

Zvuk dělá **firmware**: program jen volá `SOUND QUEUE` a čip AY-3-8912 řídí
správce zvuku v ROM (obálky hlasitosti a tónu po 1/100 s). Tři záznamy:

**Hudba titulky** (`tune.json`, `--seconds`): originál běží od vstupu `$2000`
bez kláves – obálky zvuku (`$20C7`), titulka s hudbou (`$A465`: časovač
firmwaru po snímku volá `$A49C`) a po ní ukázková hra, přes kterou hudba
hraje dál. Záznam je na dvou místech:

- co udělal program: nastavení obálek (číslo, 16 bajtů) a každé volání
  `SOUND QUEUE` s devíti bajty bloku – to drží převod `app/cpc/titleTune.js`
- co udělal firmware: každý zápis do registru čipu v pořadí – to drží model
  správce zvuku `svision/js/platform/canvas2D/cpc/cpcSoundManager.js`

Události v pořadí: `['t', µs]` obsluha časovače `$A49C`, `['s', µs]` událost
správce zvuku (ROM `$1F03`), `['q', adresa, [9 bajtů]]` volání `SOUND QUEUE`,
`['w', registr, bajt]` zápis do čipu. `reads.json` adresy, které přehrávač
četl dřív, než je zapsal (vstup `tools/cpc/dumpsound.py`), `index.json` čísla.

**Zvuky hry** (`games/<jméno>.json`, CPC-M6): všechny záznamy
`tools/cpc/tracerules.py` znovu – týž běh originálu bez záplat kódu, nástroj
se navíc dívá na zvuk (`tracerules.record(…, sound=…)`, události
`tools/cpc/soundlib.py`: každé přerušení správce zvuku, každé volání
`SOUND QUEUE` s blokem, každý zápis do čipu, konce průchodů, paměť správce
zvuku na začátku a na konci). ≈ 30 min (šest procesů), `--keep` jen chybějící.

**Umělé zvuky** (`firmware.json`): hra používá jen část správce zvuku
(jedenáct z dvanácti bloků `$A7F5`–`$A860`, každý vyprázdní svůj kanál; žádné držení, setkání kanálů ani
obálky čipu). Zbytek dokládají zvuky, které si nástroj vymyslí: losované
obálky hlasitosti a tónu (i úseky s obálkou čipu, absolutní hlasitost
a perioda, opakování), losované bloky (víc kanálů naráz, setkání, držení,
plná fronta, záporná délka) a volání `SOUND RELEASE`, `HOLD`, `CONTINUE`,
`CHECK`, `RESET` – volané rovnou do firmwaru v simulátoru, mezi nimi stroj
běží v `HALT`. Generátor je seedovaný: záznam je vždy stejný.
"""
import argparse, json, os, random, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402
import soundlib                                                   # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sound')
TICKER, TICKER_END, SOUND_EVENT = 0xA49C, 0xA563, 0x1F03
QUEUE, AMPL, TONE = 0xBCAA, 0xBCBC, 0xBCBF
PLAYER = (0xA465, 0xA8A0)
TITLE, DEMO = 0x34E2, 0x3509


def tune(a):

    m = S.machine('start')
    ram = m.mem.ram
    events, envelopes, marks = [], [], {}
    t0 = m.us
    reads = set()
    inside = [False]

    def hl():
        return m.r[cpcemu.H] << 8 | m.r[cpcemu.L]

    def program_call():
        s = m.r[S.SP]
        ret = ram[s] | ram[(s + 1) & 0xFFFF] << 8
        return S.PROGRAM[0] <= ret < S.PROGRAM[1]

    def queue(_):
        m._firmware(m)
        if program_call():
            events.append(['q', hl(), list(ram[hl():hl() + 9])])

    def envelope(kind):
        def trap(_):
            m._firmware(m)
            if program_call():
                envelopes.append([kind, m.r[cpcemu.A], hl(), list(ram[hl():hl() + 16])])
        return trap

    def ticker(_):
        events.append(['t', m.us - t0])
        # co četl přehrávač: jen uvnitř obsluhy
        m.mem.reads.clear()
        m.mem.written.clear()
        inside[0] = True

    def ticker_end(_):
        if inside[0]:
            reads.update(x for x in m.mem.reads if PLAYER[0] <= x < PLAYER[1])
            inside[0] = False

    def sound_event(_):
        if m.mem.lower_on:
            events.append(['s', m.us - t0])

    def mark(name):
        def trap(_):
            marks.setdefault(name, m.us - t0)
        return trap

    m.traps[QUEUE] = queue
    m.traps[AMPL] = envelope('ampl')
    m.traps[TONE] = envelope('tone')
    m.traps[TICKER] = ticker
    m.traps[0xA562] = ticker_end
    m.traps[SOUND_EVENT] = sound_event
    m.traps[TITLE] = mark('title')
    m.traps[DEMO] = mark('demo')
    m.on_psg = lambda _, r, v: events.append(['w', r, v])
    m.run_us(int(a.seconds * 1_000_000))

    # obsluha časovače čte i bloky, které si sama přepisuje (tón noty)
    code = S.code_bytes()
    reads -= code
    ticks = [e[1] for e in events if e[0] == 't']
    sounds = [e[1] for e in events if e[0] == 's']
    gaps = [b - x for x, b in zip(ticks, ticks[1:])]
    index = {
        'seconds': a.seconds,
        'events': len(events),
        'tickers': len(ticks),
        'soundEvents': len(sounds),
        'queued': sum(1 for e in events if e[0] == 'q'),
        'writes': sum(1 for e in events if e[0] == 'w'),
        'envelopes': len(envelopes),
        'firstTickerUs': ticks[0],
        'tickerUsMean': (ticks[-1] - ticks[0]) / (len(ticks) - 1),
        'tickerUsMin': min(gaps), 'tickerUsMax': max(gaps),
        'titleUs': marks.get('title'), 'demoUs': marks.get('demo'),
        'frameUs': 312 * 64,
    }
    json.dump({'envelopes': envelopes, 'events': events}, open(os.path.join(OUT, 'tune.json'), 'w'))
    json.dump({'reads': sorted(reads)}, open(os.path.join(OUT, 'reads.json'), 'w'))
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), indent=1)
    print('%d událostí za %.0f s: %d obsluh časovače, %d událostí správce zvuku, '
          '%d volání SOUND QUEUE, %d zápisů do čipu, %d obálek'
          % (len(events), a.seconds, len(ticks), len(sounds), index['queued'], index['writes'],
             len(envelopes)))
    print('obsluha časovače po %.1f µs (%d – %d), první %d µs; ukázka od %s µs'
          % (index['tickerUsMean'], min(gaps), max(gaps), ticks[0], marks.get('demo')))
    print('přehrávač četl: %s' % ' '.join('$%04X-$%04X' % (x, y - 1) for x, y in S.segments(reads)))


# --- zvuky hry ------------------------------------------------------------------

GAMES = os.path.join(OUT, 'games')


def game(name):
    import tracerules as T
    return T.record(name, T.scenarios()[name], sound=GAMES)


def games(a):
    import tracerules as T
    from multiprocessing import Pool
    os.makedirs(GAMES, exist_ok=True)
    all_sc = T.scenarios()
    names = a.names or list(all_sc)
    if a.keep:
        names = [n for n in names if not os.path.exists(os.path.join(GAMES, n + '.json'))]
    S.at_game()
    if names:
        with Pool(min(6, len(names))) as pool:
            for r in pool.imap_unordered(game, names, chunksize=1):
                print('%-14s %5d průchodů' % (r['name'], r['passes']), flush=True)
    for file in os.listdir(GAMES):
        if file[:-5] not in all_sc:
            os.remove(os.path.join(GAMES, file))
    missing = [n for n in all_sc if not os.path.exists(os.path.join(GAMES, n + '.json'))]
    if missing:
        print('souhrn až se všemi záznamy; chybí %d' % len(missing))
        return
    total = {'records': list(all_sc), 'passes': 0, 'queued': 0, 'writes': 0, 'interrupts': 0, 'inside': 0,
             'us': 0, 'blocks': {}}
    for n in all_sc:
        r = json.load(open(os.path.join(GAMES, n + '.json')))
        total['passes'] += r['passes']
        total['us'] += r['us']
        inside = False
        for e in r['events']:
            if e[0] == 'q':
                total['queued'] += 1
                total['blocks'][str(e[1])] = total['blocks'].get(str(e[1]), 0) + 1
                inside = True
            elif e[0] == 'e':
                inside = False
            elif e[0] == 'w':
                total['writes'] += 1
            elif e[0] == 'i':
                total['interrupts'] += e[1]
                if inside:
                    total['inside'] += e[1]
    json.dump(total, open(os.path.join(OUT, 'games.json'), 'w'), indent=1)
    print('zvuky hry: %d záznamů, %d průchodů, %d volání SOUND QUEUE (%d bloků), %d zápisů do čipu, '
          '%d přerušení, z toho %d uvnitř volání'
          % (len(all_sc), total['passes'], total['queued'], len(total['blocks']), total['writes'],
             total['interrupts'], total['inside']))


# --- umělé zvuky ----------------------------------------------------------------

IDLE, BLOCK, BYTES = 0x4000, 0x4100, 0x4110
CASES = 480
PROFILES = ('plain', 'sync', 'chip', 'wild')


def ampl_envelope(rng, profile):
    out = [rng.choice([0, 1, 1, 2, 2, 3, 4, 5])]
    for _ in range(5):
        kind = rng.random()
        pause = rng.choice([1, 1, 1, 2, 2, 3, 4, 6, 0 if profile == 'wild' else 2])
        if profile in ('chip', 'wild') and kind < 0.25:
            out += [0x80 | rng.randrange(16), rng.randrange(256), rng.randrange(4)]
        elif kind < 0.45:
            out += [0, rng.randrange(16), pause]
        else:
            out += [rng.randrange(1, 13), rng.randrange(-3, 4) & 255, pause]
    return out


def tone_envelope(rng, profile):
    out = [rng.choice([1, 1, 2, 2, 3, 4, 5, 0]) | (0x80 if rng.random() < 0.35 else 0)]
    for _ in range(5):
        kind = rng.random()
        pause = rng.choice([1, 1, 2, 2, 3, 5, 0 if profile == 'wild' else 1])
        if kind < 0.2:
            out += [0xF0 | rng.randrange(16), rng.randrange(256), pause]
        else:
            out += [rng.choice([0, 1, 2, 3, 5, 8]), rng.randrange(-6, 7) & 255, pause]
    return out


def block(rng, profile):
    sync = profile in ('sync', 'wild')
    channels = rng.choice([1, 2, 4, 1, 2, 4, 3, 5, 6, 7] if profile != 'plain' else [1, 2, 4, 1, 2, 4, 7])
    status = channels
    if sync and rng.random() < 0.35:
        status |= rng.randrange(1, 8) << 3
    if sync and rng.random() < 0.2:
        status |= 0x40
    if rng.random() < (0.3 if sync else 0.5):
        status |= 0x80
    period = rng.choice([0, 0, rng.randrange(1, 4096), rng.randrange(1, 300), rng.randrange(1, 4096)])
    duration = rng.choice([0, 0, 1, rng.randrange(2, 60), rng.randrange(2, 20), 0xFFFF, 0xFFFE, 0xFFFD,
                           rng.randrange(60, 400)])
    return [status, rng.randrange(16), rng.choice([0, 0, rng.randrange(16), rng.randrange(1, 16)]),
            period & 255, period >> 8, rng.choice([0, 0, 0, rng.randrange(1, 32)]), rng.randrange(16),
            duration & 255, duration >> 8]


def firmware_case(number):
    rng = random.Random(0x1984 + number)
    profile = PROFILES[number % len(PROFILES)]
    m = S.at_init()
    m.poke(IDLE, 0xFB, 0x76, 0x10, 0xFD, 0xC9)          # EI / HALT / DJNZ HALT / RET
    log = soundlib.SoundLog(m, program=False)
    if number % 5 == 4:
        # jen obálky programu
        pass
    else:
        for n in range(1, 16):
            if rng.random() < 0.8:
                data = ampl_envelope(rng, profile)
                m.poke(BYTES, *data)
                log.call('ampl', soundlib.AMPL, ['c', 'ampl', n, data], {'A': n, 'HL': BYTES})
            if rng.random() < 0.8:
                data = tone_envelope(rng, profile)
                m.poke(BYTES, *data)
                log.call('tone', soundlib.TONE, ['c', 'tone', n, data], {'A': n, 'HL': BYTES})
    del log.events[:]
    state0 = log.state()
    sync = profile in ('sync', 'wild')
    for _ in range(rng.randrange(30, 70)):
        op = rng.random()
        if op < 0.42:
            data = block(rng, profile)
            m.poke(BLOCK, *data)
            log.call('queue', soundlib.QUEUE, ['q', BLOCK, data], {'HL': BLOCK})
        elif op < 0.78:
            n = rng.choice([1, 1, 2, 3, 3, 5, 8, 13, 21, 40, 90])
            m.call(IDLE, regs={'B': n}, limit_us=5_000_000)
        elif op < 0.84:
            mask = rng.randrange(8)
            log.call('check', soundlib.CHECK, ['c', 'check', mask], {'A': mask}, result='A')
        elif op < 0.90 and sync:
            mask = rng.randrange(8)
            log.call('release', soundlib.RELEASE, ['c', 'release', mask], {'A': mask}, result=None)
        elif op < 0.94 and sync:
            log.call('hold', soundlib.HOLD, ['c', 'hold'], {})
        elif op < 0.98 and sync:
            log.call('continue', soundlib.CONTINUE, ['c', 'continue'], {}, result=None)
        elif op > 0.995:
            log.call('reset', soundlib.RESET, ['c', 'reset'], {}, result=None)
        elif rng.random() < 0.3:
            # obálka uprostřed: i číslo mimo rozsah
            n = rng.choice([0, 16, 200] + list(range(1, 16)))
            kind = rng.choice(['ampl', 'tone'])
            data = ampl_envelope(rng, profile) if kind == 'ampl' else tone_envelope(rng, profile)
            m.poke(BYTES, *data)
            log.call(kind, soundlib.AMPL if kind == 'ampl' else soundlib.TONE, ['c', kind, n, data],
                     {'A': n, 'HL': BYTES})
    m.call(IDLE, regs={'B': rng.choice([3, 30, 120])}, limit_us=5_000_000)
    return {'name': '%s%03d' % (profile, number), 'state0': state0, 'state1': log.state(),
            'events': log.events}


def firmware(a):
    from multiprocessing import Pool
    S.at_init()
    with Pool(6) as pool:
        cases = pool.map(firmware_case, range(CASES), chunksize=4)
    count = lambda kind: sum(1 for c in cases for e in c['events'] if e[0] == kind)
    names = {}
    for c in cases:
        for e in c['events']:
            if e[0] == 'c':
                names[e[1]] = names.get(e[1], 0) + 1
    json.dump({'cases': cases}, open(os.path.join(OUT, 'firmware.json'), 'w'), separators=(',', ':'))
    print('umělé zvuky: %d případů, %d volání SOUND QUEUE, %d zápisů do čipu, %d událostí správce zvuku; %s'
          % (len(cases), count('q'), count('w'), count('s'),
             ', '.join('%s %d' % kv for kv in sorted(names.items()))))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*', help='jen tyhle záznamy her')
    ap.add_argument('--seconds', type=float, default=80)
    ap.add_argument('--no-tune', action='store_true')
    ap.add_argument('--no-firmware', action='store_true')
    ap.add_argument('--no-games', action='store_true')
    ap.add_argument('--keep', action='store_true', help='jen záznamy her, které chybí')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    if not a.no_tune and not a.names:
        tune(a)
    if not a.no_firmware and not a.names:
        firmware(a)
    if not a.no_games:
        games(a)


if __name__ == '__main__':
    main()
