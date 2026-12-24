// begin code

/**
 * Composes the original's screens outside the game — the title of the
 * program and the picture the tape shows while it loads — the way the CPC
 * original does: **its routines over its memory**. Two memories of 64 KB
 * here hold the segments of data/cpc/screen.json (tools/cpc/dumpscreen.py)
 * at the original's addresses: `memory` the program's (the list of the
 * title, its strings, the pieces of the drawn `Pyjamarama!`, the font, the
 * table of the 200 line addresses), `tape` those of the tape's first block
 * (the code at `$2000` that draws `MIKRO-GEN PRESENTS` before the program
 * loads). The routines draw into the video memory at `$C000` — mode 0, two
 * pixels a byte — and keep their variables where the original keeps them.
 * tools/cpc/matchscreen.mjs holds both screens against the original, byte
 * by byte.
 *
 * Every method is one routine of the original and its name carries the
 * address (`tape…` for the routines of the tape's first block, which are
 * the program's own at other addresses).
 *
 * ★ **A colour is a mask of the left pixel of a byte** (the register C):
 * the bits 7, 5, 3 and 1 of a byte of mode 0 are the left pixel's pen, and
 * the routine shifts the mask right by one for the right pixel. `$88` is
 * pen 3, `$20` pen 4, `$A8` pen 7.
 *
 * ★ A position is **x in pixels of mode 0** (0-159, the register E) and
 * **y in lines** (D); a character is 8 pixels — four bytes — wide. At an
 * odd x a character lies over five bytes and the routine keeps the other
 * pixel of the first and the last.
 *
 * ★ A string (`$5F55`) is character codes and control codes:
 *
 * - `$00`-`$7F`: the character 8 x 8 of the current font, then 8 pixels to
 *   the right
 * - `$FF`: the end
 * - `$FE c`: the colour from now on
 * - `$FC dx dy`: the position moves by eight times `dx` and `dy`
 * - `$FB lo hi`: the font from now on (`$5E79`, the operand of the
 *   character routine)
 * - `$F9 pen colour`: `SCR SET INK` — the pen gets a colour of the 27
 * - any other code from `$80` on: `n c` follow — the character `c`, `n`
 *   times
 *
 * The tall strings (`$41A0`: characters 8 x 16 of the font `$83DC`) have
 * `$F9`, `$FE`, `$FF` and `$FC dx dy` that moves by `dx` and `dy` as they
 * are.
 *
 * No DOM here (R-001); the same file serves the browser and the tools.
 */
export class ScreenComposer {

  /** the video memory in the original's memory */
  static get VIDEO() { return 0xC000; }
  static get VIDEO_SIZE() { return 0x4000; }

  /**
   * @param {Object} data - data/cpc/screen.json.
   */
  constructor(data) {
    this.data = data;
    /** the 64 KB of the machine with the program */
    this.memory = new Uint8Array(0x10000);
    ScreenComposer.load(this.memory, data.segments, ScreenComposer.MEMORY);
    /** the 64 KB of the machine with the tape's first block */
    this.tape = new Uint8Array(0x10000);
    ScreenComposer.load(this.tape, data.loading.segments, ScreenComposer.TAPE_MEMORY);
    for (var o = 0; o < data.loading.operands.length; o++) {
      this.tape[ScreenComposer.address(ScreenComposer.TAPE_MEMORY, data.loading.operands[o].key)] = data.loading.operands[o].value;
    }
    /** the sixteen pens (colours of the firmware, 0-26), the border and the mode */
    this.inks = new Array(16).fill(0);
    this.border = 0;
    this.mode = 0;
  } // constructor

  /**
   * Puts segments of the original's memory in their places. A segment is
   * named by its key; the table knows where it lives.
   * @param {Uint8Array} memory - The 64 KB.
   * @param {Object[]} segments - `{key, bytes}`, the bytes in base64.
   * @param {Object} table - {@link ScreenComposer.MEMORY} or {@link ScreenComposer.TAPE_MEMORY}.
   */
  static load(memory, segments, table) {
    for (var s = 0; s < segments.length; s++) {
      var binary = atob(segments[s].bytes);
      var address = ScreenComposer.address(table, segments[s].key);
      for (var i = 0; i < binary.length; i++) {
        memory[address+i] = binary.charCodeAt(i);
      }
    }
  } // load

  /**
   * Where a named piece of the original's memory lives.
   * @param {Object} table - The keys and their addresses.
   * @param {string} key
   * @returns {number}
   */
  static address(table, key) {
    if (table[key] === undefined) {
      throw new Error('ScreenComposer: no place in the memory for the key '+key);
    }
    return table[key];
  } // address

  /**
   * The screen as the models show it.
   * @param {Uint8Array} memory - The 64 KB it was drawn in.
   * @returns {Object} `{video, mode, inks, border}` — copies.
   */
  screen(memory) {
    return {
      video: memory.slice(ScreenComposer.VIDEO, ScreenComposer.VIDEO+ScreenComposer.VIDEO_SIZE),
      mode: this.mode,
      inks: this.inks.slice(),
      border: this.border
    };
  } // screen

  // ------------------------------------------------------------ characters

  /**
   * One line of a character: eight pixels of mode 0 out of the bits of a
   * byte — four bytes written whole at an even x; at an odd x the right
   * pixel of the first byte and the left pixel of the fifth are ORed in.
   * @param {Uint8Array} memory - The 64 KB.
   * @param {number} at - The address of the first byte.
   * @param {number} bits - The byte of the glyph.
   * @param {number} left - The mask of the left pixel (the colour).
   * @param {boolean} odd - Whether x is odd.
   */
  static line(memory, at, bits, left, odd) {
    var right = left >> 1;
    var value, i;
    if (!odd) {
      for (i = 0; i < 4; i++) {
        value = 0;
        if (bits & (0x80 >> (2*i))) { value |= left; }
        if (bits & (0x40 >> (2*i))) { value |= right; }
        memory[(at+i) & 0xFFFF] = value;
      }
      return;
    }
    if (bits & 0x80) { memory[at & 0xFFFF] |= right; }
    for (i = 0; i < 3; i++) {
      value = 0;
      if (bits & (0x40 >> (2*i))) { value |= left; }
      if (bits & (0x20 >> (2*i))) { value |= right; }
      memory[(at+1+i) & 0xFFFF] = value;
    }
    if (bits & 0x01) { memory[(at+4) & 0xFFFF] |= left; }
  } // line

  /**
   * A character 8 pixels wide, each line of its glyph on `height` lines of
   * the screen.
   * @param {Uint8Array} memory - The 64 KB.
   * @param {number} glyph - The address of the glyph's eight bytes.
   * @param {number} lines - The table of the line addresses.
   * @param {number} pair - Where the routine keeps the two masks.
   * @param {number} height - Lines of the screen a line of the glyph.
   * @param {number} c - The colour.
   * @param {number} d - y.
   * @param {number} e - x.
   */
  static glyph(memory, glyph, lines, pair, height, c, d, e) {
    memory[pair] = c;
    memory[pair+1] = c >> 1;
    var y = d;
    for (var row = 0; row < 8; row++) {
      var bits = memory[(glyph+row) & 0xFFFF];
      for (var n = 0; n < height; n++) {
        var table = (lines+2*y) & 0xFFFF;
        var at = (memory[table] | (memory[(table+1) & 0xFFFF] << 8))+(e >> 1);
        ScreenComposer.line(memory, at, bits, c, (e & 1) != 0);
        y++;
      }
    }
  } // glyph

  /**
   * ★ `$5E5D`: a character 8 x 8 of the font `($5E79)`.
   * @param {number} a - The character.
   * @param {number} c - The colour.
   * @param {number} d - y.
   * @param {number} e - x.
   */
  char5E5D(a, c, d, e) {
    var memory = this.memory;
    var font = memory[0x5E79] | (memory[0x5E7A] << 8);
    ScreenComposer.glyph(memory, font+a*8, 0xA2D5, 0x5F45, 1, c, d, e);
  } // char5E5D

  /**
   * ★ `$5D51`: a character 8 x 16 of the font `$83DC` — every line of the
   * glyph twice.
   */
  char5D51(a, c, d, e) {
    ScreenComposer.glyph(this.memory, 0x83DC+a*8, 0xA2D5, 0x5F45, 2, c, d, e);
  } // char5D51

  /**
   * ★ `SCR SET INK` (`$BC32`) as the strings call it: both colours of the
   * pen the same.
   * @param {number} pen - A.
   * @param {number} color - B and C: a colour of the firmware, 0-26.
   */
  ink(pen, color) {
    this.inks[pen & 0x0F] = color;
  } // ink

  /**
   * ★ `$5F55`: prints a string.
   * @param {number} hl - The string.
   * @param {number} c - The colour the routine is entered with.
   * @param {number} d - y.
   * @param {number} e - x.
   */
  print5F55(hl, c, d, e) {
    var memory = this.memory;
    for (;;) {
      var code = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (code < 0x80) {
        this.char5E5D(code, c, d, e);
        e = (e+8) & 0xFF;
      } else if (code == 0xF9) {
        this.ink(memory[hl], memory[(hl+1) & 0xFFFF]);
        hl = (hl+2) & 0xFFFF;
      } else if (code == 0xFF) {
        // `$44F5`: the name of an object carried follows a `$FA`; never on
        // these screens
        return;
      } else if (code == 0xFE) {
        c = memory[hl];
        hl = (hl+1) & 0xFFFF;
      } else if (code == 0xFC) {
        e = (e+(memory[hl] << 3)) & 0xFF;
        d = (d+(memory[(hl+1) & 0xFFFF] << 3)) & 0xFF;
        hl = (hl+2) & 0xFFFF;
      } else if (code == 0xFB) {
        memory[0x5E79] = memory[hl];
        memory[0x5E7A] = memory[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
      } else {
        var count = memory[hl] || 0x100;
        var character = memory[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
        for (; count > 0; count--) {
          this.char5E5D(character, c, d, e);
          e = (e+8) & 0xFF;
        }
      }
    }
  } // print5F55

  /**
   * ★ `$41A0`: prints a tall string.
   */
  print41A0(hl, c, d, e) {
    var memory = this.memory;
    for (;;) {
      var code = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (code == 0xF9) {
        this.ink(memory[hl], memory[(hl+1) & 0xFFFF]);
        hl = (hl+2) & 0xFFFF;
      } else if (code == 0xFF) {
        return;
      } else if (code == 0xFE) {
        c = memory[hl];
        hl = (hl+1) & 0xFFFF;
      } else if (code == 0xFC) {
        e = (e+memory[hl]) & 0xFF;
        d = (d+memory[(hl+1) & 0xFFFF]) & 0xFF;
        hl = (hl+2) & 0xFFFF;
      } else {
        this.char5D51(code, c, d, e);
        e = (e+8) & 0xFF;
      }
    }
  } // print41A0

  /**
   * ★ `$3142`: clears the video memory. (The original's `LDIR` runs two
   * bytes over, into the first two bytes of the memory; nothing of these
   * screens is there — roomRenderer.js has it whole.)
   */
  clear3142() {
    this.memory.fill(0, 0xC000, 0x10000);
  } // clear3142

  /**
   * ★ `$3A1A`: the screen of a list — entries `x y string flag`, a tall
   * string when the flag is not nought, to the `$FF`.
   * @param {number} hl - The list.
   */
  list3A1A(hl) {
    var memory = this.memory;
    while (memory[hl] != 0xFF) {
      var e = memory[hl], d = memory[hl+1];
      var c = memory[hl+2], b = memory[hl+3];
      var flag = memory[hl+4];
      hl += 5;
      // ★ the colour the string starts with is the low byte of its address
      if (flag) {
        this.print41A0((b << 8) | c, c, d, e);
      } else {
        this.print5F55((b << 8) | c, c, d, e);
      }
    }
  } // list3A1A

  /**
   * ★ `$2057`: mode 0, the border and the sixteen pens of the table
   * `$2047`.
   */
  colors2057() {
    var title = this.data.title;
    this.mode = title.mode;
    this.border = title.border;
    for (var pen = 0; pen < 16; pen++) {
      this.ink(pen, this.memory[title.inks+pen]);
    }
  } // colors2057

  // ----------------------------------------------------------------- title

  /**
   * ★ The title (`$34E2`, to its wait for a key): the colours of the game
   * (`$2057`, done at the start of the program), two pens of the title's
   * own, the screen cleared and the list `$3C5D` — the drawn `Pyjamarama!`,
   * `STARRING WALLY WEEK BY MIKRO-GEN`.
   * @returns {Object} `{video, mode, inks, border}`.
   */
  title() {
    var title = this.data.title;
    this.colors2057();
    for (var i = 0; i < title.set.length; i++) {
      this.ink(title.set[i][0], title.set[i][1]);
    }
    this.clear3142();
    this.list3A1A(title.list);
    return this.screen(this.memory);
  } // title

  // ------------------------------------------------- the tape's first block

  /**
   * ★ `$2033` of the tape's first block: `$5E5D` — a character 8 x 8 of
   * the font `($204F)`.
   */
  tapeChar2033(a, c, d, e) {
    var tape = this.tape;
    var font = tape[0x204F] | (tape[0x2050] << 8);
    ScreenComposer.glyph(tape, font+a*8, 0x23BD, 0x211B, 1, c, d, e);
  } // tapeChar2033

  /**
   * ★ `$22C9` of the tape's first block: a character 8 x 32 of the font
   * `$254D` — every line of the glyph four times. ★ At an odd x the
   * routine jumps into its own data; the block never does it.
   */
  tapeChar22C9(a, c, d, e) {
    if (e & 1) {
      throw new Error('tapeChar22C9: odd x');
    }
    ScreenComposer.glyph(this.tape, 0x254D+a*8, 0x23BD, 0x211B, 4, c, d, e);
  } // tapeChar22C9

  /**
   * ★ `$211D` of the tape's first block: `$5F55` without `$F9`.
   */
  tapePrint211D(hl, c, d, e) {
    var tape = this.tape;
    for (;;) {
      var code = tape[hl];
      hl = (hl+1) & 0xFFFF;
      if (code < 0x80) {
        this.tapeChar2033(code, c, d, e);
        e = (e+8) & 0xFF;
      } else if (code == 0xFF) {
        return;
      } else if (code == 0xFE) {
        c = tape[hl];
        hl = (hl+1) & 0xFFFF;
      } else if (code == 0xFC) {
        e = (e+(tape[hl] << 3)) & 0xFF;
        d = (d+(tape[(hl+1) & 0xFFFF] << 3)) & 0xFF;
        hl = (hl+2) & 0xFFFF;
      } else if (code == 0xFB) {
        tape[0x204F] = tape[hl];
        tape[0x2050] = tape[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
      } else {
        var count = tape[hl] || 0x100;
        var character = tape[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
        for (; count > 0; count--) {
          this.tapeChar2033(character, c, d, e);
          e = (e+8) & 0xFF;
        }
      }
    }
  } // tapePrint211D

  /**
   * ★ `$2833` of the tape's first block: `$41A0` with the characters of
   * `$22C9`.
   */
  tapePrint2833(hl, c, d, e) {
    var tape = this.tape;
    for (;;) {
      var code = tape[hl];
      hl = (hl+1) & 0xFFFF;
      if (code == 0xF9) {
        this.ink(tape[hl], tape[(hl+1) & 0xFFFF]);
        hl = (hl+2) & 0xFFFF;
      } else if (code == 0xFF) {
        return;
      } else if (code == 0xFE) {
        c = tape[hl];
        hl = (hl+1) & 0xFFFF;
      } else if (code == 0xFC) {
        e = (e+tape[hl]) & 0xFF;
        d = (d+tape[(hl+1) & 0xFFFF]) & 0xFF;
        hl = (hl+2) & 0xFFFF;
      } else {
        this.tapeChar22C9(code, c, d, e);
        e = (e+8) & 0xFF;
      }
    }
  } // tapePrint2833

  /**
   * ★ The picture the tape shows while the program loads: the code of the
   * tape's first block (`$2000`) draws its list `$2710` — the drawn
   * `Pyjamarama!` and `MIKRO-GEN PRESENTS` — into the screen the BASIC left:
   * mode 0, cleared, the BASIC's pens.
   * @returns {Object} `{video, mode, inks, border}`.
   */
  loading() {
    var loading = this.data.loading;
    var tape = this.tape;
    this.mode = loading.mode;
    this.border = loading.border;
    this.inks = loading.inks.slice();
    tape.fill(0, 0xC000, 0x10000);
    var hl = loading.list;
    while (tape[hl] != 0xFF) {
      var e = tape[hl], d = tape[hl+1];
      var c = tape[hl+2], b = tape[hl+3];
      var flag = tape[hl+4];
      hl += 5;
      if (flag) {
        this.tapePrint2833((b << 8) | c, c, d, e);
      } else {
        this.tapePrint211D((b << 8) | c, c, d, e);
      }
    }
    return this.screen(tape);
  } // loading

} // ScreenComposer

/**
 * Where the named pieces of data/cpc/screen.json live in the program's
 * memory: the key of a segment and its address (tools/cpc/dumpscreen.py
 * holds every key against this table).
 */
ScreenComposer.MEMORY = {
  // data/cpc/screen.json (tools/cpc/dumpscreen.py)
  inks: 0x2047,
  titleList: 0x3A3D,
  titleFont1: 0x84DC,
  titleFont2: 0x85E4,
  titleFont3: 0x8604,
  titleFont4: 0x8614,
  titleFont5: 0x8624,
  titleFont6: 0x8634,
  titleFont7: 0x866C,
  titleFont8: 0x8694,
  titleFont9: 0x86A4,
  screenLineTable: 0xA2D5,
};

/**
 * The same for `loading` of data/cpc/screen.json: the memory of the tape's
 * first block, a program of its own at its own addresses.
 */
ScreenComposer.TAPE_MEMORY = {
  // data/cpc/screen.json (tools/cpc/dumpscreen.py)
  fontLow: 0x204F,
  fontHigh: 0x2050,
  loadingData1: 0x2179,
  loadingData2: 0x23BD,
  loadingData3: 0x2655,
  loadingData4: 0x2775,
  loadingData5: 0x2785,
  loadingData6: 0x2795,
  loadingData7: 0x27A5,
  loadingData8: 0x27B5,
  loadingData9: 0x27DD,
  loadingData10: 0x281D,
};
