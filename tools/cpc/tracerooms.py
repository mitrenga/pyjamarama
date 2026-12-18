#!/usr/bin/env python3
"""Stavba místností originálu CPC v simulátoru → `build/cpc/rooms/rooms.json`.

    ./tools/cpc/tracerooms.py

Originál běží v simulátoru s ROM firmwaru (`tools/cpc/simlib.py`), kód se
nezáplatuje – místnost a příznaky se nastaví zápisem do dat:

- **start programu** `$2000` → `$202C`: rozbalená tabulka `$0041`, volání
  firmwaru (`start.json`; zvukové obálky `$20C7` jsou věc CPC-M6)
- **start hry v místnosti n** (`$33D0`–`$341C`, všech 30 místností): na
  `$340A` (před `CALL $4457`) se přepíše `$4456`; videopaměť po stavbě
  místnosti (`$340D`) a před kreslením Wallyho (`$341C`), volání firmwaru
  a všechno, co program zapsal
- **varianty s příznakem**: seznam místnosti s kódem `$DE adr` končí, je-li
  bajt na adrese 0 – každá taková místnost i s bajtem 1
- **místnost mimo data originálu** položená do volné paměti `$1F40`: prvek,
  jehož řetězec si barvu nenastaví sám, a `$F4` / `$F3` uvnitř seznamu
- **přechod do další místnosti** (`$4978`): z obrazovky místnosti n do
  místnosti n + 1, po stavbě (`$49A4`, před Wallym) a po panelu `$43EB`;
  originál nestírá

Wally (`$5815`) přijde s CPC-M3: záznam končí před ním a při přechodu se
jeho volání přeskočí tím, že se rutiny volají po částech.

Vedle toho `build/cpc/rooms/reads.json`: adresy, které rutiny četly dřív,
než je zapsaly, a znaky, které tiskly (vstup `tracesprites.py`
a `dumprooms.py`).
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'rooms')
ROOMS = 30
ROOM, LISTS, ELEMENTS = 0x4456, 0x2D4A, 0x2CB6
FREE = 0x1F40           # volná paměť mezi rozbalenou tabulkou a programem
CHANGE, CHANGE_WALLY, PANEL = 0x4978, 0x49A4, 0x43EB


def flags_of(room):
    """Adresy příznaků `$DE adr` v seznamu místnosti."""
    M = S.L.memory_image()
    p = M[LISTS + 2 * room] | M[LISTS + 2 * room + 1] << 8
    out = []
    if M[p] == 0xF5:
        p += 1
    while M[p] != 0xFF:
        if M[p] in (0xF3, 0xF4):
            p += 1
        elif M[p] == 0xDE:
            out.append(M[p + 1] | M[p + 2] << 8)
            p += 3
        else:
            p += 3
    return out


def synthetic():
    """Místnost mimo data originálu, položená do volné paměti: prvek, jehož
    řetězec si barvu nenastaví sám (tiskne se barvou 2 × číslo prvku – v datech
    originálu si ji každý řetězec nastavuje), seznam bez rámu a s `$F4`."""
    M = S.L.memory_image()
    out = {}
    listing = [0xF4, 0x20, 0x60, 0x45, 0xF3, 0x40, 0x80, 0x45, 0xFF]
    string = [0xFB, 0x3C, 0x2C, 0x00, 0x82, 0x01, 0x03, 0xFF, 0x00]
    for n, b in enumerate(listing):
        out[FREE + n] = b
    for n, b in enumerate(string):
        out[FREE + 0x20 + n] = b
    out[LISTS], out[LISTS + 1] = FREE & 255, FREE >> 8
    out[ELEMENTS + 2 * 0x45], out[ELEMENTS + 2 * 0x45 + 1] = (FREE + 0x20) & 255, (FREE + 0x20) >> 8
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    m = S.machine('start')
    m.run(stop={S.INIT_END}, limit_us=10_000_000)
    game = S.at_game()
    start = {'low': S.b64(m.peek(S.UNPACKED[0], S.UNPACKED[1] - S.UNPACKED[0])),
             'calls': S.calls(m), 'video': S.b64(m.video()),
             'operands': [[a, game.mem.ram[a]] for a in S.OPERANDS]}
    json.dump(start, open(os.path.join(OUT, 'start.json'), 'w'))

    rec = S.Recorder(S.at_game)
    for room in range(ROOMS):
        variants = [{}] + [{a: 1} for a in flags_of(room)]
        if room == 0:
            variants.append(synthetic())
        for flags in variants:
            m = rec.reset()
            m.run(stop={S.BUILD_ROOM}, limit_us=5_000_000)
            rec.poke([(ROOM, room)] + list(flags.items()))
            m.run(stop={S.BUILT}, limit_us=5_000_000)
            built = S.b64(m.video())
            m.run(stop={S.WALLY}, limit_us=5_000_000)
            item = dict(kind='start', room=room, flags=[[a, v] for a, v in flags.items()], built=built)
            item.update(rec.result())
            rec.cases.append(item)
            if flags:
                continue
            nxt = (room + 1) % ROOMS
            m.clear()
            rec.poke([(ROOM, nxt)])
            m.call(CHANGE, stop={CHANGE_WALLY})
            built = S.b64(m.video())
            m.call(PANEL)
            item = {'kind': 'change', 'from': room, 'room': nxt, 'built': built}
            item.update(rec.result())
            rec.cases.append(item)
        print('místnost %2d: %d variant' % (room, len(variants)), flush=True)
    rec.save('rooms')


if __name__ == '__main__':
    main()
