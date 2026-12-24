// classic script (importScripts): no import, no export — R-001
// begin code

/**
 * The screen routines of the Amstrad CPC original over the original's
 * memory: characters, strings, sprites, the building of a room, the panel.
 *
 * **The style is the original's code over its memory, the screen included**
 * (the operator, 2026-12-13; ZADANI chap. 10/2). Every method is one routine
 * of the original, named by its address, and reads and writes the 64 KB at
 * the original's addresses — the tables and the strings (put there out of
 * data/cpc/*.json), the video memory at `$C000` and the original's own
 * variables.
 *
 * ★ The screen is **mode 0**: 160 x 200, two pixels a byte, sixteen pens.
 * The left pixel of a byte has the bits 7, 5, 3, 1 of the pen's number, the
 * right one 6, 4, 2, 0. What the routines call a colour (register C) is the
 * byte's mask of the left pixel — `$88` pen 3, `$20` pen 4, `$A8` pen 7,
 * `$08` pen 2, `$82` pen 9 — and the right pixel is that mask shifted right.
 * A line of the raster is 80 bytes; the table `$A2D5` has the address of
 * each of the 200 lines. The routines' x is in pixels of mode 0 (0-159),
 * y in lines.
 *
 * ★ The original keeps some of its state **in the operands of its
 * instructions**; the routines here read and write those bytes at the same
 * addresses:
 *
 * - `$5E79`-`$5E7A`: the character set of `$5E5D` and `$5C68`
 *   (`LD BC,nn`), set by the code `$FB` of a string, by the frame `$2C5C`
 *   and by the panel `$43EB`
 * - `$5FAE`-`$5FAF`, `$5F9E`-`$5F9F`: which character routine `$5F55` calls
 *   (`CALL nn`) — `$5E5D`, or `$5C68` that draws a room upside down; set by
 *   the codes `$F3` / `$F4` of a room's list
 * - `$2186`, `$21C6`: how many bytes of a line the sprite routine `$213F`
 *   draws (`LD B,n`) — 6, or 8 for the lives
 * - `$2177`, `$21B7`: the sprite's column (`LD HL,nn`)
 *
 * ★ The colours, the mode and the border go through the **firmware**
 * (`SCR SET INK`, `SCR SET MODE`, `SCR SET BORDER`…). The calls are kept in
 * `calls` in their order — `[entry, registers…]` — and their effect in
 * `inks` (colours of the firmware, 0-26), `mode` and `border`.
 * ★ `SCR SET MODE` clears the screen.
 *
 * tools/cpc/matchrooms.mjs, matchsprites.mjs and matchpanel.mjs hold every
 * routine against the original run in a simulator: the whole video memory,
 * the calls of the firmware and every byte the original wrote.
 */
class RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    this.memory = memory;
    // the sixteen pens (colours of the firmware), the border and the mode
    this.inks = new Array(16).fill(0);
    // the second colour of every pen and the two periods of the flashing, frames
    this.inks2 = new Array(16).fill(0);
    this.flashing = [10, 10];
    this.border = 0;
    this.mode = 0;
    // the calls of the firmware since the list was last emptied
    this.calls = [];
  } // constructor

  word(address) {
    return this.memory[address & 0xFFFF] | (this.memory[(address+1) & 0xFFFF] << 8);
  } // word

  setWord(address, value) {
    this.memory[address & 0xFFFF] = value & 0xFF;
    this.memory[(address+1) & 0xFFFF] = (value >> 8) & 0xFF;
  } // setWord

  /**
   * Puts segments of the original's memory in their places. A segment is
   * named by its key; {@link RoomRenderer.MEMORY} knows where it lives.
   * @param {Object[]} segments - `{key, bytes}`, the bytes in base64.
   */
  load(segments) {
    for (var s = 0; s < segments.length; s++) {
      var binary = atob(segments[s].bytes);
      var address = RoomRenderer.address(segments[s].key);
      for (var i = 0; i < binary.length; i++) {
        this.memory[address+i] = binary.charCodeAt(i);
      }
    }
  } // load

  /**
   * Sets single bytes: the state the original keeps in the operands of its
   * instructions, and the state it reads and never writes.
   * @param {Object[]} [values] - `{key, value}`.
   */
  preset(values) {
    for (var v = 0; values && v < values.length; v++) {
      this.memory[RoomRenderer.address(values[v].key)] = values[v].value & 0xFF;
    }
  } // preset

  /**
   * Where a named piece of the original's memory lives.
   * @param {string} key - A key of {@link RoomRenderer.MEMORY}.
   * @returns {number}
   */
  static address(key) {
    var address = RoomRenderer.MEMORY[key];
    if (address === undefined) {
      throw new Error('RoomRenderer: no place in the memory for the key '+key);
    }
    return address;
  } // address

  /**
   * @returns {Uint8Array} The video memory, `$C000`-`$FFFF`. A copy.
   */
  video() {
    return this.memory.slice(0xC000, 0x10000);
  } // video

  // -------------------------------------------------------------- firmware

  /**
   * ★ `SCR SET MODE` (`$BC0E`): the mode, and the screen cleared.
   * @param {number} a - The mode.
   */
  setModeBC0E(a) {
    this.calls.push([0xBC0E, a]);
    this.mode = a & 3;
    this.memory.fill(0, 0xC000, 0x10000);
  } // setModeBC0E

  /**
   * ★ `SCR SET BORDER` (`$BC38`).
   * @param {number} b - The first colour.
   * @param {number} c - The second colour.
   */
  setBorderBC38(b, c) {
    this.calls.push([0xBC38, b, c]);
    this.border = b;
  } // setBorderBC38

  /**
   * ★ `SCR SET FLASHING` (`$BC3E`): the two periods of the flashing, in
   * frames — a pen with two colours shows the first for H frames and the
   * second for L (the invaders' pen 1 and the flame's pen 6 of the game).
   */
  setFlashingBC3E(h, l) {
    this.calls.push([0xBC3E, h, l]);
    this.flashing = [h, l];
  } // setFlashingBC3E

  /**
   * ★ `SCR SET INK` (`$BC32`).
   * @param {number} a - The pen.
   * @param {number} b - The first colour.
   * @param {number} c - The second colour.
   */
  setInkBC32(a, b, c) {
    this.calls.push([0xBC32, a, b, c]);
    this.inks[a & 0x0F] = b;
    this.inks2[a & 0x0F] = c;
  } // setInkBC32

  /**
   * ★ `KM RESET` (`$BB03`): the keyboard manager as after a reset.
   */
  resetBB03() {
    this.calls.push([0xBB03]);
  } // resetBB03

  // ------------------------------------------------------------ characters

  /**
   * One line of a character: eight pixels out of the bits of a byte, in the
   * masks `($5F45)` (left pixel) and `($5F46)` (right pixel) — four bytes
   * written whole at an even x; at an odd x the right pixel of the first
   * byte and the left pixel of the fifth are ORed into what is there.
   * @param {number} at - The address of the first byte.
   * @param {number} bits - The byte of the glyph.
   * @param {boolean} odd - Whether x is odd.
   */
  line(at, bits, odd) {
    var memory = this.memory;
    var left = memory[0x5F45], right = memory[0x5F46];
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
   * ★ `$5E5D`: a character 8 x 8 of the set `($5E79)`.
   * @param {number} a - A: the character.
   * @param {number} c - C: the colour.
   * @param {number} d - D: y.
   * @param {number} e - E: x.
   */
  char5E5D(a, c, d, e) {
    var memory = this.memory;
    memory[0x5F45] = c;
    memory[0x5F46] = c >> 1;
    var glyph = (a*8+this.word(0x5E79)) & 0xFFFF;
    var ix = (2*d+0xA2D5) & 0xFFFF;
    for (var row = 0; row < 8; row++) {
      this.line(this.word(ix)+(e >> 1), memory[(glyph+row) & 0xFFFF], (e & 1) != 0);
      ix = (ix+2) & 0xFFFF;
    }
  } // char5E5D

  /**
   * ★ `$5C68`: a character upside down — on the line `$E0` − y, its glyph
   * from the last byte to the first. A room turned over is drawn with it.
   */
  char5C68(a, c, d, e) {
    var memory = this.memory;
    d = (0xE0-d) & 0xFF;
    memory[0x5F45] = c;
    memory[0x5F46] = c >> 1;
    var glyph = ((((a+1) & 0xFF)*8+this.word(0x5E79))-1) & 0xFFFF;
    var ix = (2*d+0xA2D5) & 0xFFFF;
    for (var row = 0; row < 8; row++) {
      this.line(this.word(ix)+(e >> 1), memory[(glyph-row) & 0xFFFF], (e & 1) != 0);
      ix = (ix+2) & 0xFFFF;
    }
  } // char5C68

  /**
   * The character routine an operand of `$5F55` points to.
   * @param {number} operand - `$5FAE` or `$5F9E`.
   */
  charAt(operand, a, c, d, e) {
    var routine = this.word(operand);
    if (routine == 0x5E5D) {
      this.char5E5D(a, c, d, e);
    } else if (routine == 0x5C68) {
      this.char5C68(a, c, d, e);
    } else {
      throw new Error('RoomRenderer: no character routine at $'+routine.toString(16));
    }
  } // charAt

  // --------------------------------------------------------------- strings

  /**
   * ★ `$5F55`: prints a string. A code under `$80` is a character;
   * `$F9 pen colour` sets a pen, `$FE c` the colour, `$FC dx dy` moves by
   * characters, `$FB lo hi` changes the set, `$FF` ends (and `$44F5` looks
   * at what follows); any other code is `n c`: the character c n times.
   * @param {number} hl - HL: the string.
   * @param {number} c - C: the colour.
   * @param {number} d - D: y.
   * @param {number} e - E: x.
   */
  print5F55(hl, c, d, e) {
    var memory = this.memory;
    for (;;) {
      var code = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (code < 0x80) {
        this.charAt(0x5FAE, code, c, d, e);
        e = (e+8) & 0xFF;
      } else if (code == 0xF9) {
        // `$5F47`
        this.setInkBC32(memory[hl], memory[(hl+1) & 0xFFFF], memory[(hl+1) & 0xFFFF]);
        hl = (hl+2) & 0xFFFF;
      } else if (code == 0xFF) {
        this.tail44F5(hl, c, d, e);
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
        // `$5F99`
        var count = memory[hl] || 0x100;
        var character = memory[(hl+1) & 0xFFFF];
        hl = (hl+2) & 0xFFFF;
        for (; count > 0; count--) {
          this.charAt(0x5F9E, character, c, d, e);
          e = (e+8) & 0xFF;
        }
      }
    }
  } // print5F55

  /**
   * ★ `$44F5`: after the `$FF` of a string — when a `$FA` follows, the
   * string is the name of something that holds something, and `FULL` or
   * `EMPTY` is printed after it by the flag of the object carried: the
   * first one when the colour is `$20`, else the second.
   */
  tail44F5(hl, c, d, e) {
    var memory = this.memory;
    if (memory[hl] != 0xFA) {
      return;
    }
    var object = c == 0x20 ? memory[0x29BA] : memory[0x29BB];
    var flag = object == 0x0D ? 0x51A9 : (object == 0x08 ? 0x51AE : 0x51AA);
    e = (e+1) & 0xFF;
    this.print5F55(memory[flag] ? 0x44EA : 0x44EF, c, d, e);
  } // tail44F5

  // --------------------------------------------------------------- sprites

  /**
   * ★ `$213F`: a sprite 16 lines high, XORed into the screen in the mask
   * `($21E9)` at x `($5C23)`, y `($5C24)`. The shape is two bytes a line at
   * `$737C` + 32·(A − `$4C`), a bit a pixel; `($2186)` bytes of the screen
   * are gone through a line — 6, so twelve pixels, or 8 for the whole
   * sixteen.
   * @param {number} a - A: the shape, from `$4C`.
   */
  sprite213F(a) {
    var memory = this.memory;
    var ix = (((a-0x4C) & 0xFF)*32+0x737C) & 0xFFFF;
    var c = memory[0x21E9];
    var x = memory[0x5C23];
    var odd = (x & 1) != 0;
    // RRA: the carry is clear after `ADD HL,DE`
    memory[0x2177] = x >> 1;
    memory[0x21B7] = x >> 1;
    var table = (this.word(0x5C24)*2+0xA2D5) & 0xFFFF;
    for (var row = 0; row < 16; row++) {
      var hl = (this.word(table)+memory[odd ? 0x21B7 : 0x2177]) & 0xFFFF;
      table = (table+2) & 0xFFFF;
      var bits = (memory[ix] << 8) | memory[(ix+1) & 0xFFFF];
      ix = (ix+2) & 0xFFFF;
      for (var b = memory[odd ? 0x21C6 : 0x2186] || 0x100; b > 0; b--) {
        if (!odd) {
          // `$2187`: the left pixel, the right pixel, the next byte
          if (bits & 0x8000) { memory[hl] ^= c; }
          if (bits & 0x4000) { memory[hl] ^= c >> 1; }
          hl = (hl+1) & 0xFFFF;
        } else {
          // `$21C7`: the right pixel, the next byte, its left pixel
          if (bits & 0x8000) { memory[hl] ^= c >> 1; }
          hl = (hl+1) & 0xFFFF;
          if (bits & 0x4000) { memory[hl] ^= c; }
        }
        bits = (bits << 2) & 0xFFFF;
      }
    }
  } // sprite213F

  /**
   * ★ `$30CC`: one of the lives — Wally's head, the whole sixteen pixels,
   * at x 16·(A − 1) + `$18`, y `$10`.
   * @param {number} a - A: which life, from 1.
   */
  life30CC(a) {
    var memory = this.memory;
    memory[0x5C23] = (((a-1) & 0xFF)*16+0x18) & 0xFF;
    memory[0x5C24] = 0x10;
    memory[0x21E9] = 0x82;
    memory[0x2186] = 8;
    memory[0x21C6] = 8;
    this.sprite213F(0x4C);
    memory[0x2186] = 6;
    memory[0x21C6] = 6;
  } // life30CC

  /**
   * ★ `$30FA`: three lives.
   */
  lives30FA() {
    this.memory[0x30C8] = 3;
    for (var b = 3; b > 0; b--) {
      this.life30CC(b);
    }
  } // lives30FA

  // ----------------------------------------------------------------- glass

  /**
   * One line of the glass: three bytes of the picture, a bit a pixel in
   * pen 4. ★ After the fourth byte of the screen the address does not move
   * on, so the next byte of the picture starts over it: the two low bits
   * of the first and the second byte are never seen.
   * @param {number} hl - The picture's line.
   * @param {number} de - The address in the screen.
   */
  glassLine(hl, de) {
    var memory = this.memory;
    for (var n = 0; n < 3; n++) {
      var b = memory[(hl+n) & 0xFFFF];
      for (var i = 0; i < 4; i++) {
        var value = 0;
        if (b & (0x80 >> (2*i))) { value |= 0x20; }
        if (b & (0x40 >> (2*i))) { value |= 0x10; }
        memory[de] = value;
        if (i < 3) {
          de = (de+1) & 0xFFFF;
        }
      }
    }
  } // glassLine

  /**
   * ★ `$2319`: the glass of milk, empty — 32 lines of the picture `$2259`
   * in the top left corner.
   */
  glass2319() {
    for (var line = 0; line < 0x20; line++) {
      this.glassLine(0x2259+3*line, this.word(0xA2D5+2*line));
    }
  } // glass2319

  // ------------------------------------------------------------------ room

  /**
   * ★ `$3142`: clears the video memory — `LDIR` of `$4001` bytes from
   * `$C000`, so the first two bytes of the memory go with it.
   */
  clear3142() {
    this.memory.fill(0, 0xC000, 0x10000);
    this.memory[0] = 0;
    this.memory[1] = 0;
  } // clear3142

  /**
   * ★ `$41CF`: clears the room — 152 lines from line 40, all 80 bytes.
   */
  clear41CF() {
    var memory = this.memory;
    var ix = 0xA325;
    for (var b = 0x98; b > 0; b--) {
      var hl = this.word(ix);
      ix += 2;
      for (var n = 0x50; n > 0; n--) {
        memory[hl] = 0;
        hl = (hl+1) & 0xFFFF;
      }
    }
  } // clear41CF

  /**
   * ★ `$2C5C`: the frame of a room in the characters `$2C3C` — the top
   * and the bottom twenty characters wide, the sides seventeen high.
   */
  frame2C5C() {
    var b, d, e;
    this.setWord(0x5E79, 0x2C3C);
    for (b = 0x14, e = 0; b > 0; b--) {
      this.char5E5D(0, 0xA8, 0x28, e);
      e = (e+8) & 0xFF;
    }
    for (b = 0x14, e = 0; b > 0; b--) {
      this.char5E5D(1, 0x08, 0xB8, e);
      e = (e+8) & 0xFF;
    }
    for (b = 0x11, d = 0x30; b > 0; b--) {
      this.char5E5D(3, 0x88, d, 0);
      d = (d+8) & 0xFF;
    }
    for (b = 0x11, d = 0x30; b > 0; b--) {
      this.char5E5D(2, 0x88, d, 0x98);
      d = (d+8) & 0xFF;
    }
  } // frame2C5C

  /**
   * ★ `$4457`: builds the room `($4456)` out of its list: `$F5` the frame,
   * `$F4` / `$F3` the room upside down or not, `$DE adr` ends the list
   * when the byte at the address is nought, anything else is `x y element`
   * — the element's string printed there, entered with twice its number as
   * the colour. Then the room's object.
   */
  room4457() {
    var memory = this.memory;
    memory[0x29D7] = 0;
    this.setInkBC32(1, 0x18, 0x18);
    this.setInkBC32(5, 0x12, 0x12);
    var hl = this.word(0x2D4A+((memory[0x4456]*2) & 0xFF));
    if (memory[hl] == 0xF5) {
      this.frame2C5C();
      hl = (hl+1) & 0xFFFF;
    }
    for (;;) {
      var a = memory[hl];
      if (a == 0xFF) {
        break;
      }
      if (a == 0xF4 || a == 0xF3) {
        var routine = a == 0xF4 ? 0x5C68 : 0x5E5D;
        this.setWord(0x5FAE, routine);
        this.setWord(0x5F9E, routine);
        hl = (hl+1) & 0xFFFF;
      } else if (a == 0xDE) {
        var flag = this.word(hl+1);
        hl = (hl+3) & 0xFFFF;
        if (memory[flag] == 0) {
          break;
        }
      } else {
        var d = memory[(hl+1) & 0xFFFF];
        var c = (memory[(hl+2) & 0xFFFF]*2) & 0xFF;
        hl = (hl+3) & 0xFFFF;
        this.print5F55(this.word(0x2CB6+c), c, d, a);
      }
    }
    // `$44CA`: the object of the room
    var at = 0x24FB+((memory[0x4456]*3) & 0xFF);
    memory[0x5C23] = memory[at];
    memory[0x5C24] = (memory[at+1]+0x10) & 0xFF;
    this.sprite213F((memory[at+2]+0x50) & 0xFF);
  } // room4457

  // ----------------------------------------------------------------- panel

  /**
   * ★ `$43C6`: clears the panel's part with the objects carried — 32
   * lines, 42 bytes from byte `$26`.
   */
  clear43C6() {
    var memory = this.memory;
    var ix = 0xA2D5;
    for (var a = 0x20; a > 0; a--) {
      var hl = (this.word(ix)+0x26) & 0xFFFF;
      ix += 2;
      for (var b = 0x2A; b > 0; b--) {
        memory[hl] = 0;
        hl = (hl+1) & 0xFFFF;
      }
    }
  } // clear43C6

  /**
   * ★ `$43EB`: the panel — the names of the two objects carried
   * (`($29BA)`, `($29BB)`) in the set `$83DC`, their pictures and `ENERGY`.
   */
  panel43EB() {
    var memory = this.memory;
    this.clear43C6();
    var first = this.word(0x4386+((memory[0x29BA]*2) & 0xFF));
    var second = this.word(0x4386+((memory[0x29BB]*2) & 0xFF));
    this.setWord(0x5E79, 0x83DC);
    this.print5F55(first, 0x20, 0x00, 0x60);
    this.print5F55(second, 0x08, 0x10, 0x60);
    memory[0x5C23] = 0x4D;
    memory[0x5C24] = 0x00;
    this.sprite213F((memory[0x29BA]+0x50) & 0xFF);
    memory[0x5C23] = 0x4D;
    memory[0x5C24] = 0x10;
    this.sprite213F((memory[0x29BB]+0x50) & 0xFF);
    this.print5F55(0x444F, 0x88, 0x00, 0x1A);
  } // panel43EB

  // ------------------------------------------------------------------ game

  /**
   * ★ `$2000`: the start of the program — the table packed at `$60E3`,
   * two pixels a nibble, unpacked to `$0041` (`$0F60` bytes into twice as
   * many: 1 → `$82`, 2 → `$41`, 3 → `$C3`, anything else → 0), the colours
   * and the keyboard. ? The envelopes of the sound (`$20C7`) come with the
   * sound (CPC-M6).
   */
  init2000() {
    var memory = this.memory;
    var values = [0x00, 0x82, 0x41, 0xC3];
    var hl = 0x0041;
    for (var de = 0x60E3, bc = 0x0F60; bc > 0; bc--, de++) {
      var packed = memory[de];
      memory[hl++] = (packed >> 4) < 4 ? values[packed >> 4] : 0;
      memory[hl++] = (packed & 0x0F) < 4 ? values[packed & 0x0F] : 0;
    }
    this.colors2057();
    this.resetBB03();
  } // init2000

  /**
   * ★ `$2057`: mode 0 (the screen cleared with it), the border black, the
   * sixteen pens out of the table `$2047` and the sprites' mask `$82`.
   */
  colors2057() {
    var memory = this.memory;
    this.setModeBC0E(0);
    this.setBorderBC38(0, 0);
    this.setFlashingBC3E(0x05, 0x03);
    for (var pen = 0; pen < 0x10; pen++) {
      this.setInkBC32(pen, memory[0x2047+pen], memory[0x2047+pen]);
    }
    memory[0x21E9] = 0x82;
  } // colors2057

  /**
   * ★ `$51BD`: the state of a new game — nothing carried but the object 1,
   * the flags cleared, the object n + 2 in the room n, the tables of the
   * rooms' things cleared.
   */
  newGame51BD() {
    var memory = this.memory;
    var b, hl;
    memory[0x29BA] = 0;
    memory.fill(0, 0x51A7, 0x51A7+0x16);
    for (b = 0, hl = 0x24FD; b < 0x1E; b++, hl += 3) {
      memory[hl] = b+2;
    }
    memory[0x29BB] = 1;
    this.setWord(0x4E3C, 0x4E11);
    for (b = 0x20, hl = 0x2457; b > 0; b--, hl += 2) {
      memory[hl] = 0;
    }
    memory.fill(0, hl, hl+0x23);
  } // newGame51BD

  /**
   * ★ `$5815`: Wally drawn at `($5873)`. ? Comes with the movement
   * (CPC-M3); until then the room is without him.
   */
  wally5815() {
  } // wally5815

  /**
   * ★ `$33D0`-`$3422`: the start of a game — the variables, the colours,
   * the cleared screen, the state of a new game, room 1, the panel, the
   * lives, the glass and Wally at (`$22`, `$98`).
   * @param {number} [room] - ? Another room to start in (the tools and
   *        `?devRoom=`).
   */
  start33D0(room) {
    var memory = this.memory;
    memory[0x34DA] = 0;
    memory[0x34DB] = 0;
    memory[0x34DC] = 0;
    memory[0x4456] = 1;
    this.setWord(0x5564, 0x554F);
    this.setWord(0x546F, 0x7A75);
    this.setWord(0x546D, 0x7675);
    this.setWord(0x53DA, 0x555C);
    this.colors2057();
    memory[0x5473] = 0;
    this.clear3142();
    this.newGame51BD();
    this.colors2057();
    if (room !== undefined) {
      memory[0x4456] = room;
    }
    this.room4457();
    this.panel43EB();
    this.lives30FA();
    this.glass2319();
    this.setWord(0x5873, 0x9822);
    this.wally5815();
    this.resetBB03();
  } // start33D0

  /**
   * ★ `$4978`: into another room `($4456)` — the room's variables, the
   * room cleared and built, Wally, the panel. The original does not wipe.
   */
  change4978() {
    var memory = this.memory;
    memory[0x30C7] = 0;
    memory[0x51BA] = 0;
    memory[0x51AC] = 0;
    memory[0x51BC] = 0;
    memory[0x51BB] = 0;
    memory[0x51B3] = 0;
    memory[0x4669] = 1;
    memory[0x5291] = 0x30;
    memory[0x51AB] = 0x31;
    memory[0x4821] = 0x78;
    this.clear41CF();
    this.room4457();
    this.wally5815();
    this.panel43EB();
  } // change4978

} // RoomRenderer

/**
 * Where the named pieces of the data files live in the original's memory:
 * the key of a segment (data/cpc/*.json) and its address. The data carry
 * the keys only; the tools that write them (tools/cpc/dump*.py) hold every
 * key against this table.
 */
RoomRenderer.MEMORY = {
  // data/cpc/rooms.json, sprites.json, panel.json (tools/cpc/dumprooms.py)
  inks: 0x2047,
  spriteColumn1: 0x2177,
  spriteLineBytes1: 0x2186,
  spriteColumn2: 0x21B7,
  spriteLineBytes2: 0x21C6,
  tapeVariable1: 0x21E9,
  glassOfMilk: 0x2259,
  roomObjects: 0x24FB,
  tapeVariable2: 0x29BA,
  roomFrameChars: 0x2C3C,
  elementAndListPointers: 0x2CB6,
  roomLists: 0x2D86,
  tapeVariable3: 0x30C8,
  objectNames: 0x41EF,
  objectNamePointers: 0x4386,
  energyWord: 0x444F,
  fullAndEmptyWords: 0x44EA,
  tapeVariable4: 0x5C25,
  charsetLow: 0x5E79,
  charsetHigh: 0x5E7A,
  repeatedCharRoutineLow: 0x5F9E,
  repeatedCharRoutineHigh: 0x5F9F,
  charRoutineLow: 0x5FAE,
  charRoutineHigh: 0x5FAF,
  packedTable: 0x60E3,
  spriteShapes: 0x737C,
  panelFont1: 0x8424,
  panelFont2: 0x84DC,
  panelFont3: 0x84EC,
  panelFont4: 0x851C,
  panelFont5: 0x8564,
  panelFont6: 0x85AC,
  elementStrings1: 0x87DC,
  elementStrings2: 0x8BC4,
  elementStrings3: 0x8CA4,
  elementStrings4: 0x8E9C,
  elementStrings5: 0x8EBC,
  elementStrings6: 0x9658,
  screenLineTable: 0xA2D5,
  // data/cpc/game.json (tools/cpc/dumpgame.py)
  glassData1: 0x2101,
  glassData2: 0x221D,
  glassData3: 0x22B9,
  scriptData1: 0x2458,
  scriptData2: 0x245A,
  scriptData3: 0x245C,
  scriptData4: 0x245E,
  scriptData5: 0x2460,
  scriptData6: 0x2462,
  scriptData7: 0x2464,
  scriptData8: 0x2466,
  scriptData9: 0x2468,
  scriptData10: 0x246A,
  scriptData11: 0x246C,
  scriptData12: 0x246E,
  scriptData13: 0x2470,
  scriptData14: 0x2472,
  scriptData15: 0x2474,
  scriptData16: 0x2476,
  scriptData17: 0x2478,
  scriptData18: 0x247A,
  scriptData19: 0x247C,
  scriptData20: 0x247E,
  scriptData21: 0x2480,
  scriptData22: 0x2482,
  scriptData23: 0x2484,
  scriptData24: 0x2486,
  scriptData25: 0x2488,
  scriptData26: 0x248A,
  scriptData27: 0x248C,
  scriptData28: 0x248E,
  scriptData29: 0x2490,
  scriptData30: 0x2492,
  scriptData31: 0x2494,
  scriptData32: 0x2496,
  scriptData33: 0x2555,
  scriptData34: 0x2948,
  scriptData35: 0x2951,
  scriptData36: 0x30C7,
  endTexts1: 0x3156,
  endTexts2: 0x3296,
  endTexts3: 0x34DD,
  endTexts4: 0x34E1,
  demoScript: 0x3609,
  roomData1: 0x3DEA,
  roomData2: 0x4018,
  roomData3: 0x4146,
  roomData4: 0x416C,
  roomData5: 0x452C,
  roomData6: 0x4669,
  roomData7: 0x472E,
  roomData8: 0x47D3,
  roomData9: 0x4821,
  roomData10: 0x48BB,
  roomData11: 0x4AB7,
  roomData12: 0x4B4C,
  roomData13: 0x4C76,
  roomData14: 0x4C79,
  enemyData1: 0x4E11,
  enemyData2: 0x4EB4,
  enemyData3: 0x4F4C,
  enemyData4: 0x4FE9,
  enemyData5: 0x4FED,
  enemyData6: 0x4FF1,
  enemyData7: 0x50C4,
  enemyData8: 0x5202,
  enemyData9: 0x5291,
  enemyData10: 0x52A9,
  arcadeData1: 0x5399,
  arcadeData2: 0x5471,
  arcadeData3: 0x554C,
  arcadeData4: 0x5639,
  arcadeData5: 0x56FE,
  arcadeData6: 0x5701,
  arcadeData7: 0x5704,
  arcadeData8: 0x5707,
  arcadeData9: 0x570A,
  arcadeData10: 0x570D,
  arcadeData11: 0x5710,
  arcadeData12: 0x57F0,
  wallyData1: 0x584C,
  wallyData2: 0x599C,
  wallyData3: 0x5B0C,
  finaleData1: 0x609F,
  finaleData2: 0x60B2,
  shapeData1: 0x7043,
  shapeData2: 0x709E,
  shapeData3: 0x70F9,
  shapeData4: 0x7154,
  shapeData5: 0x7222,
  shapeData6: 0x72FC,
  shapeData7: 0x84E4,
  shapeData8: 0x8514,
  shapeData9: 0x854C,
  shapeData10: 0x8584,
  shapeData11: 0x961D,
  shapeData12: 0xA7F5,
  shapeData13: 0xA810,
  shapeData14: 0xA85D,
};

if (typeof self !== 'undefined') { self.RoomRenderer = RoomRenderer; }
if (typeof module !== 'undefined' && module.exports) { module.exports = RoomRenderer; }
