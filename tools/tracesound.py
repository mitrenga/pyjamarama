#!/usr/bin/env python3
"""Zvuk originálu zápis po zápisu na port `$FE` → `build/sound/*.json` (M6).

    ./tools/tracesound.py [--list] [záznam …]

★ Zvuk originálu je beeper ve smyčkách, které si program časuje sám
(přerušení jsou zakázaná):

- **efekt `$AFB5`** (BC, DE, HL): tři části – C pulzů s půlvlnou B − H
  po každém, D pulzů s půlvlnou beze změny, E pulzů s půlvlnou B + L po
  každém; pulz `$AFCF` = `$10` a `$00` na port, po každém `DJNZ` přes B
- **šum `$AFE2`** vložené hry: 25 pulzů, délky jsou bajty programu od
  ukazatele `($AFE0)` (`$8000`–`$9BFF` dokola, 50 bajtů na volání)
- **úvodní melodie `$F678`** na titulce (`$17` / `$07` – s bílým rámečkem)
  a **pípnutí `$B499`** menu a definice kláves – mimo hru

Druhý průchod partií `tools/tracerules.py` (všechny jeho záznamy) a celé
dohrané hry (`fullgame` z `tools/traceentities.py`): originál běží sám, kód
bez záplat, a ke každému průchodu se zapíše **každé volání zvuku** – kdy
v průchodu začalo, s čím (BC, DE, HL / ukazatel šumu), **každý zápis na
port** (T-stavy od první instrukce rutiny, bajt) a **délka volání**. Zápisy
do paměti tu nejsou – ty drží `matchrules` / `matchentities`.

Melodie a pípnutí se volají samy (`tune.json`): rutina od vstupu po návrat,
klávesa žádná.

`noise.json` = bajty programu `$8000`–`$9C31`, ze kterých šum bere délky
pulzů (obraz paměti po rozpletení): `tools/matchsound.mjs` jimi nahradí
výplň remaku v úsecích instrukcí.

`index.json`: záznamy, průchody, počty volání a zápisů, kolik času průchodů
zvuk zabírá.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as R                                            # noqa: E402
import traceentities as N                                         # noqa: E402
from skoolkit.simutils import A, PC, T                            # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sound')
TUNE, BEEP = 0xF678, 0xB499
OUT_N = 0xD3
NOISE = (0x8000, 0x9C32)


def scenarios():
    out = dict(R.scenarios())
    full = N.scenarios().get('fullgame')
    if full:
        out['fullgame'] = full
    return out


def record_named(name):
    sc = scenarios()[name]
    saved = R.BOTS
    R.BOTS = dict(saved, **getattr(N, 'BOTS', {}))
    try:
        count = R.record(name, sc, out=OUT, sound=True)[0]
    finally:
        R.BOTS = saved
    return name, count


def routine(address):
    """Rutina zavolaná sama: zápisy na port a délka od vstupu po návrat."""
    sim, mem = S.machine()
    sim.set_tracer(P.Ports())
    r = sim.registers
    writes = []
    t0 = r[T]

    def step(sim, mem):
        if mem.peek(r[PC]) == OUT_N:
            writes.extend([r[T] - t0, r[A]])

    # `stops` se volá před každou instrukcí: slovník, který má každou adresu
    class Every(dict):
        def __len__(self):
            return 1

        def __contains__(self, key):
            return True

        def __getitem__(self, key):
            return step

    S.call(sim, mem, address, stops=Every(), limit=200_000_000)
    return {'address': address, 'length': r[T] - t0, 'writes': writes}


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('names', nargs='*')
    ap.add_argument('--list', action='store_true')
    args = ap.parse_args()
    all_sc = scenarios()
    if args.list:
        for name in all_sc:
            print(name)
        print(len(all_sc), 'zaznamu')
        return
    os.makedirs(OUT, exist_ok=True)

    # bajty programu, ze kterých šum bere délky pulzů: `data/zx/sound.json`
    # nemá ty, které jsou instrukce – nástroji je dodá tenhle soubor
    image = S.L.memory_image()
    json.dump({'address': NOISE[0], 'bytes': S.b64(image[NOISE[0]:NOISE[1]])},
              open(os.path.join(OUT, 'noise.json'), 'w'))

    tune = {'tune': routine(TUNE), 'beep': routine(BEEP)}
    json.dump(tune, open(os.path.join(OUT, 'tune.json'), 'w'))
    for key, item in tune.items():
        print('%-5s $%04X: %d zapisu, %d T = %.2f s'
              % (key, item['address'], len(item['writes']) // 2, item['length'], item['length'] / 3.5e6), flush=True)

    names = args.names or list(all_sc)
    total = 0
    from multiprocessing import Pool
    with Pool(min(6, len(names))) as pool:
        for name, count in pool.imap_unordered(record_named, names, chunksize=1):
            total += count
    if not args.names:
        json.dump({'records': names, 'passes': total}, open(os.path.join(OUT, 'index.json'), 'w'))
    print('%d zaznamu, %d pruchodu -> build/sound/' % (len(names), total))


if __name__ == '__main__':
    main()
