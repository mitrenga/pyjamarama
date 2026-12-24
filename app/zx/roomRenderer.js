// classic script (importScripts): no import, no export — R-001
// begin code

/**
 * The original's screen routines over the original's memory: characters,
 * strings, sprites, the building of a room, the panel.
 *
 * **The style is the original's code over its memory, video memory
 * included** (the operator, 2026-12-13; ZADANI chap. 10/2). Every method is
 * one routine of the original, named by its address, and reads and writes
 * the 64 KB at the original's addresses — the tables and the strings (put
 * there out of data/zx/*.json), the video memory at `$4000` and the
 * original's own variables. ★ The original keeps some of its state **in the
 * operands of its instructions**; the routines here read and write those
 * bytes at the same addresses:
 *
 * - `$C131`-`$C132`: the character set of `$C100` (`LD DE,nn`), set by the
 *   code `$FB` of a string
 * - `$E1C3`, `$E1CB`: which character routine `$E18F` calls (`CALL nn`) —
 *   `$C100`, or `$C142` that draws a room upside down; set by the codes
 *   `$F3` / `$F4` of a room's list
 * - `$AB2B`, `$AB30`: the column and the shift of the sprite being drawn
 *
 * tools/matchrooms.mjs, tools/matchsprites.mjs and tools/matchpanel.mjs
 * hold every routine against the original run in a simulator: the whole
 * video memory and every byte the original wrote.
 *
 * ? The stack pointer the sprite routine saves at `$AAEE` is the only thing
 * left out: there is no stack here.
 */
class RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    this.memory = memory;
    // ★ the register C: the attribute the strings print with. It lives
    // between the calls as it does in the original (`$FE` sets it).
    this.attribute = 0;
    // called after each of the eight steps of the wipe `$E21B`, or null
    this.onWipeStep = null;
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

  // ------------------------------------------------------------ characters

  /**
   * ★ `$C100`: a character 8 x 8 of the set `($C131)` and its attribute.
   * @param {number} code - A: the character.
   * @param {number} row - D.
   * @param {number} col - E.
   * @param {number} attribute - C.
   */
  charC100(code, row, col, attribute) {
    var memory = this.memory;
    memory[(0x5800+row*32+col) & 0xFFFF] = attribute;
    // the table of the lines' addresses holds address + 2
    var screen = (this.word(0x906B+row*16)-2+col) & 0xFFFF;
    var glyph = (this.word(0xC131)+code*8) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      memory[screen] = memory[glyph];
      glyph = (glyph+1) & 0xFFFF;
      // INC D
      screen = (screen+0x100) & 0xFFFF;
    }
  } // charC100

  /**
   * ★ `$C142`: the same character upside down — on row `$1C` − D, drawn from
   * its bottom line up. A room built with it stands on its head.
   */
  charC142(code, row, col, attribute) {
    var memory = this.memory;
    row = (0x1C-row) & 0xFF;
    memory[(0x5800+row*32+col) & 0xFFFF] = attribute;
    var screen = (this.word(0x9079+row*16)-2+col) & 0xFFFF;
    var glyph = (this.word(0xC131)+code*8) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      memory[screen] = memory[glyph];
      glyph = (glyph+1) & 0xFFFF;
      // DEC D
      screen = (screen-0x100) & 0xFFFF;
    }
  } // charC142

  /** the character routine at an address (the operand of a `CALL`) */
  charAt(routine, code, row, col, attribute) {
    switch (routine) {
      case 0xC100: this.charC100(code, row, col, attribute); break;
      case 0xC142: this.charC142(code, row, col, attribute); break;
      default: throw new Error('RoomRenderer: no character routine at $'+routine.toString(16));
    }
  } // charAt

  // ------------------------------------------------------------ strings

  /**
   * ★ `$E18F`: prints a string. A byte under `$80` is a character; `$FF`
   * ends, `$FE a` sets the attribute, `$FC dx dy` moves, `$FB lo hi` sets
   * the character set, any other `n count char` repeats a character. The
   * attribute stays in `this.attribute`.
   * @param {number} address - HL.
   * @param {number} row - D.
   * @param {number} col - E.
   * @returns {number} HL after the string.
   */
  printE18F(address, row, col) {
    var memory = this.memory;
    for (;;) {
      var code = memory[address];
      address = (address+1) & 0xFFFF;
      if (code < 0x80) {
        this.charAt(this.word(0xE1CB), code, row, col, this.attribute);
        col = (col+1) & 0xFF;
      } else if (code === 0xFF) {
        return address;
      } else if (code === 0xFE) {
        this.attribute = memory[address];
        address = (address+1) & 0xFFFF;
      } else if (code === 0xFC) {
        col = (col+memory[address]) & 0xFF;
        row = (row+memory[(address+1) & 0xFFFF]) & 0xFF;
        address = (address+2) & 0xFFFF;
      } else if (code === 0xFB) {
        memory[0xC131] = memory[address];
        memory[0xC132] = memory[(address+1) & 0xFFFF];
        address = (address+2) & 0xFFFF;
      } else {
        var count = memory[address];
        var repeated = memory[(address+1) & 0xFFFF];
        address = (address+2) & 0xFFFF;
        // DJNZ: a count of nought is 256
        do {
          this.charAt(this.word(0xE1C3), repeated, row, col, this.attribute);
          col = (col+1) & 0xFF;
          count = (count-1) & 0xFF;
        } while (count !== 0);
      }
    }
  } // printE18F

  /**
   * ★ `$E5C1`: prints the name of an object carried — characters, `$FC dx
   * dy`, `$FF`. A name that ends `$FF $FA` is a vessel: `FULL` or `EMPTY`
   * follows, by the flag of the object in that pocket (`$F164` for object
   * `$0D`, `$F169` for `$08`, `$F165` for any other), in attribute 6.
   * @param {number} address - HL.
   * @param {number} row - D.
   * @param {number} col - E.
   * @param {number} attribute - C: `$44` the first pocket, `$45` the second.
   */
  printE5C1(address, row, col, attribute) {
    var memory = this.memory;
    for (;;) {
      var code = memory[address];
      address = (address+1) & 0xFFFF;
      if (code === 0xFF) {
        if (memory[address] !== 0xFA) {
          this.attribute = attribute;
          return;
        }
        var object = attribute === 0x44 ? memory[0x89D0] : memory[0x89D1];
        attribute = 0x06;
        var flag = object === 0x0D ? 0xF164 : (object === 0x08 ? 0xF169 : 0xF165);
        col = (col+1) & 0xFF;
        // `FULL`, or `EMPTY`
        address = memory[flag] !== 0 ? 0xE5B6 : 0xE5BB;
      } else if (code === 0xFC) {
        col = (col+memory[address]) & 0xFF;
        row = (row+memory[(address+1) & 0xFFFF]) & 0xFF;
        address = (address+2) & 0xFFFF;
      } else {
        this.charC100(code, row, col, attribute);
        col = (col+1) & 0xFF;
      }
    }
  } // printE5C1

  // ------------------------------------------------------------ sprites

  /**
   * ★ `$AAF2`: a sprite 16 x 16 XORed into the video memory at x `($AAEB)`,
   * y `($AAEC)` (a word: the line on the screen). 32 bytes a sprite from
   * `$91EB`, two a line, shifted right by the low three bits of x into
   * three bytes.
   * @param {number} sprite - A.
   */
  spriteAAF2(sprite) {
    var memory = this.memory;
    var data = (0x91EB+sprite*32) & 0xFFFF;
    var x = memory[0xAAEB];
    memory[0xAB30] = (x & 7)+1;
    memory[0xAB2B] = x >> 3;
    var table = (this.word(0xAAEC)*2+0x906B) & 0xFFFF;
    for (var line = 0; line < 16; line++) {
      var screen = (this.word(table)+memory[0xAB2B]) & 0xFFFF;
      table = (table+2) & 0xFFFF;
      this.setWord(0xAAF0, table);
      var left = memory[data], middle = memory[(data+1) & 0xFFFF], right = 0;
      data = (data+2) & 0xFFFF;
      var shift = (memory[0xAB30]-1) & 0xFF;
      if (shift !== 0) {
        // a shift of nought is the original's DJNZ of 255, which leaves
        // nothing; no x makes it
        for (var s = 0; s < shift; s++) {
          right = (right >> 1) | ((middle & 1) << 7);
          middle = (middle >> 1) | ((left & 1) << 7);
          left >>= 1;
        }
        memory[screen] ^= right;
      }
      screen = (screen-1) & 0xFFFF;
      memory[screen] ^= middle;
      screen = (screen-1) & 0xFFFF;
      memory[screen] ^= left;
    }
  } // spriteAAF2

  // ------------------------------------------------------------ the room

  /**
   * ★ `$AFA0`: clears the screen — the bitmap, and all attributes `$46`.
   */
  clearAFA0() {
    this.memory.fill(0, 0x4000, 0x5801);
    this.memory.fill(0x46, 0x5800, 0x5B00);
    // LDIR leaves BC = 0
    this.attribute = 0;
  } // clearAFA0

  /**
   * ★ `$8C65`: the frame of a room out of the three characters at `$8C4D` —
   * the bar on row 5, the floor on row 23, the walls in columns 0 and 31.
   */
  frame8C65() {
    this.setWord(0xC131, 0x8C4D);
    var i;
    for (i = 0; i < 0x20; i++) {
      this.charC100(0, 5, i, 0x43);
    }
    for (i = 0; i < 0x20; i++) {
      this.charC100(1, 0x17, i, 0x45);
    }
    for (i = 0; i < 0x11; i++) {
      this.charC100(2, 6+i, 0, 0x42);
    }
    for (i = 0; i < 0x11; i++) {
      this.charC100(2, 6+i, 0x1F, 0x42);
    }
  } // frame8C65

  /**
   * ★ `$E539`: builds the room `($E538)` out of its list (`$8D2E`): triples
   * x, y, element — the element a string of `$8CAA` for `$E18F`. `$F5` at
   * the head draws the frame, `$F4` / `$F3` turn the characters upside down
   * and back, `$DE addr` ends the list when the byte there is nought, `$FF`
   * ends it. Last comes the room's object (`$8535`: x, y, object; the
   * sprite is the object + `$50`).
   */
  roomE539() {
    var memory = this.memory;
    var room = memory[0xE538];
    var list = this.word(0x8D2E+room*2);
    if (memory[list] === 0xF5) {
      this.frame8C65();
      list = (list+1) & 0xFFFF;
    }
    for (;;) {
      var code = memory[list];
      if (code === 0xFF) {
        break;
      }
      if (code === 0xF4 || code === 0xF3) {
        var routine = code === 0xF4 ? 0xC142 : 0xC100;
        this.setWord(0xE1CB, routine);
        this.setWord(0xE1C3, routine);
        list = (list+1) & 0xFFFF;
        continue;
      }
      if (code === 0xDE) {
        var flag = this.word(list+1);
        list = (list+3) & 0xFFFF;
        if (memory[flag] === 0) {
          break;
        }
        continue;
      }
      var row = memory[(list+1) & 0xFFFF];
      var element = memory[(list+2) & 0xFFFF];
      list = (list+3) & 0xFFFF;
      this.printE18F(this.word(0x8CAA+element*2), row, code);
    }
    var object = (0x8535+room*3) & 0xFFFF;
    memory[0xAAEB] = memory[object];
    memory[0xAAEC] = (memory[object+1]+0x10) & 0xFF;
    this.spriteAAF2((memory[object+2]+0x50) & 0xFF);
  } // roomE539

  /**
   * ★ `$E21B`: wipes the room before the next one is built — the attributes
   * of rows 5-23 take the room's colour (`$E1F5`) and the lines 40-191 are
   * shifted out by a bit eight times, every byte on its own, the even lines
   * to the left and the odd ones to the right.
   */
  wipeE21B() {
    var memory = this.memory;
    memory.fill(memory[(0xE1F5+memory[0xE538]) & 0xFFFF], 0x58A0, 0x58A0+0x260);
    for (var step = 0; step < 8; step++) {
      var table = 0x90BB;
      for (var pair = 0; pair < 0x4C; pair++) {
        var line = (this.word(table)-2) & 0xFFFF;
        var i;
        for (i = 0; i < 0x20; i++) {
          memory[(line+i) & 0xFFFF] = (memory[(line+i) & 0xFFFF] << 1) & 0xFF;
        }
        line = (this.word(table+2)-2) & 0xFFFF;
        for (i = 0; i < 0x20; i++) {
          memory[(line+i) & 0xFFFF] >>= 1;
        }
        table += 4;
      }
      if (this.onWipeStep) {
        this.onWipeStep(step);
      }
    }
  } // wipeE21B

  // ------------------------------------------------------------ the panel

  /**
   * ★ `$E4B9`: clears the part of the panel with the objects carried —
   * columns 17-31 of the lines 0-31.
   */
  clearE4B9() {
    for (var line = 0; line < 0x20; line++) {
      var address = (this.word(0x906B+line*2)+0x0F) & 0xFFFF;
      this.memory.fill(0, address, address+0x0F);
    }
  } // clearE4B9

  /**
   * ★ `$E4DF`: the two objects carried (`($89D0)`, `($89D1)`) in the panel —
   * their names (`$E479`) in the text set from column `$14`, rows 0 and 2,
   * and their sprites at x `$88`, y 0 and 16.
   */
  objectsE4DF() {
    var memory = this.memory;
    this.clearE4B9();
    var first = this.word(0xE479+memory[0x89D0]*2);
    var second = this.word(0xE479+memory[0x89D1]*2);
    this.setWord(0xC131, 0xC18B);
    this.printE5C1(first, 0, 0x14, 0x44);
    this.printE5C1(second, 2, 0x14, 0x45);
    this.setWord(0xAAEB, 0x0088);
    this.spriteAAF2((memory[0x89D0]+0x50) & 0xFF);
    this.setWord(0xAAEB, 0x1088);
    this.spriteAAF2((memory[0x89D1]+0x50) & 0xFF);
  } // objectsE4DF

  /**
   * ★ `$AB59`: the figure of a life in the panel, XORed — drawn, or taken
   * away. Sprite `$4C` at x 16 × (n − 1), y 16.
   * @param {number} life - A: 1 to 3.
   */
  lifeAB59(life) {
    this.setWord(0xAAEB, 0x1000 | (((life-1) << 4) & 0xFF));
    this.spriteAAF2(0x4C);
  } // lifeAB59

  /**
   * ★ `$AB6A`: three lives (`($AB55)`) and their figures.
   */
  livesAB6A() {
    this.memory[0xAB55] = 3;
    for (var life = 3; life > 0; life--) {
      this.lifeAB59(life);
    }
  } // livesAB6A

  /**
   * ★ `$83C2`: the full glass of milk — 32 lines of three bytes from
   * `$8302` into columns 13-15.
   */
  glass83C2() {
    var memory = this.memory;
    for (var line = 0; line < 0x20; line++) {
      var address = (this.word(0x906B+line*2)+0x0B) & 0xFFFF;
      for (var i = 0; i < 3; i++) {
        memory[(address+i) & 0xFFFF] = memory[0x8302+line*3+i];
      }
    }
  } // glass83C2

  // ------------------------------------------------------------ the game

  /**
   * ★ `$F178`: the state of a new game — the pockets hold objects 0 and 1,
   * the flags `$F162`-`$F177` are nought, every room has its own object
   * (room n the object n + 2), nothing is collected, no room visited, no
   * steps.
   */
  initF178() {
    var memory = this.memory;
    memory[0x89D0] = 0;
    memory.fill(0, 0xF162, 0xF162+0x16);
    for (var room = 0; room < 0x1E; room++) {
      memory[0x8537+room*3] = room+2;
    }
    memory[0x89D1] = 1;
    this.setWord(0xEE78, 0xEE4D);
    for (var i = 0; i < 0x20; i++) {
      memory[0x8491+i*2] = 0;
    }
    memory.fill(0, 0x84D1, 0x84D1+0x23);
  } // initF178

  /**
   * ★ The start of a game, `$B301`-`$B333`: room 1, the state of a new
   * game, the screen — the room, the panel's texts (`$826C`), the objects
   * carried, the lives and the glass of milk. Wally comes after it
   * (`$B336`, M3).
   * @param {number} [room] - ? Another room to start in: written to
   *        `($E538)` before the room is built, as tools/tracerooms.py does
   *        it to the original (`?devRoom=`, the tools).
   */
  startB301(room) {
    var memory = this.memory;
    memory[0xE538] = 1;
    this.setWord(0xF458, 0xF44B);
    this.setWord(0xF38D, 0x7A75);
    this.setWord(0xF38B, 0x7675);
    memory[0xF391] = 0;
    this.clearAFA0();
    this.initF178();
    if (room !== undefined) {
      memory[0xE538] = room;
    }
    this.roomE539();
    this.printE18F(0x826C, 0, 1);
    this.objectsE4DF();
    this.livesAB6A();
    this.glass83C2();
  } // startB301

  /**
   * The video memory, a copy.
   * @returns {Uint8Array} 6912 bytes.
   */
  screen() {
    return this.memory.slice(0x4000, 0x5B00);
  } // screen

} // RoomRenderer

/**
 * Where the named pieces of the data files live in the original's memory:
 * the key of a segment (data/zx/*.json) and its address. The data carry
 * the keys only; the tools that write them (tools/dump*.py) hold every key
 * against this table.
 */
RoomRenderer.MEMORY = {
  // data/zx/rooms.json (tools/dumprooms.py)
  roomObjects: 0x8535,
  roomFrameChars: 0x8C4D,
  elementPointers: 0x8CAA,
  roomListPointers: 0x8D2E,
  roomLists: 0x8D6A,
  charsetLow: 0xC131,
  charsetHigh: 0xC132,
  elementStrings1: 0xC283,
  elementStrings2: 0xC313,
  elementStrings3: 0xC393,
  elementStrings4: 0xC3A3,
  elementStrings5: 0xC3E3,
  elementStrings6: 0xC41B,
  elementStrings7: 0xC453,
  elementStrings8: 0xC9AB,
  repeatedCharRoutineLow: 0xE1C3,
  repeatedCharRoutineHigh: 0xE1C4,
  charRoutineLow: 0xE1CB,
  charRoutineHigh: 0xE1CC,
  roomColours: 0xE1F5,
  // data/zx/sprites.json (tools/dumpsprites.py)
  screenLineTable: 0x906B,
  sprites: 0x91EB,
  spriteLineHigh: 0xAAED,
  // data/zx/panel.json (tools/dumppanel.py)
  panelText: 0x826C,
  fullGlassOfMilk: 0x8302,
  panelFont: 0xC283,
  objectNames: 0xE268,
  objectNamePointers: 0xE479,
  fullAndEmptyWords: 0xE5B6,
  // data/zx/game.json (tools/dumpgame.py)
  demoState: 0x820E,
  roomScriptPointers: 0x82C6,
  emptyGlassOfMilk: 0x8362,
  collectedObjects: 0x8491,
  stepCounter: 0x84EF,
  roomScripts: 0x858F,
  pockets: 0x89D0,
  lastDirection: 0xAC49,
  blinkCounter: 0xAD80,
  stepCounted: 0xAEB6,
  jumpTable: 0xAF7B,
  noisePointer: 0xAFE0,
  endTexts: 0xB00E,
  statsText: 0xB1C6,
  finale: 0xB706,
  exitGuard: 0xBF52,
  roomFloorsAndReturns: 0xC032,
  textFont: 0xC28B,
  wipeColours: 0xE1F5,
  roomRoutines1: 0xE616,
  roomRoutines2: 0xE65E,
  magneticLockDirection: 0xE745,
  room28Drops: 0xE814,
  room28FirePhase: 0xE89A,
  balloonChars: 0xE8C6,
  balloonCountdown: 0xE9B5,
  verticalEnemies: 0xEB08,
  flytrapPhase: 0xEBA6,
  room15Positions: 0xEC2E,
  room3Runners: 0xECC3,
  pistons: 0xEDE9,
  foodList: 0xEE4D,
  room1And7State: 0xEEEF,
  walkers: 0xEF56,
  flyers: 0xEFD2,
  moonEnemies: 0xF085,
  objectFlags: 0xF164,
  ball: 0xF1C5,
  popUpEnemy: 0xF23C,
  arcadeEnemies: 0xF2B8,
  arcadeEnemyState: 0xF38B,
  arcadeWaves: 0xF448,
  arcadeEnemiesLeft: 0xF4E0,
  arcadeShot: 0xF503,
  arcadeExplosions: 0xF5A9,
  arcadeBombs: 0xF61E,
  demoScript: 0xF905,
  energyCounter: 0xFC60,
  // data/zx/sound.json (tools/dumpsound.py)
  noiseData1: 0x8000,
  noiseFiller1: 0x8200,
  noiseData2: 0x8211,
  noiseFiller2: 0x824D,
  noiseFiller3: 0x83C2,
  noiseData3: 0x84D1,
  noiseData4: 0x84F3,
  noiseFiller4: 0x84F4,
  noiseFiller5: 0x898F,
  noiseFiller6: 0x89D2,
  noiseFiller7: 0x8C65,
};

if (typeof self !== 'undefined') { self.RoomRenderer = RoomRenderer; }
if (typeof module !== 'undefined' && module.exports) { module.exports = RoomRenderer; }
