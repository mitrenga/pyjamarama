#!/usr/bin/env python3
"""Obrazovky originálu C64 mimo hru → `build/c64/screen/screens.json`.

    tools/c64/tracescreen.py

Originál běží v simulátoru (`tools/c64/simlib.py`) od vstupu `$0A02`, kód se
nezáplatuje; klávesy se mačkají maticí klávesnice. Zaznamená se bitmapa
(8 000 B od `$E000`), matice barev (1 000 B od `$CC00`), rámeček `$D020`
a registry `$D011`, `$D015`, `$D018`:

| případ | kdy | co je vidět |
|---|---|---|
| `title` | čekání `$509B` | úvodní obrázek a `PRESS A KEY FOR MENU` |
| `menu` | první čekání na klávesu `$51D0` v menu `$5312` | menu ovládání, klávesy O P SPACE |
| `joystick` | po klávese `1` | značky joysticku místo kláves |
| `defineLeft` | po klávese `2` | `PRESS KEY FOR LEFT` |
| `defineRight` | po klávese Q | jméno klávesy, `PRESS KEY FOR RIGHT` |
| `defineJump` | po klávese A | jméno klávesy, `PRESS KEY FOR JUMP` |
| `menuKeys` | po klávese Z | menu s novými klávesami |

U kláves je i to, co si program zapamatoval (`$36` sloupec, `$37` řada).
Vedle toho zapíše `reads.json`: adresy dat, která kreslení četlo.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'screen')
MENU, WAIT_RELEASED = 0x5312, 0x51DF
# (jméno případu po stisku, klávesa jako (řada, sloupec))
KEYS = [('joystick', (7, 0)), ('defineLeft', (7, 3)), ('defineRight', (7, 6)), ('defineJump', (1, 2)),
        ('menuKeys', (1, 4))]


def shot(m, name, **extra):
    case = {'name': name, 'bitmap': S.b64(m.peek(S.BITMAP, 8000)), 'matrix': S.b64(m.peek(S.MATRIX, 1000)),
            'border': m.vic[0x20] & 15, 'd011': m.vic[0x11], 'd015': m.vic[0x15], 'd018': m.vic[0x18],
            'controls': list(m.peek(0x4235, 7))}
    case.update(extra)
    return case


def main():
    os.makedirs(OUT, exist_ok=True)
    m = S.at_title()
    cases = [shot(m, 'title')]
    reads = set(m.data_reads())
    m.run(S.GAME, stop={S.MENU_CALL})
    m.cpu.reads.clear()
    m.run(None, stop={S.WAIT_KEY})
    cases.append(shot(m, 'menu'))
    for name, key in KEYS:
        m.keys = set()
        m.run(None, stop={WAIT_RELEASED})
        m.keys = {key}
        m.run(None, stop={S.KEY_FOUND})
        m.run(None, stop={0x51FC})             # RTS rutiny čekání: `$36`, `$37` zapsané
        pressed = {'row': key[0], 'col': key[1], 'm36': m.peek(0x36), 'm37': m.peek(0x37)}
        m.keys = set()
        m.run(None, stop={S.WAIT_KEY})
        cases.append(shot(m, name, key=pressed))
    reads |= m.data_reads()
    json.dump({'cases': cases}, open(os.path.join(OUT, 'screens.json'), 'w'))
    json.dump(sorted(reads), open(os.path.join(OUT, 'reads.json'), 'w'))
    for c in cases:
        print('%-12s rámeček %2d  $D011 %02X  ovládání %s' % (c['name'], c['border'], c['d011'],
              ' '.join('%02X' % v for v in c['controls'])))
    print('%d obrazovek -> build/c64/screen/screens.json, %d čtených adres -> reads.json' % (len(cases), len(reads)))


if __name__ == '__main__':
    main()
