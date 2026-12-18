#!/usr/bin/env python3
"""Zvuk originálu C64 zápis po zápisu do registrů SID → `build/c64/sound/*.json` (C64-M6).

    ./tools/c64/tracesound.py [--list] [--vice] [--no-games] [záznam …]

★ Zvuk originálu C64 má dvě části a obě jsou jen zápisy do SID – čip pak
hraje sám, **hlavní smyčku zvuk nedrží** (na ZX ji drží):

- **efekty hry** píše hlavní smyčka: 13 míst kódu, každé šest nebo sedm
  zápisů jednoho hlasu za sebou (hradlo dolů, obálka, kmitočet, hradlo
  nahoru) – sustain 0, zvuk dozní obálkou sám. Přerušení jsou ve hře
  vypnutá (`$4AD8` zastaví časovač), takže časy zápisů jsou dané kódem.
- **hudba** hraje jen na úvodní obrazovce a v ukázkové hře: obsluha IRQ
  `$0AB4` z časovače A CIA 1 (60 Hz), tři hlasy, každý svůj seznam dvojic
  nota – délka (`$0BC8`, `$0BE9`, `$0CCA`), kmitočty z tabulky `$0B82` /
  `$0BA5`; start `$0A6F` vynuluje čip a nastaví hlasitost, tvary vln
  a obálky. Filtr nepoužívá.

Co nástroj zapíše:

- **partie** (`<záznam>.json`): druhý průchod záznamů `tools/c64/tracerules.py`
  (a celé dohrané hry z `traceentities.py`, je-li) – originál běží sám, kód
  bez záplat – a ke každému průchodu `sound` = každý zápis do SID: cyklus od
  začátku průchodu (po instrukci, která zapisuje), registr, bajt, adresa
  další instrukce
- **`tune.json`**: start `$0A6F` a obsluha `$0AB4` volané samy v simulátoru –
  zápisy s cyklem od vstupu (u obsluhy od začátku sekvence přerušení, 7
  cyklů před její první instrukcí) a délka; obsluh tolik, až se stav
  přehrávače (ukazatele a počítadla tří hlasů) zopakuje
- **`chip.json`**: zápisy do SID od vstupu programu po start hry `$4B09`
  (úvod, klávesa, `$4AD8`) – stav čipu, do kterého hra píše efekty
- **`vice.json`** (`--vice`, svědek): originál ve VICE na úvodní obrazovce
  a v ukázkové hře – cyklus každého vstupu do obsluhy `$0AB4` a každý zápis
  do `$D400`–`$D418`; z něj perioda přerušení a hudba nezávisle na simulátoru
- `index.json`: záznamy, průchody, počty zápisů
"""
import argparse, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracerules as R                                            # noqa: E402

L = S.L
OUT = os.path.join(L.BUILD, 'sound')
INIT, IRQ = 0x0A6F, 0x0AB4
# stav přehrávače: počítadla not `$45`–`$47`, ukazatele `$48`, `$4A`, `$4C`
PLAYER = (0x45, 0x46, 0x47, 0x48, 0x4A, 0x4C)
PARK = 0x0334                    # mimo program: `JMP $0334`, odkud se obsluha volá
MAX_IRQS = 200_000


def entities():
    try:
        import traceentities as N
        return N
    except Exception:
        return None


def scenarios():
    out = dict(R.scenarios())
    N = entities()
    if N is not None and os.path.exists(getattr(N, 'FULL_GAME', '')):
        full = N.scenarios().get('fullgame')
        if full:
            out['fullgame'] = full
    return out


def record_named(name):
    sc = scenarios()[name]
    N = entities()
    saved = R.BOTS
    R.BOTS = dict(saved, **getattr(N, 'BOTS', {}))
    try:
        count = R.record(name, sc, out=OUT, sound=True)[0]
    finally:
        R.BOTS = saved
    return name, count


def sid_log(m, t0):
    out = []
    for cycles, register, value in m.sid_log:
        out.extend((cycles - t0, register, value))
    del m.sid_log[:]
    return out


def tune():
    """Start `$0A6F` a obsluha `$0AB4` volané samy, do zopakování stavu."""
    # stroj po startu programu (vektor IRQ v RAM pod KERNALem), časovač stojí
    m = S.at_title()
    c = m.cpu
    c.timer_at = float('inf')
    c.irq_line = False
    del m.sid_log[:]
    t0 = c.cycles
    m.call(INIT)
    init = {'address': INIT, 'length': c.cycles - t0, 'writes': sid_log(m, t0)}
    m.poke(PARK, 0x4C, PARK & 0xFF, PARK >> 8)
    c.pc = PARK
    c.i = False
    seen = {}
    irqs = []
    period = None
    while len(irqs) < MAX_IRQS:
        state = tuple(m.mem[a] for a in PLAYER)
        if state in seen:
            period = (seen[state], len(irqs))
            break
        seen[state] = len(irqs)
        t0 = c.cycles
        m.icr |= 0x81
        c.irq_line = True
        c.irq()
        while c.pc != PARK:
            c.step()
        irqs.append([c.cycles - t0] + sid_log(m, t0))
    if period is None:
        raise SystemExit('stav přehrávače se do %d obsluh nezopakoval' % MAX_IRQS)
    return {'init': init, 'irq': IRQ, 'timer': S.TIMER_A, 'irqs': irqs, 'loop': period}


def start():
    """Zápisy do SID od vstupu programu po start hry – stav čipu pro hru."""
    m = S.Machine()
    m.run(L.ENTRY, stop={S.TITLE_WAIT})
    writes = sid_log(m, 0)[:]
    del m.sid_log[:]
    m.cpu.pc = S.GAME
    m.run(stop={S.MENU_CALL})
    game = sid_log(m, 0)
    regs = [0] * 0x19
    for i in range(0, len(writes), 3):
        regs[writes[i + 1]] = writes[i + 2]
    for i in range(0, len(game), 3):
        regs[game[i + 1]] = game[i + 2]
    # `game`: cyklus od prvního zápisu `$4AD8`, registr, bajt
    return {'title': [writes[i + 1:i + 3] for i in range(0, len(writes), 3)],
            'game': [[game[i] - game[0]] + game[i + 1:i + 3] for i in range(0, len(game), 3)],
            'registers': regs}


def vice(cycles):
    """Svědek: VICE na úvodu a v ukázkové hře, vstupy do obsluhy a zápisy do SID."""
    from c64emu import C64Emu
    e = C64Emu(L.TAPE, project=L.ROOT)
    e.brk(IRQ)
    e.on_break(1, 'g')
    e.cmd('watch store $d400 $d418')
    e.on_break(2, 'g')
    e.go()
    log = os.path.join(OUT, 'vice.log')
    if os.environ.get('PYJ_VICE_LOG'):
        # rozbor hotového záznamu bez nového běhu VICE
        from types import SimpleNamespace
        r = SimpleNamespace(log=open(log).read())
    else:
        r = e.run(cycles=cycles, monlog=log, moncmds=os.path.join(OUT, 'vice.txt'))
    entries, writes = [], []
    lines = r.log.split('\n')
    for i, line in enumerate(lines):
        hit = re.match(r'^\.C:([0-9a-f]{4}) .* A:([0-9A-F]{2}) .*?(\d+)\s*$', line)
        if not hit:
            continue
        pc, value, clock = int(hit.group(1), 16), int(hit.group(2), 16), int(hit.group(3))
        before = lines[i - 1] if i else ''
        if pc == IRQ and 'exec' in before:
            entries.append(clock)
        elif 'store' in before:
            store = re.search(r'store ([0-9a-f]{4})', before)
            # všechny zápisy programu do SID jsou `STA`: bajt je registr A
            writes.append((clock, int(store.group(1), 16) & 0x1F, value))
    return {'entries': entries, 'writes': [list(w) for w in writes]}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--vice', action='store_true', help='jen svědek: hudba ve VICE')
    ap.add_argument('--no-games', action='store_true', help='jen hudba a stav čipu, bez partií')
    ap.add_argument('--seconds', type=float, default=60)
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name in all_sc:
            print(name)
        print(len(all_sc), 'zaznamu')
        return
    os.makedirs(OUT, exist_ok=True)
    if args.vice:
        v = vice(int(args.seconds * 985248) + 270_000_000)
        json.dump(v, open(os.path.join(OUT, 'vice.json'), 'w'))
        print('VICE: %d vstupu do obsluhy, %d zapisu do SID -> build/c64/sound/vice.json'
              % (len(v['entries']), len(v['writes'])))
        return

    t = tune()
    json.dump(t, open(os.path.join(OUT, 'tune.json'), 'w'))
    written = sum((len(i) - 1) // 3 for i in t['irqs'])
    print('start $%04X: %d zapisu, %d cyklu; obsluha $%04X: %d obsluh do zopakovani stavu '
          '(smycka od %d), %d zapisu, delka %d-%d cyklu'
          % (INIT, len(t['init']['writes']) // 3, t['init']['length'], IRQ, len(t['irqs']),
             t['loop'][0], written, min(i[0] for i in t['irqs']), max(i[0] for i in t['irqs'])),
          flush=True)
    s = start()
    json.dump(s, open(os.path.join(OUT, 'chip.json'), 'w'))
    print('stav cipu na startu hry: %d zapisu uvodu, %d zapisu $4AD8' % (len(s['title']), len(s['game'])),
          flush=True)
    if args.no_games:
        return

    names = args.names or list(all_sc)
    total = 0
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for name, count in pool.imap_unordered(record_named, names, chunksize=1):
            total += count
    if not args.names:
        json.dump({'records': names, 'passes': total}, open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/c64/sound/' % (len(names), total))


if __name__ == '__main__':
    main()
