const { ZXFonts8x8 } = await import('../svision/js/platform/canvas2D/zx/zxFonts8x8.js?ver='+window.srcVersion);
// begin code

/**
 * What the screen goes through while the tape loads — the ROM, the line of
 * BASIC and the original's turbo loader, as writes into 6912 bytes of video
 * memory.
 *
 * ★ The tape (sources/docs/tape_layout.md): a header and a BASIC program the
 * ROM loads, whose line 10 clears the screen, prints `LOADING` and jumps
 * into machine code hidden in its variables; that code is a modified copy of
 * the ROM's LD-BYTES and reads two blocks without headers at a faster
 * speed — the picture to `$4000` and the program. So this is the list of
 * what happens to the screen, step by step, **measured** on a load simulated
 * pulse by pulse (tools/traceloading.py) and checked against it frame by
 * frame by tools/matchtape.mjs:
 *
 * 1. {@link RomLoader#reset}: the screen of BASIC — white, attributes `$38`
 * 2. {@link RomLoader#programName}: the ROM's `Program: PYJAMARAMA` on row 1
 * 3. {@link RomLoader#runBasic}: `BORDER 7: PAPER 7: INK 0: BRIGHT 0:
 *    FLASH 0: CLS: PRINT AT 12,12;"LOADING"`
 * 4. {@link RomLoader#byte}: the picture, a byte of the turbo block at a
 *    time from `$4000` on — it writes over `LOADING` on its way. The loader
 *    reads 6913 bytes: the last one is its checksum and falls on `$5B00`,
 *    past the video memory
 *
 * The numbers of the BASIC come from data/zx/loading.json, where
 * tools/mktape.py put them out of the BASIC's own line.
 *
 * `dirty` collects the offsets written since the caller last emptied it, so
 * a model copies only those into its screen entity. No DOM here (R-001).
 */
export class RomLoader {

  /**
   * @param {Object} loading - data/loading.json.
   * @param {function(number): Uint8Array} [glyph] - The eight bytes of the
   *        ROM font's character with the given code; svision's by default.
   */
  constructor(loading, glyph) {
    this.basic = loading.basic;
    this.glyph = glyph || RomLoader.romGlyph();
    this.screen = new Uint8Array(6912);
    this.dirty = [];
    // ★ ATTR-P of BASIC after NEW: black on white
    this.attribute = RomLoader.BASIC_ATTRIBUTE;
    this.border = RomLoader.BASIC_BORDER;
  } // constructor

  /**
   * The ROM's font out of svision's ZXFonts8x8, by character code (the
   * table is in the ROM's order: 96 is £, 127 is ©).
   * @returns {function(number): Uint8Array}
   */
  static romGlyph() {
    var fonts = new ZXFonts8x8({}, false);
    return (code) => fonts.glyphBytes(code == 0x60 ? '£' : (code == 0x7F ? '©' : String.fromCharCode(code)));
  } // romGlyph

  /** writes a byte at its offset from `$4000` and notes it */
  write(offset, value) {
    if (this.screen[offset] !== value) {
      this.screen[offset] = value;
      this.dirty.push(offset);
    }
  } // write

  /** fills the bitmap with nought and rows `from`..`to` with an attribute */
  fill(from, to, attribute) {
    for (var offset = 0; offset < 0x1800; offset++) {
      this.write(offset, 0);
    }
    for (offset = 0x1800+from*32; offset < 0x1800+(to+1)*32; offset++) {
      this.write(offset, attribute);
    }
  } // fill

  /**
   * A text in the ROM font from a cell on, each cell getting the attribute.
   * @param {number} row - 0-23.
   * @param {number} col - 0-31.
   * @param {string} text - Codes 32-127.
   * @param {number} attribute - ATTR-T.
   */
  print(row, col, text, attribute) {
    for (var i = 0; i < text.length && col+i < 32; i++) {
      var bytes = this.glyph(text.charCodeAt(i));
      var cell = ((row >> 3) << 11) | ((row & 7) << 5) | (col+i);
      for (var line = 0; line < 8; line++) {
        this.write(cell | (line << 8), bytes[line]);
      }
      this.write(0x1800+row*32+col+i, attribute);
    }
  } // print

  /** 1. the screen `LOAD ""` starts on */
  reset() {
    this.attribute = RomLoader.BASIC_ATTRIBUTE;
    this.border = RomLoader.BASIC_BORDER;
    this.fill(0, 23, this.attribute);
  } // reset

  /**
   * 2. ★ the ROM has found the BASIC's header: `Program: ` and the name on
   * row 1 (a newline comes first).
   * @param {string} name - The ten characters of the header.
   */
  programName(name) {
    this.print(1, 0, 'Program: '+name, this.attribute);
  } // programName

  /**
   * 3. ★ line 10 of the BASIC: the colours, `CLS` and the text. The main
   * screen takes ATTR-P; the two lines of the lower screen take the border's
   * colour as paper with the ink the ROM picks against it (BORDCR).
   */
  runBasic() {
    var b = this.basic;
    this.border = b.border;
    this.attribute = (b.flash << 7) | (b.bright << 6) | (b.paper << 3) | b.ink;
    this.fill(0, 21, this.attribute);
    var bordcr = (b.border << 3) | (b.border < 4 ? 7 : 0);
    for (var offset = 0x1800+22*32; offset < 0x1B00; offset++) {
      this.write(offset, bordcr);
    }
    this.print(b.print.row, b.print.col, b.print.text, this.attribute);
  } // runBasic

  /**
   * 4. ★ a byte of the picture's block, straight into the video memory.
   * @param {number} at - Its offset from `$4000`.
   * @param {number} value - The byte.
   */
  byte(at, value) {
    if (at >= 0 && at < 6912) {
      this.write(at, value);
    }
  } // byte

} // RomLoader

/** ★ ATTR-P after NEW: black ink on white paper */
RomLoader.BASIC_ATTRIBUTE = 0x38;
/** ★ and the border white */
RomLoader.BASIC_BORDER = 7;
