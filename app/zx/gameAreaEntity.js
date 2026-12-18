const { ZXVideoRAMEntity } = await import('../svision/js/platform/canvas2D/zx/zxVideoRAMEntity.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
// begin code

/**
 * The game's 256x192 picture: a ZX Spectrum video memory, panel included.
 *
 * ★ The original draws straight into the video memory — the rooms out of
 * characters 8 x 8 with their attributes, the sprites XORed over them — and
 * its movement reads the attributes back (`$C07E`). The worker keeps such a
 * memory and the original's code draws into it; every `frame` brings its
 * 6912 bytes and this entity shows them. The memory, the painting, the
 * FLASH and the off-screen cache are svision's {@link ZXVideoRAMEntity}
 * (R-003, R-022).
 *
 * ? **Wally as a layer of his own** (the operator, 2026-12-13; ZADANI chap.
 * 10/3). ★ The original XORs Wally into the picture and turns the cells
 * under him bright yellow (`$AEF8`): the scenery behind him goes yellow and
 * his XOR makes holes in it. With COLOURS: NO CLASH (SETTINGS > DISPLAY, the
 * default) the display takes him out of the frame's picture again — XORs
 * his two sprites away and puts back the attributes the original keeps
 * under him — and lays him over the scenery in his own yellow through
 * svision's ink plane (R-036): the scenery keeps its colours and has no
 * holes, his paper is transparent. COLOURS: ORIGINAL shows the video memory
 * as it is. The worker's video memory is the original's either way; only
 * what is shown differs.
 *
 * ? **The enemies and the devices of the rooms likewise** (the operator,
 * 2026-12-14). ★ The original XORs their sprites in with no colour at all:
 * they take the ink of the cells they cross, cell by cell. With COLOURS:
 * NO CLASH the display takes them out too (`frame.sprites`) and XORs each back
 * in through the ink plane, **coloured as in the original** — every point
 * in the ink and BRIGHT of its cell; only the cells under Wally count as
 * they were before he made them yellow. **In the rooms of
 * ScreenLayout.SINGLE_COLOUR_ROOMS the attribute effect is taken away**:
 * the whole sprite has the colour most of its cells have right now
 * (GameLogic.colourAt). Wally lying,
 * rising after a life is lost and coming back is of that layer too, in his
 * yellow. The game within the game is left as it is — it has no scenery.
 */
export class GameAreaEntity extends ZXVideoRAMEntity {

  constructor(parentEntity, x, y) {
    super(parentEntity, x, y, {col: 0, row: 0, cols: ScreenLayout.COLS, rows: ScreenLayout.ROWS});
    this.id = 'GameAreaEntity';
    this.videoRAM.enableInkPlane(true);
  } // constructor

  /**
   * A frame of the worker: its video memory, Wally and the other sprites
   * of the layer.
   * @param {Object} data - The `frame` message (WORKER-PROTOCOL.md).
   */
  setFrame(data) {
    if (!data.screen) {
      return;
    }
    var colours = this.app.displayOptions ? this.app.displayOptions.colours : 'no clash';
    // ? in the rooms of ScreenLayout.SINGLE_COLOUR_ROOMS a sprite has one
    // colour as a whole, elsewhere the colours of its cells as in the original
    var singleColour = ScreenLayout.SINGLE_COLOUR_ROOMS.indexOf(data.room) >= 0;
    // ★ the bars of the magnetic lock (room 29), taken out likewise
    var bars = singleColour && typeof data.lock === 'number' ? GameAreaEntity.lockBars(data.lock) : [];
    if (colours == 'original' || (!data.wally && !data.sprites && bars.length === 0)) {
      this.restore(data.screen);
      return;
    }
    var wally = data.wally;
    var layer = wally ? GameAreaEntity.layer(wally) : [];
    var enemies = data.sprites ? GameAreaEntity.spriteLayers(data.sprites) : [];
    var screen = data.screen;
    var i, k;
    // all of them out of the picture: XOR is its own inverse
    for (i = 0; i < layer.length; i++) {
      screen[layer[i].offset] ^= layer[i].bits;
    }
    for (k = 0; k < enemies.length; k++) {
      for (i = 0; i < enemies[k].bytes.length; i++) {
        screen[enemies[k].bytes[i].offset] ^= enemies[k].bytes[i].bits;
      }
    }
    for (i = 0; i < bars.length; i++) {
      screen[bars[i]] ^= ScreenLayout.LOCK_BITS;
    }
    if (wally) {
      // ★ the attributes under him, three columns by four or five rows (`$AE2B`)
      var rows = (wally.y & 7) !== 0 ? 5 : 4;
      var cell = ScreenLayout.ATTRIBUTES+(wally.y >> 3)*ScreenLayout.COLS+(wally.x >> 3);
      for (var row = 0; row < rows; row++) {
        for (var col = 0; col < 3; col++) {
          var offset = cell+row*ScreenLayout.COLS+col;
          if (offset < screen.length) {
            screen[offset] = wally.attributes[row*3+col];
          }
        }
      }
    }
    this.restore(screen);
    // the bars of the lock back in, in their own yellow all the way down
    this.videoRAM.setPen(ScreenLayout.LOCK_ATTRIBUTE);
    for (i = 0; i < bars.length; i++) {
      this.videoRAM.pokeOffset(bars[i], ScreenLayout.LOCK_BITS, 'xor');
    }
    // the sprites of the layer into the scenery, each in its colour:
    // ? ScreenLayout.SPRITES_XOR — XORed in as in the original, or laid over
    var spritesMode = ScreenLayout.SPRITES_XOR ? 'xor' : 'or';
    for (k = 0; k < enemies.length; k++) {
      // ★ bit 7: the colour is the cells' (GameLogic.layeredShown)
      var byCells = (enemies[k].colour & 0x80) !== 0 && !singleColour;
      this.videoRAM.setPen(enemies[k].colour & 0x7F);
      for (i = 0; i < enemies[k].bytes.length; i++) {
        var at = enemies[k].bytes[i].offset;
        if (byCells) {
          // the ink and BRIGHT of the cell this byte of the bitmap is in
          var attribute = screen[ScreenLayout.ATTRIBUTES+((at >> 3) & 0x300)+(at & 0xFF)];
          this.videoRAM.setPen(attribute & 0x47);
        }
        this.videoRAM.pokeOffset(at, enemies[k].bytes[i].bits, spritesMode);
      }
    }
    // and Wally over them, in his own
    // ? ScreenLayout.WALLY_XOR: XORed in as in the original, or laid over
    var mode = ScreenLayout.WALLY_XOR ? 'xor' : 'or';
    this.videoRAM.setPen(ScreenLayout.WALLY_ATTRIBUTE);
    for (i = 0; i < layer.length; i++) {
      this.videoRAM.pokeOffset(layer[i].offset, layer[i].bits, mode);
    }
    this.videoRAM.setPen(null);
    this.invalidate();
  } // setFrame

  /**
   * ★ The bars of the magnetic lock of room 29 as offsets into the bitmap
   * (`$E746`): six bytes a line, from the line `$30` down.
   * @param {number} line - `($F166)`: the first line they are not on.
   * @returns {number[]} Offsets into the video memory.
   */
  static lockBars(line) {
    var result = [];
    for (var row = ScreenLayout.LOCK_FIRST_LINE; row < line && row < ScreenLayout.HEIGHT; row++) {
      var offset = ((row & 0xC0) << 5) | ((row & 0x07) << 8) | ((row & 0x38) << 2);
      for (var i = 0; i < ScreenLayout.LOCK_OFFSETS.length; i++) {
        result.push(offset+ScreenLayout.LOCK_COLUMN+ScreenLayout.LOCK_OFFSETS[i]);
      }
    }
    return result;
  } // lockBars

  /**
   * A sprite 16 points wide as bytes of the bitmap: two bytes a line,
   * shifted right by the low three bits of x into three (`$AAF2`).
   * @param {number} x
   * @param {number} y - Its first line on the screen.
   * @param {Uint8Array} sprites - Two bytes a line.
   * @param {number} from - Where in them the sprite starts.
   * @param {number} lines
   * @param {Object[]} result - {offset, bits} are added to it.
   */
  static spriteBytes(x, y, sprites, from, lines, result) {
    var shift = x & 7;
    var col = x >> 3;
    for (var line = 0; line < lines; line++) {
      var row = y+line;
      if (row >= ScreenLayout.HEIGHT) {
        break;
      }
      var bits = (sprites[from+line*2] << 16) | (sprites[from+line*2+1] << 8);
      bits >>= shift;
      // the address of a line of the ZX Spectrum's bitmap
      var offset = ((row & 0xC0) << 5) | ((row & 0x07) << 8) | ((row & 0x38) << 2);
      for (var i = 0; i < 3; i++) {
        var value = (bits >> (16-i*8)) & 0xFF;
        if (value !== 0 && col+i < ScreenLayout.COLS) {
          result.push({offset: offset+col+i, bits: value});
        }
      }
    }
  } // spriteBytes

  /**
   * Wally's two sprites as bytes of the bitmap: 16 x 16 each, one under the
   * other.
   * @param {Object} wally - `frame.wally`: {x, y, sprites}.
   * @returns {Object[]} {offset, bits} - Offsets into the video memory.
   */
  static layer(wally) {
    var result = [];
    GameAreaEntity.spriteBytes(wally.x, wally.y, wally.sprites, 0, 32, result);
    return result;
  } // layer

  /**
   * The other sprites of the layer as bytes of the bitmap.
   * @param {Uint8Array} sprites - `frame.sprites`: 36 bytes a sprite — x,
   *        the line (a word), the colour, the 32 bytes of the sprite.
   * @returns {Object[]} {x, y, colour, bytes: [{offset, bits}]} a sprite.
   */
  static spriteLayers(sprites) {
    var result = [];
    for (var at = 0; at+36 <= sprites.length; at += 36) {
      var item = {x: sprites[at], y: sprites[at+1] | (sprites[at+2] << 8), colour: sprites[at+3], bytes: []};
      GameAreaEntity.spriteBytes(item.x, item.y, sprites, at+4, 16, item.bytes);
      result.push(item);
    }
    return result;
  } // spriteLayers

} // GameAreaEntity

export default GameAreaEntity;
