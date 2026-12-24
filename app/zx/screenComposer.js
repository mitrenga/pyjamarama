// begin code

/**
 * Composes the original's screens outside the game out of its own data, as
 * 6912 bytes of ZX Spectrum video memory (data/zx/screen.json,
 * tools/dumpscreen.py). tools/matchscreen.mjs holds every screen against the
 * video memory of the running original, byte by byte.
 *
 * ★ The original prints everything — the texts, the panel and the rooms —
 * with one routine, `$E18F`: a string of character codes and control codes,
 * printed into cells 8 x 8 by `$C100` with the current attribute and the
 * current character set. {@link ScreenComposer#print} is its conversion:
 *
 * - `$00`-`$7F`: the character with that code, then a column to the right
 * - `$FF`: the end of the string
 * - `$FE a`: the attribute of the cells from now on
 * - `$FC dx dy`: moves the position (both added modulo 256)
 * - `$FB lo hi`: the character set from now on (the original writes the
 *   address into the operand at `$C131`, so it **outlasts the string**)
 * - any other code `$80`-`$FA`, `$FD`: `n c` follow — the character `c`
 *   `n` times
 *
 * No DOM here (R-001); the same file serves the browser and the tools.
 */
export class ScreenComposer {

  /**
   * @param {Object} data - data/zx/screen.json.
   */
  constructor(data) {
    this.data = data;
    this.charsets = {};
    // the strings name a set by its address (`$FB lo hi`), the data by a key
    data.charsets.forEach((set) => {
      var address = ScreenComposer.CHARSETS[set.key];
      if (address === undefined) {
        throw new Error('ScreenComposer: no place in the memory for the character set '+set.key);
      }
      this.charsets[address] = {first: set.first, glyphs: ScreenComposer.base64(set.glyphs)};
    });
    // ★ the operand of `LD DE,nn` at `$C130`: the set in force
    this.charset = data.defaultCharset;
  } // constructor

  /** @returns {Uint8Array} An empty screen: 6144 bytes of bitmap, 768 attributes. */
  static newScreen() {
    return new Uint8Array(6912);
  } // newScreen

  /**
   * Bytes out of base64.
   * @param {string} text
   * @returns {Uint8Array}
   */
  static base64(text) {
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } // base64

  /**
   * Bytes out of a hexadecimal string.
   * @param {string} text
   * @returns {Uint8Array}
   */
  static hex(text) {
    var bytes = new Uint8Array(text.length/2);
    for (var i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(text.substr(i*2, 2), 16);
    }
    return bytes;
  } // hex

  /**
   * ★ `$C100`: one character into a cell — the attribute, then the eight
   * bytes of the glyph out of the current set (`set + 8 × code`).
   * @param {Uint8Array} screen - The video memory.
   * @param {number} code - The character.
   * @param {number} row - 0-23.
   * @param {number} col - 0-31.
   * @param {number} attribute
   */
  char(screen, code, row, col, attribute) {
    var cell = ((row & 0x18) << 8) | ((row & 7) << 5) | col;
    screen[0x1800+row*32+col] = attribute;
    var set = this.charsets[this.charset];
    var at = set ? (code-set.first)*8 : -1;
    for (var line = 0; line < 8; line++) {
      // a set or a code the data do not carry prints nothing: the tool that
      // matches the screens says so
      screen[cell | (line << 8)] = (set && at >= 0 && at+line < set.glyphs.length) ? set.glyphs[at+line] : 0;
    }
  } // char

  /**
   * ★ `$E18F`: prints a string from a cell on.
   * @param {Uint8Array} screen - The video memory.
   * @param {Uint8Array} string - The codes, `$FF` at the end.
   * @param {number} row - The register `D`.
   * @param {number} col - The register `E`.
   * @param {number} [attribute] - The register `C` on entry.
   * @returns {Object} Where the routine ended: `{row, col, attribute}`.
   */
  print(screen, string, row, col, attribute) {
    var c = attribute === undefined ? 0 : attribute;
    var i = 0;
    while (i < string.length) {
      var code = string[i++];
      if (code < 0x80) {
        this.char(screen, code, row, col, c);
        col = (col+1) & 0xFF;
      } else if (code == 0xFF) {
        break;
      } else if (code == 0xFE) {
        c = string[i++];
      } else if (code == 0xFC) {
        col = (col+string[i++]) & 0xFF;
        row = (row+string[i++]) & 0xFF;
      } else if (code == 0xFB) {
        this.charset = string[i] | (string[i+1] << 8);
        i += 2;
      } else {
        var count = string[i++];
        var repeated = string[i++];
        // ★ DJNZ: a count of nought is 256
        for (var n = count == 0 ? 256 : count; n > 0; n--) {
          this.char(screen, repeated, row, col, c);
          col = (col+1) & 0xFF;
        }
      }
    }
    return {row: row, col: col, attribute: c};
  } // print

  /**
   * ★ The title (`$B2C5`): the loading picture back on the screen and
   * `PRESS A  KEY TO CONTINUE` on the bottom row over it.
   * @param {Uint8Array} screen - The video memory.
   * @param {Uint8Array} picture - The 6912 bytes of the loading picture
   *        (data/zx/loading.json: the block without its flag).
   */
  title(screen, picture) {
    screen.set(picture.subarray(0, 6912));
    var title = this.data.title;
    this.print(screen, ScreenComposer.hex(title.string), title.row, title.col);
  } // title

} // ScreenComposer

/**
 * Where the character sets of data/zx/screen.json live in the original's
 * memory: the key of a set and the address the strings call it by
 * (tools/dumpscreen.py holds the keys against this table).
 */
ScreenComposer.CHARSETS = {
  titleFont: 0xC18B
};

export default ScreenComposer;
