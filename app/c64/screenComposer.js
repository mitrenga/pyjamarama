// begin code

/**
 * Composes the original's screens outside the game — the title and the
 * menu of the controls — the way the C64 original does: **its routines
 * over its memory**. The 64 KB here hold the segments of
 * data/c64/screen.json (tools/c64/dumpscreen.py) at the original's
 * addresses: the address tables, the font, the title picture, the texts;
 * the routines draw into the hires bitmap at `$E000` and the matrix of
 * colours at `$CC00` (bank 3 of the VIC-II, `$D018` = `$38`) and keep their
 * variables where the original keeps them (`$0F` the colour of a text,
 * `$5D` the colour a screen is filled with, `$4235`-`$423B` the controls).
 * tools/c64/matchscreen.mjs holds every screen against the original, byte
 * by byte.
 *
 * Every method is one routine of the original and its name carries the
 * address. ★ A text is a string of character codes and control codes
 * (`$3DB5`):
 *
 * - `$00`-`$7F`: the character, **8 x 16** — the eight bytes of the glyph
 *   each on two lines (`$589C`) — then a column to the right
 * - `$FF`: the end of the string
 * - `$FE c`: the colour of the cells from now on (the matrix byte: high
 *   nibble the ink)
 * - any other code from `$80` on: `dx dy` follow — the position moves by
 *   them, both added modulo 256
 *
 * No DOM here (R-001); the same file serves the browser and the tools.
 */
export class ScreenComposer {

  /** the bitmap and the matrix of colours in the original's memory */
  static get BITMAP() { return 0xE000; }
  static get MATRIX() { return 0xCC00; }

  /**
   * @param {Object} data - data/c64/screen.json.
   */
  constructor(data) {
    this.data = data;
    /** the 64 KB of the machine */
    this.memory = new Uint8Array(0x10000);
    for (var s = 0; s < data.segments.length; s++) {
      var address = ScreenComposer.MEMORY[data.segments[s].key];
      if (address === undefined) {
        throw new Error('ScreenComposer: no place in the memory for the key '+data.segments[s].key);
      }
      this.memory.set(ScreenComposer.base64(data.segments[s].bytes), address);
    }
    /** `$D020` */
    this.border = 0;
  } // constructor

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

  /** @returns {Uint8Array} The 8000 bytes of the bitmap, a view. */
  get bitmap() {
    return this.memory.subarray(ScreenComposer.BITMAP, ScreenComposer.BITMAP+8000);
  } // bitmap

  /** @returns {Uint8Array} The 1000 bytes of the matrix of colours, a view. */
  get matrix() {
    return this.memory.subarray(ScreenComposer.MATRIX, ScreenComposer.MATRIX+1000);
  } // matrix

  /**
   * The screen as the models show it.
   * @returns {Object} `{bitmap, matrix, border}` — copies.
   */
  screen() {
    return {bitmap: this.bitmap.slice(), matrix: this.matrix.slice(), border: this.border};
  } // screen

  // ---------------------------------------------------------------- memory

  /**
   * ★ `$41E8`: the start of the program clears bank 3 from `$C000` (42 x 97
   * bytes — the blocks of the sprites and the matrix) and the whole bitmap.
   */
  init41E8() {
    this.memory.fill(0, 0xC000, 0xC000+0x2A*0x61);
    this.memory.fill(0, 0xE000, 0xE000+0xC8*0x28);
  } // init41E8

  /**
   * ★ `$4168`: clears the screen — the matrix `$CC00`-`$CFE7` and the
   * bitmap `$E000`-`$FDFF` (★ 24 rows of cells: the 25th stays).
   */
  clear4168() {
    this.memory.fill(0, 0xCC00, 0xCFE8);
    this.memory.fill(0, 0xE000, 0xFE00);
  } // clear4168

  /**
   * ★ `$41C1`: the whole matrix in the colour `($5D)`.
   */
  fill41C1() {
    this.memory.fill(this.memory[0x5D], 0xCC00, 0xCFE8);
  } // fill41C1

  /**
   * ★ `$4B5C`: the title picture, 32 x 24 cells from column 4 on — the
   * colours row by row, then the bitmap, 256 bytes a row of cells.
   */
  picture4B5C() {
    var memory = this.memory;
    var colors = this.data.title.colors, bitmap = this.data.title.bitmap;
    var from = colors.from, to = colors.to;
    for (var row = 0; row < colors.rows; row++) {
      for (var i = 0; i < colors.cols; i++) {
        memory[(to+i) & 0xFFFF] = memory[(from+i) & 0xFFFF];
      }
      from += 0x20;
      to += 0x28;
    }
    from = bitmap.from;
    to = bitmap.to;
    for (row = 0; row < bitmap.rows; row++) {
      for (i = 0; i < bitmap.bytes; i++) {
        memory[(to+i) & 0xFFFF] = memory[(from+i) & 0xFFFF];
      }
      from += 0x100;
      to += 0x140;
    }
  } // picture4B5C

  // ------------------------------------------------------------------ text

  /**
   * ★ `$589C`: a character 8 x 16 in the colour `($0F)`. The routine adds 4
   * to the column itself — the texts are laid out for the 32 columns of the
   * picture.
   * @param {number} code - A.
   * @param {number} col - X.
   * @param {number} row - Y: the upper of the two rows of cells.
   */
  char589C(code, col, row) {
    var memory = this.memory;
    var x = (col+4) & 0xFF;
    var glyph = (0x5AAE+code*8) & 0xFFFF;
    var cell = memory[0x5710+row] | (memory[0x5729+row] << 8);
    var color = memory[0x0F];
    memory[(cell+x) & 0xFFFF] = color;
    // TYA: CLC: ADC #$28 — the cell below, the index is a byte
    memory[(cell+((x+0x28) & 0xFF)) & 0xFFFF] = color;
    var at = ((memory[0x5677+row] | (memory[0x56A7+row] << 8))
              +(memory[0x56C0+x] | (memory[0x56E8+x] << 8))) & 0xFFFF;
    for (var y = 0; y < 4; y++) {
      var b = memory[(glyph+y) & 0xFFFF];
      memory[(at+y) & 0xFFFF] = b;
      at = (at+1) & 0xFFFF;
      memory[(at+y) & 0xFFFF] = b;
    }
    // the lower cell: 320 bytes on, less the four the pointer has moved
    at = (at+0x138) & 0xFFFF;
    for (y = 4; y < 8; y++) {
      b = memory[(glyph+y) & 0xFFFF];
      memory[(at+y) & 0xFFFF] = b;
      at = (at+1) & 0xFFFF;
      memory[(at+y) & 0xFFFF] = b;
    }
  } // char589C

  /**
   * ★ `$3DB5`: prints a string.
   * @param {number} address - `($0B)`: the string.
   * @param {number} col - X.
   * @param {number} row - Y.
   * @returns {Object} Where the routine ended: `{col, row}`.
   */
  print3DB5(address, col, row) {
    var memory = this.memory;
    for (;;) {
      var code = memory[address];
      address = (address+1) & 0xFFFF;
      if (code < 0x80) {
        this.char589C(code, col, row);
        col = (col+1) & 0xFF;
      } else if (code == 0xFF) {
        break;
      } else if (code == 0xFE) {
        memory[0x0F] = memory[address];
        address = (address+1) & 0xFFFF;
      } else {
        col = (col+memory[address]) & 0xFF;
        row = (row+memory[(address+1) & 0xFFFF]) & 0xFF;
        address = (address+2) & 0xFFFF;
      }
    }
    return {col: col, row: row};
  } // print3DB5

  // ----------------------------------------------------------------- title

  /**
   * ★ The title (`$5076`): the border white, the matrix filled white on
   * white, the picture and `PRESS A KEY FOR MENU` under it. Drawn here over
   * the memory the start of the program leaves (`$41E8`).
   * @returns {Object} `{bitmap, matrix, border}`.
   */
  title() {
    var title = this.data.title;
    this.init41E8();
    this.border = title.border;
    this.memory[0x5D] = title.fill;
    this.fill41C1();
    this.picture4B5C();
    this.print3DB5(title.text, title.col, title.row);
    return this.screen();
  } // title

  // ------------------------------------------------------------------ menu

  /**
   * ★ `$51FD`: the name of a key — the character of the table `$521F` for
   * the row and the column the keyboard scan found.
   * @param {number} columns - `($36)`: what `$DC01` read, one bit clear.
   * @param {number} rows - `($37)`: what was written to `$DC00`, one bit clear.
   * @returns {number} The character.
   */
  keyName51FD(columns, rows) {
    var col = 0;
    while (col < 8 && (columns & (1 << col))) {
      col++;
    }
    var row = 0;
    while (row < 8 && (rows & (1 << row))) {
      row++;
    }
    return this.memory[(0x521F+row*8+col) & 0xFFFF];
  } // keyName51FD

  /**
   * ★ `$53D1`: what the menu shows beside LEFT, RIGHT and JUMP/FIRE — the
   * names of the three keys, or the mark `#` three times with the joystick.
   */
  keys53D1() {
    var memory = this.memory;
    memory[0x0F] = 0x40;
    if (memory[0x4235]) {
      this.char589C(0x23, 0x09, 0x0D);
      this.char589C(0x23, 0x1B, 0x0D);
      this.char589C(0x23, 0x14, 0x10);
      return;
    }
    this.char589C(this.keyName51FD(memory[0x4237], memory[0x4236]), 0x09, 0x0D);
    this.char589C(this.keyName51FD(memory[0x4239], memory[0x4238]), 0x1B, 0x0D);
    this.char589C(this.keyName51FD(memory[0x423B], memory[0x423A]), 0x14, 0x10);
  } // keys53D1

  /**
   * ★ The menu of the controls (`$5312`, to its wait for a key): `1`
   * joystick in port 1, `2` define keys, ENTER to start. The border is
   * black by then (`$4AE0`).
   * @returns {Object} `{bitmap, matrix, border}`.
   */
  menu5312() {
    var menu = this.data.menu;
    this.border = 0;
    this.clear4168();
    this.print3DB5(menu.text, menu.col, menu.row);
    this.keys53D1();
    return this.screen();
  } // menu5312

  /**
   * ★ The key `1` in the menu (`$5331`): the joystick.
   * @returns {Object} `{bitmap, matrix, border}`.
   */
  joystick5331() {
    this.memory[0x4235] = 1;
    this.keys53D1();
    return this.screen();
  } // joystick5331

  /**
   * ★ The key `2` in the menu (`$534B`), a step at a time: the screen with
   * the question for a key, then the key's name after it and the next
   * question.
   * @param {number} step - 0: the first question; 1-3: the key for left,
   *        right, jump was pressed.
   * @param {number} [columns] - `($36)` of the key.
   * @param {number} [rows] - `($37)` of the key.
   * @returns {Object} `{bitmap, matrix, border}`.
   */
  define534B(step, columns, rows) {
    var memory = this.memory;
    var define = this.data.menu.define;
    if (step == 0) {
      this.clear4168();
      memory[0x4235] = 0;
    } else {
      memory[0x4237+(step-1)*2] = columns;
      memory[0x4236+(step-1)*2] = rows;
      this.char589C(this.keyName51FD(columns, rows), 0x1A, define[step-1].row);
    }
    if (step < define.length) {
      this.print3DB5(define[step].text, 4, define[step].row);
    }
    return this.screen();
  } // define534B

} // ScreenComposer

/**
 * Where the named pieces of data/c64/screen.json live in the original's
 * memory: the key of a segment and its address (tools/c64/dumpscreen.py
 * holds every key against this table).
 */
ScreenComposer.MEMORY = {
  // data/c64/screen.json (tools/c64/dumpscreen.py)
  controls: 0x4235,
  introText: 0x495E,
  keyNames: 0x521F,
  menuTexts: 0x525F,
  spriteBlockHigh: 0x5647,
  spriteBlockLow: 0x5677,
  bitmapLineHigh: 0x56A7,
  columnTimes8: 0x56C0,
  colourLineTable: 0x5710,
  font: 0x5AAE,
  titleColours: 0x8F67,
  titleBitmap: 0x9267,
};
