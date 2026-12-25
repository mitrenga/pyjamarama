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
 * NO CLASH the display takes them out too (`frame.sprites`) and lays each
 * back over the scenery through the ink plane, **in a colour of its own,
 * always the same** (GameLogic.SPRITE_COLOURS — the operator, 2026-12-19;
 * a sprite that table does not know is coloured by its cells as before,
 * ScreenLayout.SINGLE_COLOUR_ROOMS). Nothing is XORed in the display any
 * more: neither Wally nor the sprites make holes in the scenery. Wally lying,
 * rising after a life is lost and coming back is of that layer too, in his
 * yellow. The game within the game is left as it is — it has no scenery.
 *
 * ? **Wally covers what is behind him** (the operator, 2026-12-20): his
 * silhouette — his shape a point wider all round, filled — is shown black
 * under him ({@link GameAreaEntity.silhouette}); COLOURS: NO CLASH only.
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
    // ? the cells printed over Wally (the balloon of room 0 — whole
    // characters, as the original): he is gone from them, the balloon is
    // in front of what is left of him
    var hidden = {};
    (wally && wally.hidden ? wally.hidden : []).forEach(function(cell) {
      hidden[cell] = true;
    });
    var visible = function(item) {
      // the cell a byte of the bitmap is in: row * 32 + column
      return !hidden[((item.offset >> 3) & 0x300)+(item.offset & 0xFF)];
    };
    var layer = wally ? GameAreaEntity.layer(wally).filter(visible) : [];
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
          if (offset < screen.length && !hidden[offset-ScreenLayout.ATTRIBUTES]) {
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
    // the sprites of the layer laid over the scenery, each in its colour
    // (? no XOR as in the original: no holes — the operator, 2026-12-19)
    // ? bit 5 of the colour: black behind the sprite and a point round
    // it, laid just before the sprite — so it covers the sprites before
    // it too (the lying Wally over the fire). Sprites side by side (his
    // two halves) are one shape with one silhouette.
    var groups = GameAreaEntity.groups(enemies);
    for (var g = 0; g < groups.length; g++) {
      var group = groups[g];
      if ((enemies[group[0]].colour & 0x20) !== 0) {
        var parts = [];
        for (i = 0; i < group.length; i++) {
          parts.push({x: enemies[group[i]].x, y: enemies[group[i]].y, sprites: data.sprites, from: group[i]*36+4, lines: 16});
        }
        var shape = GameAreaEntity.silhouette(parts, (enemies[group[0]].colour & 0x10) !== 0);
        this.videoRAM.setPen(ScreenLayout.SILHOUETTE_ATTRIBUTE);
        for (i = 0; i < shape.length; i++) {
          this.videoRAM.pokeOffset(shape[i].offset, shape[i].bits, 'or');
        }
      }
      for (var m = 0; m < group.length; m++) {
        k = group[m];
        // ★ bit 7: the colour is the cells' (GameLogic.layeredShown)
        var byCells = (enemies[k].colour & 0x80) !== 0 && !singleColour;
        this.videoRAM.setPen(enemies[k].colour & 0x47);
        for (i = 0; i < enemies[k].bytes.length; i++) {
          var at = enemies[k].bytes[i].offset;
          if (byCells) {
            // the ink and BRIGHT of the cell this byte of the bitmap is in
            var attribute = screen[ScreenLayout.ATTRIBUTES+((at >> 3) & 0x300)+(at & 0xFF)];
            this.videoRAM.setPen(attribute & 0x47);
          }
          this.videoRAM.pokeOffset(at, enemies[k].bytes[i].bits, 'or');
        }
      }
    }
    // ? the colours point by point of the sprites of the layer that have
    // them (the lying Wally — data/zx/colours.json) over those
    var spriteParts = data.spriteParts || [];
    for (k = 0; k < spriteParts.length; k++) {
      var points = [];
      GameAreaEntity.spriteBytes(spriteParts[k].x, spriteParts[k].y, spriteParts[k].sprite, 0, 16, points);
      this.videoRAM.setPen(spriteParts[k].pen);
      for (i = 0; i < points.length; i++) {
        this.videoRAM.pokeOffset(points[i].offset, points[i].bits, 'or');
      }
    }
    // ? Wally's silhouette: black behind him and a point round him
    var silhouette = wally ? GameAreaEntity.silhouette([{x: wally.x, y: wally.y, sprites: wally.sprites, from: 0, lines: 32}], true).filter(visible) : [];
    this.videoRAM.setPen(ScreenLayout.SILHOUETTE_ATTRIBUTE);
    for (i = 0; i < silhouette.length; i++) {
      this.videoRAM.pokeOffset(silhouette[i].offset, silhouette[i].bits, 'or');
    }
    // and Wally over them, in his own
    this.videoRAM.setPen(ScreenLayout.WALLY_ATTRIBUTE);
    for (i = 0; i < layer.length; i++) {
      this.videoRAM.pokeOffset(layer[i].offset, layer[i].bits, 'or');
    }
    // ? and his colours point by point (data/zx/colours.json) over that
    var parts = wally && wally.parts ? wally.parts : [];
    for (k = 0; k < parts.length; k++) {
      var own = [];
      GameAreaEntity.spriteBytes(wally.x, wally.y, parts[k].sprites, 0, 32, own);
      own = own.filter(visible);
      this.videoRAM.setPen(parts[k].pen);
      for (i = 0; i < own.length; i++) {
        this.videoRAM.pokeOffset(own[i].offset, own[i].bits, 'or');
      }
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
   * ? Wally's silhouette (the operator, 2026-12-20): ★ the original has no
   * masks — Wally is XORed into the scenery, which shows through him. With
   * COLOURS: NO CLASH he covers what is behind him: his shape a point
   * wider all round, with what it encloses filled, is shown black under
   * his own points — not under his feet, where it would blacken the floor.
   * The sprites of GameLogic.SILHOUETTES likewise; sprites side by side
   * are one shape.
   * @param {Object[]} parts - {x, y, sprites, from, lines}: the sprites of
   *        the shape — two bytes a line from `from` of `sprites`.
   * @param {boolean} [standing] - No points under the shape's lowest
   *        line: Wally's feet (and the fire of room 28) do not blacken what
   *        they stand on.
   * @returns {Object[]} {offset, bits} - The points of the silhouette
   *        outside the shape's own, as bytes of the bitmap.
   */
  static silhouette(parts, standing) {
    var x, y, at, n;
    var left = 0x7FFF, top = 0x7FFF, right = 0, bottom = 0;
    for (n = 0; n < parts.length; n++) {
      left = Math.min(left, parts[n].x);
      top = Math.min(top, parts[n].y);
      right = Math.max(right, parts[n].x+16);
      bottom = Math.max(bottom, parts[n].y+parts[n].lines);
    }
    // the shape with two points of room round it
    var W = right-left+4, H = bottom-top+4;
    // 0 empty, 1 its point, 2 a point beside one, 3 outside
    var state = new Uint8Array(W*H);
    var lowest = -1;
    for (n = 0; n < parts.length; n++) {
      var part = parts[n];
      for (y = 0; y < part.lines; y++) {
        var bits = (part.sprites[part.from+y*2] << 8) | part.sprites[part.from+y*2+1];
        for (x = 0; x < 16; x++) {
          if ((bits & (0x8000 >> x)) !== 0) {
            state[(part.y-top+y+2)*W+part.x-left+x+2] = 1;
            lowest = Math.max(lowest, part.y+y);
          }
        }
      }
    }
    for (at = 0; at < W*H; at++) {
      if (state[at] !== 1) {
        continue;
      }
      for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
          if (state[at+dy*W+dx] === 0) {
            state[at+dy*W+dx] = 2;
          }
        }
      }
    }
    // what is reached from the edge over empty points is outside
    var queue = [0];
    state[0] = 3;
    while (queue.length > 0) {
      at = queue.pop();
      var steps = [];
      if (at % W > 0) { steps.push(at-1); }
      if (at % W < W-1) { steps.push(at+1); }
      if (at >= W) { steps.push(at-W); }
      if (at < (H-1)*W) { steps.push(at+W); }
      for (n = 0; n < steps.length; n++) {
        if (state[steps[n]] === 0) {
          state[steps[n]] = 3;
          queue.push(steps[n]);
        }
      }
    }
    var bytes = {};
    for (at = 0; at < W*H; at++) {
      if (state[at] !== 0 && state[at] !== 2) {
        continue;
      }
      x = left+(at % W)-2;
      y = top+Math.floor(at/W)-2;
      if (standing && y > lowest) {
        continue;
      }
      if (x < 0 || x >= ScreenLayout.COLS*8 || y < 0 || y >= ScreenLayout.HEIGHT) {
        continue;
      }
      var offset = (((y & 0xC0) << 5) | ((y & 0x07) << 8) | ((y & 0x38) << 2))+(x >> 3);
      bytes[offset] = (bytes[offset] || 0) | (0x80 >> (x & 7));
    }
    var result = [];
    for (var key in bytes) {
      result.push({offset: Number(key), bits: bytes[key]});
    }
    return result;
  } // silhouette

  /**
   * The sprites of the layer in the order they are laid, those of one
   * shape together: sprites with a silhouette that lie exactly side by
   * side or one over the other (the two halves of the lying Wally).
   * @param {Object[]} enemies - {@link GameAreaEntity.spriteLayers}.
   * @returns {number[][]} Groups of indexes into `enemies`.
   */
  static groups(enemies) {
    var result = [], of = [];
    for (var k = 0; k < enemies.length; k++) {
      var found = -1;
      for (var j = 0; j < k && found < 0 && (enemies[k].colour & 0x20) !== 0; j++) {
        var dx = Math.abs(enemies[k].x-enemies[j].x), dy = Math.abs(enemies[k].y-enemies[j].y);
        if ((enemies[j].colour & 0x30) === (enemies[k].colour & 0x30) && ((dx == 16 && dy == 0) || (dx == 0 && dy == 16))) {
          found = of[j];
        }
      }
      if (found < 0) {
        found = result.length;
        result.push([]);
      }
      of[k] = found;
      result[found].push(k);
    }
    return result;
  } // groups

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
