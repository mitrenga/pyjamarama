#!/usr/bin/env python3
"""Úvodní obrázek: kazeta × uložený soubor × videopaměť po nahrání × kopie,
kterou si program schová.

    ./tools/matchloading.py [--write]

Obrázek je na kazetě v prvním turbo bloku jako **holých 6912 B videopaměti**
+ bajt součtu a zavaděč ho nahrává rovnou na obrazovku od `$4000`
(`sources/docs/tape_layout.md`). `--write` ho uloží jako
`sources/media/screens/loading_screen.scr` + `.png`. Kontroly:

1. uložený `.scr` proti bloku z kazety (6912 B),
2. blok proti videopaměti **simulovaného nahrání** pulz po pulzu na vstupu
   `$FC89` (`build/pyjamarama-loaded.z80`) – celá videopaměť, po textu
   `LOADING` z BASICu v ní nic nezbude,
3. blok proti videopaměti na startu programu `$8200`
   (`build/pyjamarama.z80`) – rozpletení obrázek jen čte,
4. blok z kazety Trade Copy proti bloku předlohy,
5. ★ program si obrázek hned na startu zkopíruje na `$64FF`–`$7FFE`
   (`LDIR` na `$8200`) a z kopie ho později vrací: blok proti téhle kopii
   ve **snapshotu nahrávky RZX** (jiný emulátor, jiné sestavení programu,
   snapshot stojí v menu – obrazovka už je přepsaná, kopie ne). ★ Nahrávka
   vznikla z **přeuložené kopie** se standardními bloky (`Pyjama2`,
   `Pyjama3` v jejím BASICu): ROM při nahrávání vytiskla přes obrázek na
   řádek 3 hlášení `Bytes: Pyjama3` (17 buněk, atribut `$3F` – bílá na bílé)
   a program si ho zkopíroval s obrázkem. Mimo těch 17 buněk musí kopie
   sedět s blokem, v nich s hlášením složeným z fontu ROM.
"""
import argparse, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L   # noqa: E402
sys.path.insert(0, L.RETRO)
from scr2png import scr_to_rgb, write_png   # noqa: E402

SCR = os.path.join(L.ROOT, 'sources', 'media', 'screens', 'loading_screen.scr')
N = 6912


def screen_copy(mem):
    """(adresa kopie, délka) z operandů `LD HL,$4000 : LD DE,nn : LD BC,nn :
    LDIR` na startu programu."""
    a = L.ENTRY
    L._expect(mem, a, [0x21, 0x00, 0x40, 0x11], 'start: kopie obrazku')
    L._expect(mem, a + 6, [0x01], 'start: kopie obrazku')
    L._expect(mem, a + 9, [0xED, 0xB0], 'start: kopie obrazku')
    return L._word(mem, a + 4), L._word(mem, a + 7)


RZX_MESSAGE_ROW, RZX_MESSAGE_ATTR = 3, 0x3F


def rzx_message(ram):
    """Hlášení ROM, které má přeuložená kopie v obrázku: jméno bloku se bere
    z hlavičky, která zůstala v paměti snapshotu (pracovní oblast ROM)."""
    k = ram.find(b'Pyjama3   ')
    assert k >= 0, 'jmeno bloku ve snapshotu RZX neni'
    msg = 'Bytes: ' + ram[k:k + 10].decode('ascii')
    cells = []
    for col in range(len(msg)):
        cells += [(line << 8) | (RZX_MESSAGE_ROW << 5) | col for line in range(8)]
        cells.append(6144 + RZX_MESSAGE_ROW * 32 + col)
    return msg, sorted(cells)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--write', action='store_true')
    args = ap.parse_args()
    pic = L.loading_screen()
    if args.write:
        os.makedirs(os.path.dirname(SCR), exist_ok=True)
        open(SCR, 'wb').write(pic)
        write_png(SCR[:-4] + '.png', scr_to_rgb(pic), 256, 2)
        print('zapsano %s + .png' % SCR)
    checks = fails = 0

    def report(name, a, b, cells=range(N)):
        nonlocal checks, fails
        d = [i for i in cells if a[i] != b[i]]
        checks += len(cells)
        fails += len(d)
        print('%-70s %5d kontrol, %d rozdilu' % (name, len(cells), len(d)))

    if os.path.exists(SCR):
        report('1. loading_screen.scr x blok kazety', open(SCR, 'rb').read(), pic)
    else:
        print('1. chybi %s (--write)' % SCR)
    for p in (L.SNAPSHOT_LOADED, L.SNAPSHOT):
        if not os.path.exists(p):
            sys.exit('chybi %s - spust tools/mksnapshot.sh' % p)
    report('2. blok x videopamet po nahrani (vstup $%04X)' % L.ENTRY_LOADED,
           pic, L.ram(L.SNAPSHOT_LOADED))
    report('3. blok x videopamet na startu programu $%04X' % L.ENTRY, pic, L.ram(L.SNAPSHOT))
    if os.path.exists(L.TAPE_TRADE):
        report('4. blok kazety Trade Copy x blok predlohy', L.loading_screen(L.TAPE_TRADE), pic)
    else:
        print('4. chybi %s' % L.TAPE_TRADE)
    copy, length = screen_copy(L.memory_image())
    assert length == N, length
    if os.path.exists(L.RZX):
        ext, data = L.rzx_snapshot()
        ram, info = L.snapshot_from_bytes(data, ext)
        kept = ram[copy - 0x4000:]
        msg, cells = rzx_message(ram)
        text = bytearray(pic)
        rom = L.rom48()
        for col, ch in enumerate(msg):
            for line in range(8):
                text[(line << 8) | (RZX_MESSAGE_ROW << 5) | col] = rom[0x3C00 + 8 * ord(ch) + line]
            text[6144 + RZX_MESSAGE_ROW * 32 + col] = RZX_MESSAGE_ATTR
        rest = [i for i in range(N) if i not in set(cells)]
        report('5. blok x kopie $%04X-$%04X ve snapshotu RZX mimo hlaseni ROM'
               % (copy, copy + N - 1), pic, kept, rest)
        report('5. hlaseni %r fontem ROM x tataz kopie' % msg, text, kept, cells)
    else:
        print('5. chybi %s' % L.RZX)
    print('\nmatchloading: %d kontrol, %d rozdilu' % (checks, fails))
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
