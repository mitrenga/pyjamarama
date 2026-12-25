#!/usr/bin/env python3
"""Obrázky strojů pro obrazovku SWITCH TO → `app/machineIcons.js`: kresby
po bodech, jejichž znaky jmenují barvy a dává je verze
(`SwitchModel.DRAWING`).

    ./tools/mkicons.py          nic nekreslí, soubor jen přepíše stejný
    ./tools/mkicons.py --cpc    kresba Amstradu CPC znovu
    ./tools/mkicons.py --c64    kresba Commodoru 64 znovu

**Kresby se upravují ručně v souboru** a nástroj je z něj přebírá znak po
znaku; `--cpc` a `--c64` kresbu nakreslí znovu a ruční úpravy přepíšou.
**Kresbu ZX Spectra nástroj nedělá a nemění** (operátor 2026-12-25: je
doladěná ručně).

CPC je podle `sources/media/machines/cpc464.svg` (operátor 2026-12-25),
C64 podle podoby stroje. Není to build aplikace.
"""
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'app/machineIcons.js')

# do tohohle obdélníku se vejde každá kresba
WIDTH, HEIGHT = 232, 86

# co znaky kreseb jmenují
NAMES = {'b': 'line', 'w': 'fill', 'r': 'red', 'y': 'yellow', 'g': 'green', 'c': 'cyan', 'u': 'blue'}

# písmena 3 x 5 nápisů na krytu
FONT = {
    'A': ['.b.', 'b.b', 'bbb', 'b.b', 'b.b'],
    'M': ['b.b', 'bbb', 'bbb', 'b.b', 'b.b'],
    'S': ['.bb', 'b..', '.b.', '..b', 'bb.'],
    'T': ['bbb', '.b.', '.b.', '.b.', '.b.'],
    'R': ['bb.', 'b.b', 'bb.', 'b.b', 'b.b'],
    'D': ['bb.', 'b.b', 'b.b', 'b.b', 'bb.'],
    'C': ['.bb', 'b..', 'b..', 'b..', '.bb'],
    'P': ['bb.', 'b.b', 'bb.', 'b..', 'b..'],
    'O': ['.b.', 'b.b', 'b.b', 'b.b', '.b.'],
    'E': ['bbb', 'b..', 'bb.', 'b..', 'bbb'],
    '6': ['.bb', 'b..', 'bb.', 'b.b', '.b.'],
    '4': ['b.b', 'b.b', 'bbb', '..b', '..b'],
    ' ': ['...', '...', '...', '...', '...'],
}


def kept(name):
    """Blok `<name>: {…}` ze stávajícího `app/machineIcons.js`, znak po
    znaku, bez čárky za ním – ruční úpravy kresby v souboru tak vydrží."""
    text = open(OUT).read()
    start = text.index('  %s: {\n' % name)
    end = text.index('\n  }', start)+len('\n  }')
    return text[start:end]


class Canvas:
    """Kresba po bodech: znak na bod, `.` nic."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.grid = [['.']*w for _ in range(h)]

    def box(self, x, y, w, h, c):
        for j in range(y, y+h):
            for i in range(x, x+w):
                self.grid[j][i] = c

    def frame(self, x, y, w, h, c):
        for i in range(x, x+w):
            self.grid[y][i] = self.grid[y+h-1][i] = c
        for j in range(y, y+h):
            self.grid[j][x] = self.grid[j][x+w-1] = c

    def key(self, x, y, w, h, c, more=None):
        """Klávesa jako na kresbě ZX Spectra: obrys čarou se zaoblenými
        rohy; `w` je uvnitř prázdná, jiná má výplň své barvy (`f` = šedou).
        `more` je druhý obdélník téže klávesy (RETURN na CPC)."""
        cells = set()
        for rx, ry, rw, rh in [(x, y, w, h)]+([more] if more else []):
            cells |= {(i, j) for i in range(rx, rx+rw) for j in range(ry, ry+rh)}
        inside = {'w': '.', 'f': 'w'}.get(c, c)
        for i, j in cells:
            left, right = (i-1, j) in cells, (i+1, j) in cells
            up, down = (i, j-1) in cells, (i, j+1) in cells
            if (not left or not right) and (not up or not down):
                self.grid[j][i] = '.'               # roh
            elif all((i+dx, j+dy) in cells for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                self.grid[j][i] = inside
            else:
                self.grid[j][i] = 'b'

    def text(self, x, y, string, size):
        for ch in string:
            for j, row in enumerate(FONT[ch]):
                for i, c in enumerate(row):
                    if c != '.':
                        self.box(x+i*size, y+j*size, size, size, c)
            x += 4*size

    def block(self, name):
        rows = [''.join(row) for row in self.grid]
        used = sorted({c for row in rows for c in row if c != '.'})
        names = ', '.join("%s: '%s'" % (k, NAMES[k]) for k in used)
        return "  %s: {\n    names: {%s},\n    sprite: [\n%s\n    ]\n  }" % (
            name, names, ',\n'.join("      '%s'" % row for row in rows))


def cpc_drawing():
    """Amstrad CPC 464 po bodech, 232 x 86, podle kresby cpc464.svg:
    kryt s větracími štěrbinami, klávesnice – klávesy obrysem jako na
    kresbě ZX Spectra, barevné s barevnou výplní (ESC červená, řídicí
    zelené, RETURN a ENTER modré), kurzorový kříž (jen prostřední COPY
    zelená) a číselný blok, magnetofon s kazetou, třemi pruhy a tlačítky."""
    c = Canvas(232, 86)
    grid = c.grid

    # kryt a větrací štěrbiny
    c.frame(0, 0, c.w, c.h, 'b')
    for x in range(8, 224, 3):
        c.box(x, 3, 2, 3, 'w')

    # klávesnice
    c.text(11, 14, 'AMSTRAD', 2)
    c.text(84, 14, 'CPC', 2)
    c.box(109, 14, 2, 10, 'r')
    c.box(111, 14, 2, 10, 'g')
    c.box(113, 14, 2, 10, 'u')
    c.box(119, 14, 3, 3, 'r')
    rows = [28, 38, 48, 58, 68]
    c.key(10, rows[0], 8, 8, 'r')                     # ESC
    for i in range(12):
        c.key(19+8*i, rows[0], 6, 8, 'w')
    c.key(115, rows[0], 10, 8, 'g')                   # DEL
    c.key(10, rows[1], 10, 8, 'g')                    # TAB
    for i in range(12):
        c.key(21+8*i, rows[1], 6, 8, 'w')
    c.key(117, rows[1], 8, 10, 'u', (120, rows[2], 5, 8))   # RETURN
    c.key(10, rows[2], 12, 8, 'g')                    # CAPS LOCK
    for i in range(12):
        c.key(23+8*i, rows[2], 6, 8, 'w')
    c.key(10, rows[3], 15, 8, 'g')                    # SHIFT
    for i in range(11):
        c.key(26+8*i, rows[3], 6, 8, 'w')
    c.key(114, rows[3], 11, 8, 'g')                   # SHIFT
    c.key(30, rows[4], 72, 8, 'w')                    # mezerník
    c.key(104, rows[4], 11, 8, 'g')                   # CTRL

    # kurzorový kříž a číselný blok
    for x, y in [(142, 13), (134, 20), (142, 20), (150, 20), (142, 27)]:
        c.key(x, y, 6, 6, 'g' if (x, y) == (142, 20) else 'w')
    for j in range(4):
        for i in range(3):
            c.key(134+8*i, rows[1]+10*j, 6, 8, 'u' if (i, j) == (2, 3) else 'w')

    # magnetofon
    c.frame(166, 13, 12, 6, 'b')                      # počítadlo
    c.box(181, 13, 4, 6, 'w')
    c.frame(164, 22, 59, 35, 'b')                     # dvířka
    c.frame(168, 26, 51, 18, 'w')                     # okno kazety
    for cx in (181, 205):                           # cívky
        for dy in range(-5, 6):
            for dx in range(-5, 6):
                d = (dx*dx+dy*dy)**0.5
                if 3.6 <= d < 5.3 or d < 1.5:
                    c.grid[35+dy][cx+dx] = 'b'
    c.box(189, 32, 9, 6, 'w')
    c.box(168, 47, 51, 2, 'r')
    c.box(168, 49, 51, 2, 'g')
    c.box(168, 51, 51, 2, 'u')
    for i in range(6):                              # tlačítka
        c.key(165+10*i, 61, 8, 12, 'r' if i == 0 else 'w')

    return c.block('cpc')


# logo Commodoru v barvách: modré C, v jeho otevření nahoře modrý a dole
# červený praporek
C64_LOGO = [
    '...uuuuu....',
    '.uuuuuuu....',
    '.uuu...uuuuu',
    'uuu....uuuu.',
    'uuu.........',
    'uuu.........',
    'uuu....rrrr.',
    '.uuu...rrrrr',
    '.uuuuuuu....',
    '...uuuuu....',
]


def c64_drawing():
    """Commodore 64 po bodech, 178 x 66 – šířkou přesně mezi ZX Spectrem
    (125) a CPC (232), operátor 2026-12-25 –, ve stylu kresby CPC: kryt,
    logo, nápis `COMMODORE`, duhové pruhy štítku a `64`, červená kontrolka,
    klávesnice o čtyřech řadách po šestnácti místech a mezerník, vpravo
    čtyři funkční klávesy s šedou výplní."""
    c = Canvas(178, 66)

    # kryt, štítek a kontrolka
    c.frame(0, 0, c.w, c.h, 'b')
    for j, row in enumerate(C64_LOGO):
        for i, colour in enumerate(row):
            if colour != '.':
                c.box(10+i, 7+j, 1, 1, colour)
    c.text(25, 7, 'COMMODORE', 2)
    for i, colour in enumerate('rygcu'):
        c.box(98, 7+2*i, 12, 2, colour)
    c.text(113, 7, '64', 2)
    c.box(161, 10, 5, 2, 'r')

    # klávesnice: místo 9 bodů, klávesa 7 x 6
    x0, u = 10, 9
    rows = [22, 30, 38, 46, 54]
    for i in range(16):
        c.key(x0+u*i, rows[0], 7, 6, 'w')
    c.key(x0, rows[1], 12, 6, 'w')                  # CTRL
    for i in range(13):
        c.key(x0+14+u*i, rows[1], 7, 6, 'w')
    c.key(x0+131, rows[1], 11, 6, 'w')              # RESTORE
    for i in range(14):
        c.key(x0+u*i, rows[2], 7, 6, 'w')
    c.key(x0+126, rows[2], 16, 6, 'w')              # RETURN
    c.key(x0, rows[3], 7, 6, 'w')                   # C=
    c.key(x0+u, rows[3], 12, 6, 'w')                # SHIFT
    for i in range(10):
        c.key(x0+23+u*i, rows[3], 7, 6, 'w')
    c.key(x0+113, rows[3], 12, 6, 'w')              # SHIFT
    c.key(x0+126, rows[3], 7, 6, 'w')               # kurzor
    c.key(x0+135, rows[3], 7, 6, 'w')
    c.key(x0+31, rows[4], 80, 6, 'w')               # mezerník

    # funkční klávesy
    for j in range(4):
        c.key(158, rows[j], 11, 6, 'f')

    return c.block('c64')


def main():
    blocks = [kept('zx')]
    print('zx: kresba operátora, beze změny')
    for name, drawing in (('c64', c64_drawing), ('cpc', cpc_drawing)):
        if '--'+name in sys.argv[1:]:
            blocks.append(drawing())
            print('%s: kresba znovu' % name)
        else:
            blocks.append(kept(name))
            print('%s: kresba ze souboru, beze změny' % name)
    with open(OUT, 'w') as f:
        f.write(TEMPLATE % (WIDTH, HEIGHT))
        f.write(',\n'.join(blocks)+'\n')
        f.write("};\n\nexport default MachineIcons;\n")


TEMPLATE = """const { SpriteEntity } = await import('./svision/js/platform/canvas2D/spriteEntity.js?ver='+window.srcVersion);
// begin code

/**
 * The pictures of the machines the game has versions for, shown on the
 * screen SWITCH TO under the list (switchModel.js; the operator,
 * 2026-12-25): drawings a point a character. The ZX Spectrum the operator
 * drew by hand in this file; the Amstrad CPC and the Commodore 64 the tool
 * tools/mkicons.py drew once (the CPC after an SVG picture).
 *
 * **All three are edited here**: the tool copies the blocks as they are
 * and draws anew only what it is asked to (`mkicons.py --cpc`, `--c64`;
 * never the ZX Spectrum).
 *
 * The same sprites serve all three versions. A drawing has no colours of
 * its own — its characters name them (`names`: `line`, `fill`, and `red`,
 * `yellow`, `green`, `cyan`, `blue` of the stripes and the keys) and the
 * version gives them out of its palette: bright white and white on the ZX,
 * white and grey on the C64 and the CPC.
 */
export class MachineIcons {

  /**
   * Has the platform a picture?
   * @param {string} platform - `zx`, `c64`, `cpc`.
   * @returns {boolean}
   */
  static has(platform) {
    return platform in MachineIcons.ICONS;
  } // has

  /**
   * The size of a platform's picture.
   * @param {string} platform - A platform that has one.
   * @returns {{width: number, height: number}}
   */
  static size(platform) {
    var sprite = MachineIcons.ICONS[platform].sprite;
    return {width: sprite[0].length, height: sprite.length};
  } // size

  /**
   * The picture as an entity, transparent around the machine.
   * @param {AbstractEntity} parentEntity - Its parent.
   * @param {string} platform - A platform that has a picture.
   * @param {number} x - Its left edge.
   * @param {number} y - Its top edge.
   * @param {Object} palette - The version's colours of a drawing: {line, fill, red, yellow, green, cyan, blue}.
   * @returns {SpriteEntity}
   */
  static entity(parentEntity, platform, x, y, palette) {
    var icon = MachineIcons.ICONS[platform];
    var colors = icon.colors;
    if (icon.names) {
      colors = {};
      Object.keys(icon.names).forEach((key) => {
        colors[key] = palette[icon.names[key]];
      });
    }
    var sprite = new SpriteEntity(parentEntity, x, y, false, false, 0, 0);
    sprite.setGraphicsData({sprite: icon.sprite, colors: colors});
    return sprite;
  } // entity

} // MachineIcons

/** the box every picture fits in */
MachineIcons.WIDTH = %d;
MachineIcons.HEIGHT = %d;

/** the pictures: a character a point, `.` for nothing, the others keys of `colors` or of `names` */
MachineIcons.ICONS = {
"""


if __name__ == '__main__':
    main()
