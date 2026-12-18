#!/usr/bin/env python3
"""Data hudby titulky z kazety CPC → `data/cpc/sound.json`.

    ./tools/cpc/tracesound.py && ./tools/cpc/dumpsound.py [--dir data/cpc]

Úseky paměti originálu pro `app/cpc/titleTune.js`:

- seznam obálek `$2080`, kterým start programu `$20C7` plní obálky firmwaru
  (13 obálek hlasitosti, 10 obálek tónu) – čísla a adresy
- hudba `$A563`–`$A740`: tři seznamy dvojic nota – délka (`$A563`, `$A584`,
  `$A665`, konec `$FF`) a tabulka period tónu `$A6E2`; v ní i obálka tónu 9
  (`$A736`) a obálka hlasitosti 12 (`$A73A`), kterými hudba hraje
- bloky `SOUND QUEUE` hudby `$A741`–`$A776`: tři bloky not (kanály A, B, C;
  periodu tónu do nich píše přehrávač) a tři bloky ticha
- obálky `$A777`–`$A7F4` a bloky zvuků hry `$A7F5`–`$A860` (12 po devíti
  bajtech, program jich volá 11 – `tools/cpc/matchsound.mjs`;
  obálka tónu 10 z nich čte svých 16 bajtů)

Kontroluje, že přehrávač četl jen tohle (`build/cpc/sound/reads.json`) a že
adresy v operandech kódu jsou ty, které má převod.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

L = S.L
LIST, LIST_END = 0x2080, 0x20C7
MUSIC, BLOCKS, ENVELOPES, GAME, END = 0xA563, 0xA741, 0xA777, 0xA7F5, 0xA862
STATE = (0xA862, 0xA86B)        # ukazatele a počitadla přehrávače – nastaví je `$A465`
TRACKS = (0xA563, 0xA584, 0xA665)
PERIODS = 0xA6E2
ROUND_TICKS = 1760


def word(m, a):
    return m[a] | m[a + 1] << 8


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--dir', default=L.DATA)
    args = ap.parse_args()
    reads = json.load(open(os.path.join(L.BUILD, 'sound', 'reads.json')))['reads']
    index = json.load(open(os.path.join(L.BUILD, 'sound', 'index.json')))
    m = L.memory_image()
    e = L._expect

    bad = [a for a in reads if not (MUSIC <= a < END or STATE[0] <= a < STATE[1])]
    if bad:
        raise SystemExit('přehrávač četl mimo data hudby: $%04X' % bad[0])
    e(m, 0x20C7, [0x21, LIST & 255, LIST >> 8], 'LD HL,seznam obálek')
    for k, track in enumerate(TRACKS):
        e(m, 0xA465 + 6 * k, [0x21, track & 255, track >> 8, 0x22, 0x62 + 2 * k, 0xA8], 'seznam kanálu')
        e(m, 0xA4BD + 0x3E * k, [0x11, PERIODS & 255, PERIODS >> 8], 'LD DE,tabulka period')
    # délka hudby: seznamy kanálů B a C, kanál A jde jedenáctkrát dokola
    ticks = []
    for track in TRACKS:
        a, n = track, 0
        while m[a] != 0xFF:
            n += m[a + 1]
            a += 2
        ticks.append(n)
    if ticks[1] != ROUND_TICKS or ticks[2] != ROUND_TICKS or ROUND_TICKS % ticks[0]:
        raise SystemExit('hudba nemá délku, kterou čekám: %s' % ticks)
    # seznam obálek: čísla a adresy uvnitř dat
    a, envelopes = LIST, 0
    for _ in range(2):
        while m[a] != 0xFF:
            if not ENVELOPES <= word(m, a + 1) < GAME and not MUSIC <= word(m, a + 1) < BLOCKS:
                raise SystemExit('obálka mimo data: $%04X' % word(m, a + 1))
            envelopes += 1
            a += 3
        a += 1
    if a != LIST_END or envelopes != index['envelopes']:
        raise SystemExit('seznam obálek nekončí na $%04X' % LIST_END)

    S.data_file(os.path.join(args.dir, 'sound.json'),
                'Pyjamarama (CPC): hudba titulky – úseky paměti originálu pro '
                'app/cpc/titleTune.js (tools/cpc/dumpsound.py)',
                [(LIST, LIST_END, 'seznam obálek: číslo a adresa, $FF konec (hlasitost, pak tón)'),
                 (MUSIC, BLOCKS, 'hudba: tři seznamy nota – délka a tabulka period tónu'),
                 (BLOCKS, ENVELOPES, 'bloky SOUND QUEUE hudby: tři noty, tři ticha'),
                 (ENVELOPES, GAME, 'obálky hlasitosti a tónu'),
                 (GAME, END, 'bloky SOUND QUEUE zvuků hry (CPC-M6)')],
                extra={'tune': {'frameUs': index['frameUs'], 'roundTicks': ROUND_TICKS}})
    print('hudba: %d obsluh časovače dokola = %.2f s' % (ROUND_TICKS, ROUND_TICKS * index['frameUs'] / 1e6))


if __name__ == '__main__':
    main()
