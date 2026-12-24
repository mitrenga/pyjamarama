// classic script (importScripts): no import, no export — R-001
// begin code

/**
 * The screen routines of the Commodore 64 original over the original's
 * memory: characters, strings, sprites, the building of a room, the panel.
 *
 * **The style is the original's code over its memory, the screen included**
 * (the operator, 2026-12-13; ZADANI chap. 10/2). Every method is one routine
 * of the original, named by its address, and reads and writes the 64 KB at
 * the original's addresses — the tables and the strings (put there out of
 * data/c64/*.json), the hires bitmap at `$E000`, its colours at `$CC00`, the
 * blocks of the sprites at `$C000` and the original's own variables, the
 * zero page with them. ★ The routines keep their registers in the zero page
 * (`$0A`, `$0D`, `$0E`, `$08`, `$09`…), and so do the methods here: what a
 * routine leaves there, another one may read.
 *
 * ★ The original keeps some of its state **in the operands of its
 * instructions**; the routines here read and write those bytes at the same
 * addresses:
 *
 * - `$584F`, `$5856`: the character set of `$5834` (`LDA #lo`, `LDA #hi`),
 *   set by the code `$FB` of a string and by the frame `$5938`
 * - `$3D8F`-`$3D90`, `$3DA3`-`$3DA4`: which character routine `$3D37` calls
 *   (`JSR nn`) — `$5834`, or `$5742` that draws a room upside down; set by
 *   the codes `$F3` / `$F4` of a room's list
 * - `$1F77`-`$1F78`: the address of the flag a room's list asks about
 * - `$57A7`-`$57A8`: the character `$5742` copies
 * - `$7E75`-`$7E76`: the address of the flag FULL / EMPTY of an object
 *
 * ★ Wally, the object of a room and the enemies are **hardware sprites**:
 * the routines write the registers of the VIC-II (`vic`, `$D000`-`$D02E`)
 * and read two of them back (`$D010`, `$D015`). The glass of milk makes a
 * sound when it fills; the writes to the SID go to `sid` in their order,
 * `[register, byte, cycles since the write before in the same effect]`.
 *
 * tools/c64/matchrooms.mjs, matchsprites.mjs and matchpanel.mjs hold every
 * routine against the original run in a simulator: the whole bitmap and its
 * colours, the registers of the VIC-II and every byte the original wrote.
 */
class RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    this.memory = memory;
    // ★ the registers of the VIC-II, `$D000`-`$D02E`; the tape loader hands
    // the machine over with the screen blanked (`$D011` = `$0B`) and
    // `$D016` as the KERNAL set it
    this.vic = new Uint8Array(0x2F);
    this.vic[0x11] = 0x0B;
    this.vic[0x16] = 0xC8;
    // the writes to the SID since it was last emptied: [register, value]
    this.sid = [];
  } // constructor

  word(address) {
    return this.memory[address & 0xFFFF] | (this.memory[(address+1) & 0xFFFF] << 8);
  } // word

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
   * @returns {Uint8Array} The bank of the VIC-II, `$C000`-`$FFFF`: the
   *          blocks of the sprites, the colours, the pointers of the sprites
   *          and the bitmap. A copy.
   */
  bank() {
    return this.memory.slice(0xC000, 0x10000);
  } // bank

  // ------------------------------------------------------------ characters

  /**
   * ★ `$5834`: a character 8 x 8 of the set `($584F, $5856)` and its
   * colours `($0F)`.
   * @param {number} a - A: the character.
   * @param {number} x - X: the column.
   * @param {number} y - Y: the row.
   */
  char5834(a, x, y) {
    var memory = this.memory;
    memory[0x0A] = a;
    memory[0x09] = y;
    memory[0x08] = x;
    var source = ((memory[0x584F] | (memory[0x5856] << 8))+a*8) & 0xFFFF;
    memory[0x02] = source & 0xFF;
    memory[0x03] = source >> 8;
    memory[((memory[0x5710+y] | (memory[0x5729+y] << 8))+x) & 0xFFFF] = memory[0x0F];
    memory[0x07] = y;
    memory[0x06] = x;
    var target = ((memory[0x5677+y] | (memory[0x56A7+y] << 8))
                  +(memory[0x56C0+x] | (memory[0x56E8+x] << 8))) & 0xFFFF;
    memory[0x04] = target & 0xFF;
    memory[0x05] = target >> 8;
    for (var line = 0; line < 8; line++) {
      memory[(target+line) & 0xFFFF] = memory[(source+line) & 0xFFFF];
    }
  } // char5834

  /**
   * ★ `$5742`: the same character upside down — the row is 28 − Y and the
   * lines go from the last one (room 21).
   * @param {number} a - A: the character.
   * @param {number} x - X: the column.
   * @param {number} y - Y: the row.
   */
  char5742(a, x, y) {
    var memory = this.memory;
    memory[0x0A] = a;
    memory[0x09] = y;
    memory[0x08] = x;
    var row = (0x1C-y) & 0xFF;
    memory[0x02] = (a*8) & 0xFF;
    memory[0x03] = (a*8) >> 8;
    var source = ((memory[0x584F] | (memory[0x5856] << 8))+a*8) & 0xFFFF;
    memory[0x57A7] = source & 0xFF;
    memory[0x57A8] = source >> 8;
    memory[((memory[0x5710+row] | (memory[0x5729+row] << 8))+x) & 0xFFFF] = memory[0x0F];
    memory[0x07] = row;
    memory[0x06] = x;
    var target = ((memory[0x5677+row] | (memory[0x56A7+row] << 8))
                  +(memory[0x56C0+x] | (memory[0x56E8+x] << 8))) & 0xFFFF;
    memory[0x04] = target & 0xFF;
    memory[0x05] = target >> 8;
    for (var line = 0; line < 8; line++) {
      memory[(target+line) & 0xFFFF] = memory[(source+7-line) & 0xFFFF];
    }
  } // char5742

  /**
   * The character routine an operand of `$3D37` points to.
   * @param {number} operand - `$3D8F` or `$3DA3`.
   */
  charAt(operand, a, x, y) {
    var routine = this.word(operand);
    if (routine === 0x5834) {
      this.char5834(a, x, y);
    } else if (routine === 0x5742) {
      this.char5742(a, x, y);
    } else {
      throw new Error('no character routine at $'+routine.toString(16));
    }
  } // charAt

  /**
   * ★ `$3DAA`: the next byte of the string `($0B)`.
   * @returns {number} A.
   */
  next3DAA() {
    var memory = this.memory;
    var a = memory[memory[0x0B] | (memory[0x0C] << 8)];
    memory[0x0B] = (memory[0x0B]+1) & 0xFF;
    if (memory[0x0B] === 0) {
      memory[0x0C] = (memory[0x0C]+1) & 0xFF;
    }
    return a;
  } // next3DAA

  /**
   * ★ `$3D37`: prints the string `($0B)`. Codes: `$FF` the end, `$FE c` the
   * colours, `$FC dx dy` a move, `$FB lo hi` the character set, any other
   * code from `$80` up is followed by a count and a character to repeat.
   * @param {number} x - X: the column.
   * @param {number} y - Y: the row.
   */
  print3D37(x, y) {
    var memory = this.memory;
    memory[0x08] = x;
    memory[0x09] = y;
    for (;;) {
      var a = this.next3DAA();
      if ((a & 0x80) === 0) {
        this.charAt(0x3DA3, a, memory[0x08], memory[0x09]);
        memory[0x08] = (memory[0x08]+1) & 0xFF;
      } else if (a === 0xFF) {
        return;
      } else if (a === 0xFE) {
        memory[0x0F] = this.next3DAA();
      } else if (a === 0xFC) {
        memory[0x08] = (this.next3DAA()+memory[0x08]) & 0xFF;
        memory[0x09] = (this.next3DAA()+memory[0x09]) & 0xFF;
      } else if (a === 0xFB) {
        memory[0x584F] = this.next3DAA();
        memory[0x5856] = this.next3DAA();
      } else {
        memory[0x10] = this.next3DAA();
        a = this.next3DAA();
        x = memory[0x08];
        y = memory[0x09];
        do {
          this.charAt(0x3D8F, a, x, y);
          x = (x+1) & 0xFF;
          memory[0x10] = (memory[0x10]-1) & 0xFF;
        } while (memory[0x10] !== 0);
        memory[0x08] = x;
        memory[0x09] = y;
      }
    }
  } // print3D37

  /**
   * ★ `$5938`: the frame of a room — the top and the bottom line and the
   * two sides, in the characters of the set `$667E`.
   */
  frame5938() {
    var memory = this.memory;
    var x, y;
    memory[0x584F] = 0x7E;
    memory[0x5856] = 0x66;
    memory[0x0F] = 0x40;
    for (x = 0; x < 0x28; x++) {
      this.char5834(0, x, 5);
    }
    memory[0x0F] = 0x30;
    for (x = 0; x < 0x28; x++) {
      this.char5834(1, x, 0x17);
    }
    memory[0x0F] = 0x20;
    for (y = 6; y < 6+0x11; y++) {
      this.char5834(2, 0, y);
    }
    for (y = 6; y < 6+0x11; y++) {
      this.char5834(2, 0x27, y);
    }
    memory[0x22] = 0;
  } // frame5938

  // --------------------------------------------------------------- sprites

  /**
   * ★ `$542D`: copies the shape 16 x 16 (`$2397` + 32 · A) into the block
   * X of a sprite — two bytes of each of the 16 lines of three.
   * @param {number} a - A: the shape.
   * @param {number} x - X: the block.
   * @param {number} y - Y: kept in `$0E`.
   */
  copy542D(a, x, y) {
    var memory = this.memory;
    memory[0x0A] = a;
    memory[0x0D] = x;
    memory[0x0E] = y;
    var source = (0x2397+a*32) & 0xFFFF;
    memory[0x02] = source & 0xFF;
    memory[0x03] = source >> 8;
    var target = memory[0x5677+x] | (memory[0x5647+x] << 8);
    for (var line = 0; line < 16; line++) {
      memory[(target+3*line) & 0xFFFF] = memory[(source+2*line) & 0xFFFF];
      memory[(target+3*line+1) & 0xFFFF] = memory[(source+2*line+1) & 0xFFFF];
    }
    target = (target+16) & 0xFFFF;
    memory[0x06] = target & 0xFF;
    memory[0x07] = target >> 8;
  } // copy542D

  /**
   * ★ `$57B8`: draws the shape 16 x 16 straight into the bitmap (the
   * panel).
   * @param {number} a - A: the shape.
   * @param {number} x - X: the column.
   * @param {number} y - Y: the row.
   */
  draw57B8(a, x, y) {
    var memory = this.memory;
    memory[0x28] = a;
    memory[0x29] = x;
    memory[0x2A] = y;
    var source = (0x2397+a*32) & 0xFFFF;
    memory[0x2C] = memory[0x56C0+x];
    memory[0x2D] = memory[0x56E8+x];
    memory[0x2B] = (y << 3) & 0xFF;
    for (var line = 0; line < 16; line++) {
      var index = memory[0x2B];
      var target = ((memory[0x548D+index] | (memory[0x556D+index] << 8))
                    +(memory[0x2C] | (memory[0x2D] << 8))) & 0xFFFF;
      memory[0x02] = target & 0xFF;
      memory[0x03] = target >> 8;
      memory[target] = memory[source];
      memory[(target+8) & 0xFFFF] = memory[(source+1) & 0xFFFF];
      source = (source+2) & 0xFFFF;
      memory[0x2B] = (memory[0x2B]+1) & 0xFF;
    }
    memory[0x0B] = source & 0xFF;
    memory[0x0C] = source >> 8;
    memory[0x11] = 0;
  } // draw57B8

  /**
   * ★ `$3DF6`: the position of a sprite — the column out of the tables
   * `$3E80` (the low eight bits) and `$3F83` (the ninth one, `$D010`).
   * @param {number} a - A: the sprite.
   * @param {number} x - X: the game's column.
   * @param {number} y - Y: the game's line.
   */
  position3DF6(a, x, y) {
    var memory = this.memory, vic = this.vic;
    memory[0x0A] = a;
    memory[0x0E] = y;
    memory[0x0D] = x;
    memory[0x06] = memory[0x3E80+x];
    if (memory[0x3F83+x] === 0) {
      vic[0x10] &= memory[0x3E78+a];
    } else {
      vic[0x10] |= memory[0x3E70+a];
    }
    vic[2*a] = memory[0x06];
    vic[2*a+1] = (y+0x32) & 0xFF;
  } // position3DF6

  /**
   * ★ `$3E46`: the position of a sprite pixel by pixel, in the left 231
   * pixels (the ninth bit is cleared).
   */
  position3E46(a, x, y) {
    var memory = this.memory, vic = this.vic;
    memory[0x0A] = a;
    memory[0x0E] = y;
    memory[0x0D] = x;
    vic[2*a] = (x+0x19) & 0xFF;
    vic[0x10] &= memory[0x3E78+a];
    vic[2*a+1] = (y+0x32) & 0xFF;
  } // position3E46

  /**
   * ★ `$42E4`: Wally — sprites 5 and 6, one above the other. The two
   * shapes go into the pair of blocks `($4349)` the VIC-II is not showing
   * and the pointers are switched to it.
   * @param {number} x - X: kept in `$27`.
   */
  wally42E4(x) {
    var memory = this.memory;
    memory[0x27] = x;
    memory[0x8A80] = memory[0x8A81];
    var phase = memory[0x12];
    var shape = phase;
    if (memory[0x8A81] !== 0) {
      shape = (phase+(phase < 0x10 ? 0x3E : 0x2F)) & 0xFF;
    }
    var block = memory[0x4349];
    this.copy542D(shape, block, phase);
    this.copy542D((phase+1) & 0xFF, (block+1) & 0xFF, (phase+1) & 0xFF);
    this.position3DF6(5, memory[0x13], memory[0x14]);
    this.position3DF6(6, memory[0x13], (memory[0x14]+0x10) & 0xFF);
    memory[0xCFFD] = memory[0x4349];
    memory[0xCFFE] = (memory[0x4349]+1) & 0xFF;
    memory[0x4349] = memory[0x4349] === 0x13 ? 0x15 : 0x13;
    this.vic[0x15] |= 0x60;
  } // wally42E4

  // ----------------------------------------------------------------- rooms

  /**
   * ★ `$4168`: clears the colours `$CC00`-`$CFE7` and the bitmap
   * `$E000`-`$FDFF` (the last row of the bitmap stays) and turns the
   * sprites off.
   */
  clear4168(a, x, y) {
    var memory = this.memory;
    memory[0x0A] = a || 0;
    memory[0x0E] = y || 0;
    memory[0x0D] = x || 0;
    this.vic[0x15] = 0;
    memory.fill(0, 0xCC00, 0xCFE8);
    memory.fill(0, 0xE000, 0xFE00);
    memory[0x25] = 0x00;
    memory[0x26] = 0xFE;
    memory[0x10] = 0xFE;
  } // clear4168

  /**
   * ★ `$4108`: clears the room — the bitmap from row 5 and the colours of
   * rows 5 to 23 to the colour of the room `$7B2F` — and turns the sprites
   * off.
   */
  clear4108(a, x, y) {
    var memory = this.memory;
    memory[0x0A] = a || 0;
    memory[0x0E] = y || 0;
    memory[0x0D] = x || 0;
    this.vic[0x15] = 0;
    memory.fill(0, 0xE640, 0xFE00);
    memory[0x0F] = memory[0x7B2F+memory[0x1C]];
    memory.fill(memory[0x0F], 0xCCC8, 0xCFC0);
    memory[0x25] = 0xC0;
    memory[0x26] = 0xCF;
    memory[0x10] = 0xCF;
  } // clear4108

  /**
   * ★ `$1F18`: builds the room `($1C)` out of its list — triples (column,
   * row, element) and the codes `$F5` the frame (the first byte only),
   * `$F4` / `$F3` upside down and back, `$DE adr` the end when the byte at
   * the address is nought, `$FF` the end. Then the object of the room: its
   * shape into block 9, sprite 7 at its place, and the colour of the
   * enemies' sprites.
   */
  room1F18() {
    var memory = this.memory, vic = this.vic;
    var room = memory[0x1C];
    memory[0x20] = memory[0x1EBE+room];
    memory[0x21] = memory[0x1EDC+room];
    var list = memory[0x20] | (memory[0x21] << 8);
    var y = 0;
    if (memory[list] === 0xF5) {
      this.frame5938();
      y = 1;
    }
    for (;;) {
      var a = memory[(list+y) & 0xFFFF];
      if (a === 0xFF) {
        break;
      }
      if (a === 0xF4 || a === 0xF3) {
        memory[0x3D8F] = memory[0x3DA3] = (a === 0xF4 ? 0x42 : 0x34);
        memory[0x3D90] = memory[0x3DA4] = (a === 0xF4 ? 0x57 : 0x58);
        y = (y+1) & 0xFF;
      } else if (a === 0xDE) {
        memory[0x1F77] = memory[(list+y+1) & 0xFFFF];
        memory[0x1F78] = memory[(list+y+2) & 0xFFFF];
        y = (y+3) & 0xFF;
        if (memory[this.word(0x1F77)] === 0) {
          break;
        }
      } else {
        memory[0x08] = a;
        memory[0x09] = memory[(list+y+1) & 0xFFFF];
        var element = memory[(list+y+2) & 0xFFFF];
        y = (y+3) & 0xFF;
        memory[0x22] = y;
        memory[0x0B] = memory[0x1E3A+element];
        memory[0x0C] = memory[0x1E7C+element];
        this.print3D37(memory[0x08], memory[0x09]);
        y = memory[0x22];
      }
    }
    this.copy542D((memory[0x1A1C+room]+0x50) & 0xFF, 9, y);
    this.position3DF6(7, memory[0x19E0+room], (memory[0x19FE+room]+0x10) & 0xFF);
    vic[0x15] |= 0x80;
    vic[0x27] = vic[0x28] = vic[0x29] = vic[0x2A] = memory[0x1EFA+room];
  } // room1F18

  /**
   * ★ `$458D`: Wally comes into a room — he faces right from the left
   * half (`$13` < `$78`), left from the right one.
   */
  enter458D() {
    var memory = this.memory;
    memory[0x12] = 0;
    memory[0x8A80] = memory[0x8A81] = memory[0x8A7D] = memory[0x8A7B] = memory[0x8A7C] = 0;
    memory[0x45B5] = 0xFF;
    if (memory[0x13] < 0x78) {
      memory[0x12] = 0x10;
      memory[0x45B5] = 0x01;
    }
  } // enter458D

  /**
   * ★ `$4558`: a new room on the screen — the state of the room, the room
   * `$1F18`, Wally `$42E4` and the two objects carried `$7DF8`. ★ The
   * original changes a room at once: there is no wipe.
   */
  entry4558() {
    var memory = this.memory;
    memory[0x8A88] = memory[0x8A82] = memory[0x8A75] = memory[0x8A84] = memory[0x8A83] = 0;
    memory[0x8A86] = 0x01;
    memory[0x8A87] = 0x30;
    memory[0x8A74] = 0x30;
    memory[0x8A85] = 0xC8;
    memory[0x886C] = 0x64;
    this.clear4108(0x64, 0, 0);
    this.room1F18();
    this.wally42E4(memory[0x1C]);
    this.objects7DF8();
  } // entry4558

  // ----------------------------------------------------------------- panel

  /**
   * ★ `$7DF8`: the two objects carried (`$23`, `$24`) — the strip of the
   * panel, their shapes and their names.
   */
  objects7DF8() {
    var memory = this.memory;
    memory[0x0B] = 0xAB;
    memory[0x0C] = 0x7D;
    this.print3D37(0x19, 0);
    this.draw57B8((memory[0x23]+0x50) & 0xFF, 0x19, 0);
    this.draw57B8((memory[0x24]+0x50) & 0xFF, 0x19, 2);
    memory[0x0B] = memory[0x7D6B+memory[0x23]];
    memory[0x0C] = memory[0x7D8B+memory[0x23]];
    memory[0x0F] = 0x50;
    this.name7E5D(0x1C, 0);
    memory[0x0B] = memory[0x7D6B+memory[0x24]];
    memory[0x0C] = memory[0x7D8B+memory[0x24]];
    memory[0x0F] = 0x30;
    this.name7E5D(0x1C, 2);
  } // objects7DF8

  /**
   * ★ `$7E5D`: the name of an object; the code `$FA adr` after it adds
   * FULL or EMPTY by the byte at the address.
   */
  name7E5D(x, y) {
    var memory = this.memory;
    this.print3D37(x, y);
    if (this.next3DAA() !== 0xFA) {
      return;
    }
    memory[0x7E75] = this.next3DAA();
    memory[0x7E76] = this.next3DAA();
    memory[0x0B] = memory[this.word(0x7E75)] !== 0 ? 0x4E : 0x55;
    memory[0x0C] = 0x7E;
    this.print3D37((memory[0x08]+1) & 0xFF, memory[0x09]);
  } // name7E5D

  /** ★ `$8ABB`: three lives (`$34`) and their three pictures. */
  lives8ABB() {
    this.memory[0x34] = 3;
    this.draw57B8(0x4C, 0, 2);
    this.draw57B8(0x4C, 2, 2);
    this.draw57B8(0x4C, 4, 2);
  } // lives8ABB

  /**
   * ★ `$19B5`: a line of the empty glass of milk — three bytes at the
   * line X of the bitmap, from column 14.
   */
  glassLine19B5(x) {
    var memory = this.memory;
    var target = ((memory[0x548D+x] | (memory[0x556D+x] << 8))+0x70) & 0xFFFF;
    memory[0x0B] = target & 0xFF;
    memory[0x0C] = target >> 8;
    memory[target] = memory[0x186C+x];
    memory[(target+8) & 0xFFFF] = memory[0x188C+x];
    memory[(target+16) & 0xFFFF] = memory[0x18AC+x];
  } // glassLine19B5

  /** ★ `$192C`: the empty glass, 32 lines. */
  glassEmpty192C() {
    for (var x = 0; x < 0x20; x++) {
      this.glassLine19B5(x);
    }
  } // glassEmpty192C

  /**
   * ★ `$1937`: fills the glass by A lines (`$8A78` is the level, `$8A79`
   * says it is full) with a sound of voice 2.
   * @param {number} a - A: the lines.
   */
  glassFill1937(a) {
    var memory = this.memory;
    memory[0x10] = a;
    this.sid.push([0x0B, 0x00, 0], [0x0D, 0x00, 4], [0x0C, 0x08, 6], [0x07, 0x20, 6], [0x08, 0x03, 6], [0x0B, 0x21, 6]);
    do {
      var x = memory[0x8A78];
      var target = ((memory[0x548D+x] | (memory[0x556D+x] << 8))+0x70) & 0xFFFF;
      memory[0x0B] = target & 0xFF;
      memory[0x0C] = target >> 8;
      memory[target] = memory[0x18CC+x];
      memory[(target+8) & 0xFFFF] = memory[0x18EC+x];
      memory[(target+16) & 0xFFFF] = memory[0x190C+x];
      memory[0x8A78] = (memory[0x8A78]+1) & 0xFF;
      if (memory[0x8A78] === 0x20) {
        memory[0x8A79] = 0x01;
        return;
      }
      memory[0x10] = (memory[0x10]-1) & 0xFF;
    } while (memory[0x10] !== 0);
  } // glassFill1937

  /**
   * ★ `$1997`: empties the glass by A lines, not below nought.
   * @param {number} a - A: the lines.
   */
  glassDrink1997(a) {
    var memory = this.memory;
    memory[0x10] = a;
    var level = memory[0x8A78]-a;
    memory[0x8A78] = level < 0 ? 0 : level;
    var x = memory[0x8A78];
    do {
      this.glassLine19B5(x);
      x = (x+1) & 0xFF;
    } while (x !== 0x20);
  } // glassDrink1997

  // ------------------------------------------------------------------ game

  /**
   * ★ `$8A89`: the state of a new game — the objects carried, room 1, the
   * flags `$8A70`-`$8A88`, an object in every room (`$1A1C`: room n holds
   * object n + 2) and the 67 bytes at `$4C0A`.
   */
  newGame8A89() {
    var memory = this.memory;
    memory[0x23] = 0;
    memory[0x24] = 1;
    memory[0x1C] = 1;
    memory.fill(0, 0x8A70, 0x8A70+0x19);
    for (var x = 0; x < 0x1E; x++) {
      memory[0x1A1C+x] = x+2;
    }
    memory.fill(0, 0x4C0A, 0x4C0A+0x43);
  } // newGame8A89

  /**
   * ★ `$5482`: Y shapes from A on into the blocks from X on.
   */
  copies5482(a, x, y) {
    do {
      this.copy542D(a, x, y);
      x = (x+1) & 0xFF;
      a = (a+1) & 0xFF;
      y = (y-1) & 0xFF;
    } while (y !== 0);
  } // copies5482

  /**
   * ★ `$423C`: the sprites off, not expanded, hires, in front of the
   * bitmap; Wally's two yellow, the object's light blue and its block 9.
   */
  sprites423C() {
    var vic = this.vic;
    vic[0x15] = vic[0x17] = vic[0x1C] = vic[0x1D] = vic[0x1B] = 0;
    vic[0x2C] = vic[0x2D] = 0x07;
    vic[0x2E] = 0x0E;
    this.memory[0xCFFF] = 0x09;
  } // sprites423C

  /**
   * ★ `$41E8`: clears 4 074 bytes from `$C000` (the blocks of the sprites
   * and the colours) and the 8 000 bytes of the bitmap and turns the
   * display on.
   */
  init41E8() {
    var memory = this.memory;
    memory.fill(0, 0xC000, 0xC000+0x2A*0x61);
    memory.fill(0, 0xE000, 0xE000+0xC8*0x28);
    memory[0x06] = 0x40;
    memory[0x07] = 0xFF;
    memory[0x10] = 0;
    this.vic[0x11] |= 0x10;
  } // init41E8

  /**
   * ★ `$0A02`-`$0A6A`: what the program does once after it is loaded —
   * the white border, the bitmap mode in bank 3 (bitmap `$E000`, colours
   * `$CC00`), the sprites `$423C`, the cleared screen `$41E8` and the
   * shapes that stay in their blocks all the game: 10 into the blocks from
   * 27, 2 from 25, 8 from 10 and 6 from 37. ? The interrupt vectors and
   * the CIAs are left out: the worker has no processor.
   */
  init0A02() {
    var vic = this.vic;
    vic[0x20] = 0x01;
    vic[0x11] |= 0x20;
    vic[0x18] = 0x38;
    this.sprites423C();
    this.init41E8();
    this.copies5482(0x9B, 0x1B, 0x0A);
    this.copies5482(0x4D, 0x19, 0x02);
    this.copies5482(0xA5, 0x0A, 0x08);
    this.copies5482(0xAD, 0x25, 0x06);
  } // init0A02

  /**
   * ★ `$4AD8`-`$4B03`: before the menu of a game — the black border, the
   * three voices silent and the bytes `$8B45`-`$8B48`.
   */
  game4AD8() {
    var memory = this.memory;
    this.vic[0x20] = 0x00;
    memory[0x51] = 0;
    memory[0x56] = 0;
    this.sid.push([0x04, 0x00, 0], [0x0B, 0x00, 4], [0x12, 0x00, 4]);
    memory[0x8B45] = 0x75;
    memory[0x8B47] = 0x75;
    memory[0x8B46] = 0x76;
    memory[0x8B48] = 0x7A;
  } // game4AD8

  /**
   * ★ `$4B09`-`$4B3B`: the start of a game after the menu — the cleared
   * screen, the state, the strip `$4829`, the lives, the glass, Wally at
   * (`$62`, `$98`) and room 1.
   * @param {number} [room] - ? Another room to start in (the tools and
   *        `?devRoom=`).
   * @param {number} [x] - ? Another place of Wally (the tools).
   * @param {number} [y]
   * @param {Function} [prepare] - ? Called before Wally comes into the room,
   *        as the tools write to the original's data at `$4B33`.
   */
  start4B09(room, x, y, prepare) {
    var memory = this.memory;
    memory[0x1C] = 1;
    this.clear4168(1, 0x80, 0);
    this.newGame8A89();
    memory[0x0B] = 0x29;
    memory[0x0C] = 0x48;
    memory[0x8C84] = 1;
    this.print3D37(1, 0);
    this.lives8ABB();
    this.glassEmpty192C();
    memory[0x13] = 0x62;
    memory[0x14] = 0x98;
    if (room !== undefined && room !== null) {
      memory[0x1C] = room;
    }
    if (x !== undefined && x !== null) {
      memory[0x13] = x;
      memory[0x14] = y;
    }
    if (prepare) {
      prepare(this);
    }
    this.enter458D();
    this.entry4558();
    memory[0x87B3] = 0;
  } // start4B09

} // RoomRenderer

/**
 * Where the named pieces of the data files live in the original's memory:
 * the key of a segment (data/c64/*.json) and its address. The data carry
 * the keys only; the tools that write them (tools/c64/dump*.py) hold every
 * key against this table.
 */
RoomRenderer.MEMORY = {
  // data/c64/rooms.json, sprites.json, panel.json (tools/c64/dumprooms.py)
  glassesOfMilk: 0x186C,
  roomObjects: 0x19E0,
  elementAndListPointers: 0x1E3A,
  listFlagLow: 0x1F77,
  listFlagHigh: 0x1F78,
  roomLists: 0x1FDB,
  spriteShapes: 0x2397,
  repeatedCharRoutineLow: 0x3D8F,
  repeatedCharRoutineHigh: 0x3D90,
  charRoutineLow: 0x3DA3,
  charRoutineHigh: 0x3DA4,
  spriteHighBitMasks: 0x3E70,
  spriteXLow: 0x3E80,
  spriteXHigh: 0x3F83,
  wallyFirstBlock: 0x4349,
  roomBuildTable: 0x4829,
  bitmapLineLow: 0x548D,
  bitmapLineHigh: 0x556D,
  spriteBlockHigh: 0x5647,
  spriteBlockLow: 0x5677,
  lineAndColumnTables: 0x56A7,
  copiedCharLow: 0x57A7,
  copiedCharHigh: 0x57A8,
  charsetLow: 0x584F,
  charsetHigh: 0x5856,
  elementStrings1: 0x5BA6,
  elementStrings2: 0x5C36,
  elementStrings3: 0x5CB6,
  elementStrings4: 0x62CE,
  roomColours: 0x7B2F,
  objectNamesAndPanelStrip: 0x7B54,
  fullAndEmptyWords: 0x7E4E,
  vesselFlagLow: 0x7E75,
  vesselFlagHigh: 0x7E76,
  // data/c64/game.json (tools/c64/dumpgame.py)
  zeroPage15: 0x0015,
  zeroPageFF: 0x00FF,
  scriptRoutines: 0x0D47,
  roomScriptPointers: 0x0D83,
  gameVariables1: 0x11A1,
  roomScripts: 0x1A3A,
  gameVariables2: 0x4288,
  roomFloorsAndReturns: 0x434A,
  jumpTable: 0x468A,
  gameVariables3: 0x4788,
  gameVariables4: 0x48B9,
  gameVariables5: 0x4975,
  gameVariables6: 0x4BEA,
  gameVariables7: 0x4C4D,
  demoScript: 0x4CFD,
  demoScriptParts: 0x5057,
  gameVariables8: 0x51B6,
  gameVariables9: 0x5998,
  gameVariables10: 0x59E8,
  gameVariables11: 0x5BB6,
  gameVariables12: 0x5BD6,
  gameVariables13: 0x5BE6,
  gameVariables14: 0x5C0E,
  gameVariables15: 0x5C1E,
  digits: 0x5C2E,
  gameVariables16: 0x7B4D,
  roomRoutines: 0x7EA4,
  gameVariables17: 0x800E,
  gameVariables18: 0x80C0,
  exitGuard: 0x815E,
  gameVariables19: 0x8295,
  gameVariables20: 0x8430,
  gameVariables21: 0x8439,
  gameVariables22: 0x84C8,
  gameVariables23: 0x84CB,
  gameVariables24: 0x8543,
  gameVariables25: 0x85A7,
  gameVariables26: 0x864C,
  gameVariables27: 0x86FA,
  gameVariables28: 0x8713,
  foodList: 0x8789,
  gameVariables29: 0x87B3,
  gameVariables30: 0x88E8,
  gameVariables31: 0x8963,
  gameVariables32: 0x899F,
  gameVariables33: 0x89A4,
  gameVariables34: 0x8A72,
  gameVariables35: 0x8AEB,
  gameVariables36: 0x8B45,
  gameVariables37: 0x8C83,
  gameVariables38: 0x8C85,
  gameVariables39: 0x8DF2,
};

if (typeof self !== 'undefined') { self.RoomRenderer = RoomRenderer; }
if (typeof module !== 'undefined' && module.exports) { module.exports = RoomRenderer; }
