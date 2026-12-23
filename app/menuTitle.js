const { SpriteEntity } = await import('./svision/js/platform/canvas2D/spriteEntity.js?ver='+window.srcVersion);
// begin code

/**
 * The name of the game in the menu of every version (the operator,
 * 2026-12-23, for the menu's new look): `Pyjamarama!` centred at the top
 * edge, twice the size of its font, every letter in the colour it has in
 * the drawn `Pyjamarama!` of the original's loading picture.
 *
 * ? The letters are not the original's: they are seven glyphs 8 x 8 of the
 * font of *Demon from the Darkside IV – Shadows of the Past* (Compass
 * Software, 1988), picked by the operator out of the collection
 * ZXSpectrumVault/zx-fonts.
 *
 * **It is a sprite, not a text**: the name is laid out once into a grid of
 * points, a letter a colour ({@link MenuTitle.grid}), the grid is made
 * twice the size with its steps smoothed ({@link MenuTitle.scale2x}) and
 * the result is the picture of a {@link SpriteEntity} with a palette of
 * four colours. The same sprite serves all three versions; only the
 * palette is the version's.
 */
export class MenuTitle {

  /**
   * The name in the size of the font: rows of characters, a point each —
   * MenuTitle.EMPTY, or the key of the letter's colour. The letters are
   * proportional (the empty columns at their sides are left out) with a
   * point between them.
   * @returns {string[]} Eight rows.
   */
  static grid() {
    var rows = ['', '', '', '', '', '', '', ''];
    for (var i = 0; i < MenuTitle.TEXT.length; i++) {
      var at = MenuTitle.CHARS.indexOf(MenuTitle.TEXT[i])*16;
      var bytes = [];
      var used = 0;
      for (var line = 0; line < 8; line++) {
        bytes.push(parseInt(MenuTitle.GLYPHS.substring(at+line*2, at+line*2+2), 16));
        used |= bytes[line];
      }
      // a letter has one colour; the exclamation mark has its dot in another
      var names = MenuTitle.COLORS[i].split('/');
      var keys = bytes.map((byte, y) => MenuTitle.KEYS[names[(names.length > 1 && y >= MenuTitle.DOT_LINE) ? 1 : 0]]);
      if (i > 0) {
        rows = rows.map((row) => row+MenuTitle.EMPTY);
      }
      for (var bit = 0x80; bit > 0; bit >>= 1) {
        // the columns from the first used one to the last
        if ((used & (bit | (bit-1))) === 0 || (used & ~(bit-1) & 0xFF) === 0) {
          continue;
        }
        rows = rows.map((row, y) => row+((bytes[y] & bit) ? keys[y] : MenuTitle.EMPTY));
      }
    }
    return rows;
  } // grid

  /**
   * A grid twice the size with the steps of its diagonals smoothed. The
   * base is the rule known as Scale2x (EPX): a point becomes four, and
   * a corner of the four takes the colour of the two neighbours it lies
   * between when they are the same and the opposite two differ from them.
   *
   * ? One change against Scale2x (the operator, 2026-12-23, saw the steps
   * left in the `y`): Scale2x both fills the inner corner of a step and
   * cuts its outer corner, and on a diagonal of 45 degrees the two together
   * make steps of two points again, only a line lower. Here **the outer
   * corner of a letter is cut only where no inner corner beside it is
   * filled** – that is, where neither of the two points diagonally beside
   * the corner belongs to the letter. A diagonal then goes by one point
   * a line, and the free ends of strokes are still rounded.
   * @param {string[]} grid - Rows of characters.
   * @returns {string[]} Twice as many rows, twice as long.
   */
  static scale2x(grid) {
    var at = (x, y) => (y >= 0 && y < grid.length && x >= 0 && x < grid[y].length) ? grid[y][x] : MenuTitle.EMPTY;
    // the corner of the point x, y towards dx, dy
    var corner = (x, y, dx, dy) => {
      var p = grid[y][x];
      var h = at(x+dx, y), v = at(x, y+dy);
      if (h !== v || h === at(x-dx, y) || v === at(x, y-dy)) {
        return p;
      }
      if (h === MenuTitle.EMPTY && (at(x-dx, y+dy) !== MenuTitle.EMPTY || at(x+dx, y-dy) !== MenuTitle.EMPTY)) {
        // a step of a diagonal: its inner corner is filled, the outer one stays
        return p;
      }
      return h;
    };
    var result = [];
    for (var y = 0; y < grid.length; y++) {
      var upper = '', lower = '';
      for (var x = 0; x < grid[y].length; x++) {
        upper += corner(x, y, -1, -1)+corner(x, y, 1, -1);
        lower += corner(x, y, -1, 1)+corner(x, y, 1, 1);
      }
      result.push(upper, lower);
    }
    return result;
  } // scale2x

  /**
   * The sprite with the name, centred at the top edge of the desktop.
   * @param {AbstractEntity} parentEntity - The desktop.
   * @param {number} desktopWidth - Its width.
   * @param {Object} colors - The colours of the letters of the drawn title
   *        out of the version's palette: {magenta, red, green, blue}.
   * @returns {SpriteEntity}
   */
  static entity(parentEntity, desktopWidth, colors) {
    var grid = MenuTitle.scale2x(MenuTitle.grid());
    var palette = {};
    Object.keys(MenuTitle.KEYS).forEach((name) => {
      palette[MenuTitle.KEYS[name]] = colors[name];
    });
    var entity = new SpriteEntity(parentEntity, Math.floor((desktopWidth-grid[0].length)/2), 0, false, false, 0, 0);
    entity.setGraphicsData({sprite: grid, colors: palette});
    return entity;
  } // entity

  /**
   * The remake's line laid out to an exact width (the operator, 2026-12-23:
   * under the floor of the menu's scene, as wide as the floor): rows of
   * characters, a point each, in the glyphs of a font of rectangles
   * (Fonts5x5).
   *
   * The points left over after the glyphs are gaps: the same whole number
   * of points between two letters – the largest with which a gap between
   * two words is still at least MenuTitle.WORD_GAP times as wide – and the
   * rest shared by the gaps between words, as evenly as whole points allow.
   * So the line starts and ends exactly at the edges and nowhere in it are
   * two neighbouring letters spaced differently.
   * @param {AbstractFonts} fonts - The font.
   * @param {string} text - The line.
   * @param {number} width - The width in points.
   * @returns {string[]} MenuTitle.REMAKE_HEIGHT rows, `width` long.
   */
  static remakeGrid(fonts, text, width) {
    var words = text.split(' ').map((word) => word.split('').map((char) => fonts.getCharData(char, '1', 1)));
    var glyphs = 0, letterGaps = 0;
    words.forEach((word) => {
      word.forEach((glyph) => { glyphs += glyph.width; });
      letterGaps += word.length-1;
    });
    var wordGaps = words.length-1;
    var gap = 1;
    while ((width-glyphs-(gap+1)*letterGaps)/wordGaps >= MenuTitle.WORD_GAP*(gap+1)) {
      gap++;
    }
    var rest = width-glyphs-gap*letterGaps;
    var points = [];
    for (var y = 0; y < MenuTitle.REMAKE_HEIGHT; y++) {
      points.push(new Array(width).fill(MenuTitle.EMPTY));
    }
    var x = 0;
    words.forEach((word, w) => {
      if (w > 0) {
        // the gaps between words: the rest of the points, the remainder spread over them
        x += Math.floor(rest*w/wordGaps)-Math.floor(rest*(w-1)/wordGaps);
      }
      word.forEach((glyph, g) => {
        x += g > 0 ? gap : 0;
        glyph.data.forEach((rect) => {
          for (var ry = rect[1]; ry < rect[1]+rect[3] && ry < MenuTitle.REMAKE_HEIGHT; ry++) {
            for (var rx = rect[0]; rx < rect[0]+rect[2]; rx++) {
              points[ry][x+rx] = MenuTitle.INK;
            }
          }
        });
        x += glyph.width;
      });
    });
    return points.map((row) => row.join(''));
  } // remakeGrid

  /**
   * The remake's line as a sprite across the whole desktop.
   * @param {AbstractEntity} parentEntity - The desktop.
   * @param {AbstractFonts} fonts - The font (Fonts5x5).
   * @param {number} desktopWidth - The width of the desktop = of the floor.
   * @param {number} y - The pixel row.
   * @param {string} color - The colour of the text.
   * @returns {SpriteEntity}
   */
  static remakeEntity(parentEntity, fonts, desktopWidth, y, color) {
    var palette = {};
    palette[MenuTitle.INK] = color;
    var entity = new SpriteEntity(parentEntity, 0, y, false, false, 0, 0);
    entity.setGraphicsData({sprite: MenuTitle.remakeGrid(fonts, MenuTitle.REMAKE, desktopWidth), colors: palette});
    return entity;
  } // remakeEntity

} // MenuTitle

MenuTitle.TEXT = 'Pyjamarama!';
/**
 * ★ the colours of the letters in the original's loading picture, letter by
 * letter: P, y j, a, m, a r, a, m, a, and the exclamation mark – its stroke
 * magenta and its dot red (the dot lies in the cells of the letter under it)
 */
MenuTitle.COLORS = ['magenta', 'red', 'red', 'green', 'magenta', 'blue', 'blue', 'red', 'green', 'blue', 'magenta/red'];
/** the first line of a glyph that takes the second colour of `stroke/dot` */
MenuTitle.DOT_LINE = 5;
/** the glyphs: eight bytes a letter, the top line first, in hex */
MenuTitle.CHARS = 'Pyjamr!';
MenuTitle.GLYPHS = '6E7363637E606000'+'000076331B0E4C38'+'0C001C0C0C0C4C38'+'00003D6763673B00'+'0000567F6B636600'+'00006E7060606000'+'0C0C0C0C0C000C00';
/** the characters of the grid: an empty point, and the keys of the four colours */
MenuTitle.EMPTY = '.';
MenuTitle.KEYS = {magenta: 'm', red: 'r', green: 'g', blue: 'b'};
/** the sprite: 79 x 8 points of the font made 158 x 16 */
MenuTitle.WIDTH = 158;
MenuTitle.HEIGHT = 16;
/** the remake's line of the menu */
MenuTitle.REMAKE = 'REMAKE BY LIBOR MITRENGA, CC BY-NC-SA 4.0';
/** its height: the five lines of the font and one more for the tail of the comma */
MenuTitle.REMAKE_HEIGHT = 6;
/** a gap between two words is at least this many times the gap between two letters */
MenuTitle.WORD_GAP = 2.5;
/** the character of a point of the line */
MenuTitle.INK = '#';

export default MenuTitle;
