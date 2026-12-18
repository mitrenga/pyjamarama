// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) and GameLogic (gameLogic.js) loaded before it
// begin code

/**
 * The whole game of the Commodore 64 original over the original's memory:
 * {@link GameLogic} (the main loop `$4B3E` — Wally, the steps, the loss of
 * a life, the scripts) with everything C64-M3 left empty.
 *
 * | `$7E93` | the routine of the room out of the table `$7EA4` / `$7EC9`: the enemies and the devices of the 30 rooms, and the game within the game in the rooms 30-36 |
 * | `$44EF` | the touch of an enemy: lines of the glass of milk |
 * | `$87B4`, `$8838` | the food: seven pieces in a fixed order, one of them eaten empties the glass by ten lines |
 * | `$0FC1`, `$0FD7` | the actions 16 and 17: a strip of the picture moved line by line (the rocket) |
 * | `$1707` | action 18: the ride into room 13 |
 * | `$8D13`, `$8CCE` | action 19: the game within the game and its own loop |
 * | `$10AD` | action 20: the finale |
 * | `$4A90`, `$4AA8`, `$4ABD` | the screens of the end — lost and won, the steps and the percentage |
 * | `$50B3`, `$50E4` | the original's demo: its own loop over a script, a byte a pass |
 *
 * The style is that of {@link GameLogic}: a method is a routine of the
 * original and carries its address, the variables are the original's bytes
 * at the original's addresses — ★ the state the original keeps in the
 * operands of its instructions with them (`$1010`, `$1012`, `$1016`,
 * `$1020` of the strip, `$7EA2` of the room's routine). ★ The enemies are
 * the hardware sprites 0 to 4: what moves them are the registers of the
 * VIC-II and the pointers at `$CFF8`; a touch is counted from the
 * coordinates, the collision registers are not read.
 *
 * ★ **Two loops.** The game within the game has a loop of its own
 * (`$8CCE`) and ★ no delay in it: its pace is what its pass takes. Where
 * the original drops its stack and jumps into a loop (`LDX #$80` / `TXS`),
 * the methods throw {@link GameLogic.RESTART}; `arcade` says which loop
 * goes on and {@link GameRules#pass} runs it.
 *
 * What the original does with the machine is handed out, on top of what
 * {@link GameLogic} hands out:
 *
 * - **time without a delay** — `onScrollStep()` at every line the strip of
 *   the rocket moves and `onFinaleStep()` at every step of the finale;
 *   ★ what they take in the original is measured
 *   ({@link GameRules.SCROLL_STEP_CYCLES}, `FINALE_STEP_CYCLES`,
 *   `ARCADE_PASS_CYCLES`)
 * - **a key** — `onKeyWait()` where the original waits for all keys up and
 *   for a key (`$51D0`); {@link GameRules#endKey} is that key
 *
 * ★ The original has no score: its end is the count of steps and a
 * percentage (`$4C4E`), kept in `result`.
 *
 * tools/c64/matchrules.mjs holds every pass of both loops against the
 * original run in a simulator **with no patch of its code**.
 */
class GameRules extends GameLogic {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    this.onScrollStep = null;
    this.onFinaleStep = null;
    this.onKeyWait = null;
    // ★ the loop `$8CCE` of the game within the game runs
    this.arcade = false;
    // the screens of the end: null while the game goes on, 'text' (lost or
    // won), 'stats' (the steps and the percentage), 'title' after them
    this.end = null;
    this.won = false;
    // {percent, steps} once the screen of the steps is up
    this.result = null;
    // ★ the original's demo (`$50B3`) runs: its own loop `$50E4`
    this.demo = false;
    // its script has come to its end: the original's title again (`$5076`)
    this.demoOver = false;
  } // constructor

  // ------------------------------------------------------------ the touch

  /**
   * ★ `$44EF`: the touch of an enemy at (X, Y) — within 26 points across
   * and 42 down of Wally it fills the glass by A lines. Nothing while a
   * life is being lost (`$8A79`).
   * @param {number} a - A: the lines.
   * @param {number} x - X.
   * @param {number} y - Y.
   *
   * `x` and `y` are left as the original leaves its registers.
   */
  hit44EF(a, x, y) {
    var memory = this.memory;
    this.x = x;
    this.y = y;
    if (memory[0x8A79] !== 0) {
      return;
    }
    if (((x-memory[0x13]-0x0D) & 0xFF) < 0xE6) {
      return;
    }
    if (((y-memory[0x14]-0x1C) & 0xFF) < 0xD6) {
      return;
    }
    this.glassFill1937(a);
    // ★ as `$1937` leaves them: the last line filled, and 16
    this.x = (memory[0x8A78]-1) & 0xFF;
    this.y = 0x10;
  } // hit44EF

  // ------------------------------------------------------------ the food

  /**
   * ★ `$8826`: the column of the cell of a point of the game.
   * @param {number} a - A: X of the point.
   * @returns {number} A.
   */
  column8826(a) {
    var memory = this.memory;
    var high = memory[0x3F83+a];
    memory[0x06] = high >> 1;
    return ((((memory[0x3E80+a] >> 1) | ((high & 1) << 7)) >> 2)-3) & 0xFF;
  } // column8826

  /**
   * ★ The piece of food that is on (`$87B3`) and the one seven further in
   * the list `$8789`: which of the two is in this room.
   * @returns {number} X: the index, or -1.
   */
  foodHere() {
    var memory = this.memory;
    var x = memory[0x87B3];
    if (memory[0x1C] === memory[(0x8789+x) & 0xFFFF]) {
      return x;
    }
    x = (x+0x07) & 0xFF;
    if (memory[0x1C] === memory[(0x8789+x) & 0xFFFF]) {
      return x;
    }
    return -1;
  } // foodHere

  /**
   * ★ `$87B4`: the food — Wally at its place on the floor (`$98`) eats it:
   * the picture is wiped, the next piece of the list is on and the glass
   * is emptied by ten lines, with a sound of voice 3.
   */
  food87B4() {
    var memory = this.memory;
    var x = this.foodHere();
    if (x < 0) {
      return;
    }
    if (((memory[0x13]-memory[0x8797+x]-0x01) & 0xFF) < 0xFE) {
      return;
    }
    if (memory[0x14] !== 0x98) {
      return;
    }
    this.draw57B8(0xC8, this.column8826(memory[0x8797+x]), 0x15);
    memory[0x87B3] = (memory[0x87B3]+1) & 0xFF;
    if (memory[0x87B3] === 0x07) {
      memory[0x87B3] = 0x00;
    }
    this.glassDrink1997(0x0A);
    this.sid.push([0x12, 0x00, 0], [0x13, 0x0C, 6], [0x14, 0x0C, 4], [0x0E, 0xE8, 6], [0x0F, 0x9D, 6], [0x11, 0x04, 6],
                  [0x12, 0x41, 6]);
  } // food87B4

  /**
   * ★ `$8838`: the picture of the food of the room, once after the room is
   * entered (`$8A84`).
   */
  foodDraw8838() {
    var memory = this.memory;
    if (memory[0x8A84] !== 0) {
      return;
    }
    memory[0x8A84] = 0x01;
    var x = this.foodHere();
    if (x < 0) {
      this.x = (memory[0x87B3]+0x07) & 0xFF;
      return;
    }
    this.x = this.column8826(memory[0x8797+x]);
    this.draw57B8(memory[0x87A5+x], this.x, 0x15);
  } // foodDraw8838

  // ------------------------------------------------------------ the rooms

  /**
   * ★ `$7E93`: the routine of the room `($1C)` — its address out of the
   * tables `$7EA4` / `$7EC9` goes into the operand of a `JMP`.
   */
  roomRoutine7E93() {
    var memory = this.memory;
    var room = memory[0x1C];
    this.x = room;
    memory[0x7EA2] = memory[0x7EA4+room];
    memory[0x7EA3] = memory[0x7EC9+room];
    switch (memory[0x7EA2] | (memory[0x7EA3] << 8)) {
      case 0x7EEE:
        this.balloon8321();
        break;
      case 0x7EF2: case 0x7F10:
        this.bird80C3();
        break;
      case 0x7EF6:
        this.three843A();
        this.foodDraw8838();
        this.timed8714();
        break;
      case 0x7F00:
        this.pair89A6();
        break;
      case 0x7F04: case 0x7F14: case 0x7F55:
        this.two84CE();
        break;
      case 0x7F08: case 0x7F22: case 0x7F51:
        this.bouncer864D();
        break;
      case 0x7F0C:
        this.traps8296();
        break;
      case 0x7F18:
        this.foodDraw8838();
        this.lift83AC();
        this.timed8714();
        break;
      case 0x7F26: case 0x7F35:
        this.three843A();
        break;
      case 0x7F2A:
        this.three843A();
        this.timed8714();
        break;
      case 0x7F31: case 0x7F59: case 0x7F6F:
        this.timed8714();
        break;
      case 0x7F39:
        this.foodDraw8838();
        this.drops8545();
        break;
      case 0x7F40:
        this.conveyor88C8();
        this.belt7FA5();
        this.timed8714();
        break;
      case 0x7F4A:
        this.foodDraw8838();
        this.three843A();
        break;
      case 0x7F5D:
        this.foodDraw8838();
        this.bouncer864D();
        break;
      case 0x7F64:
        this.three85B4();
        break;
      case 0x7F68:
        this.three85B4();
        this.foodDraw8838();
        break;
      case 0x7F73:
        this.moon801C();
        this.delay4260();
        this.delay4260();
        break;
      case 0x7F7D:
        this.foodDraw8838();
        this.press886D();
        break;
      case 0x7F84:
        this.press886D();
        this.timed8714();
        break;
      case 0x7F8B:
        this.fire88F4();
        this.guard8964();
        break;
      case 0x7F92:
        this.bouncer864D();
        this.door8232();
        this.door8232();
        this.door8232();
        this.door8232();
        this.door8232();
        break;
      case 0x8A60:
        // ★ the game within the game while a life is being lost
        this.invader8BAF();
        this.invader8BAF();
        this.explosions8E05();
        this.shot8D50();
        this.bombs8E94();
        break;
      default:
        throw new Error('GameRules: no routine of room '+room);
    }
  } // roomRoutine7E93

  /** A = -A, as `EOR #$FF` / `CLC` / `ADC #$01`. */
  negate(address) {
    this.memory[address] = (-this.memory[address]) & 0xFF;
  } // negate

  /**
   * ★ `$8321`: room 0 — after 200 passes (`$8A85`) the balloon (four
   * sprites, expanded) crosses the room, eight points a delay, and takes
   * Wally away: he is in room 28 and a life is lost (`$4405`).
   */
  balloon8321() {
    var memory = this.memory, vic = this.vic;
    if (memory[0x8A85] !== 0) {
      memory[0x8A85] = (memory[0x8A85]-1) & 0xFF;
      return;
    }
    memory[0x2E] = 0x00;
    memory[0x5C] = 0x20;
    this.copies5482(0xC9, 0x00, 0x04);
    vic[0x17] = 0x0F;
    vic[0x1D] = 0x0F;
    memory[0xCFF8] = 0x00;
    memory[0xCFF9] = 0x01;
    memory[0xCFFA] = 0x02;
    memory[0xCFFB] = 0x03;
    do {
      this.pair4086(0x02, memory[0x2E], 0x88);
      this.pair4086(0x00, memory[0x2E], 0x68);
      if (((memory[0x13]-memory[0x2E]-0x05) & 0xFF) >= 0xF6) {
        vic[0x15] &= 0x9F;
      }
      vic[0x15] |= 0x0F;
      this.delay4260();
      memory[0x2E] = (memory[0x2E]+0x08) & 0xFF;
    } while (memory[0x2E] < 0xDF);
    memory[0x1C] = 0x1C;
    vic[0x17] = 0x00;
    vic[0x1D] = 0x00;
    memory[0x8A75] = 0x00;
    memory[0x8A79] = 0x01;
    this.clear4108(0x01, 0, 0);
    this.room1F18();
    this.lost4405();
  } // balloon8321

  /**
   * ★ `$80C3`: the rooms 1 and 7 — one sprite along the top (`$80C1` up to
   * `$B0`) and then down the right side; its touch is ten lines.
   */
  bird80C3() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      this.copies5482(0x8D, 0x00, 0x03);
      this.x = 0x03;
      return;
    }
    if (memory[0x80C1] === 0xB0) {
      memory[0x80C2] = (memory[0x80C2]+2) & 0xFF;
      if (memory[0x80C2] >= 0xAA) {
        memory[0x80C2] = 0x30;
        memory[0x80C1] = 0x08;
      }
    } else {
      var a = memory[0x80C1];
      memory[0x80C1] = (a+2) & 0xFF;
      if (a >= 0x1A) {
        memory[0x80C2] = (memory[0x80C2]+1) & 0xFF;
      }
    }
    var y = memory[0x80C2];
    this.position3E46(0x00, memory[0x80C1], y);
    this.x = memory[0x80C1];
    if (memory[0x8A79] === 0) {
      var x = memory[0x13];
      this.x = x;
      if (memory[0x3F83+x] === 0
          && ((memory[0x3E80+x]-0x19-memory[0x80C1]-0x0D) & 0xFF) >= 0xE6
          && ((y-memory[0x14]-0x1C) & 0xFF) >= 0xD6) {
        this.glassFill1937(0x0A);
        this.x = (memory[0x8A78]-1) & 0xFF;
      }
    }
    memory[0xCFF8] = memory[0x80C0];
    memory[0x80C0] = (memory[0x80C0]+1) & 0xFF;
    if (memory[0x80C0] === 0x02) {
      memory[0x80C0] = 0x00;
    }
    this.vic[0x15] |= 0x01;
  } // bird80C3

  /**
   * ★ `$843A`: three sprites up and down between `$30` and `$AA` at the
   * columns `$8430`; a touch is four lines.
   */
  three843A() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      this.copies5482(0x93, 0x00, 0x06);
      memory[0x8433] = 0x32;
      memory[0x8434] = 0x64;
      memory[0x8435] = 0x50;
      memory[0x8436] = 0x02;
      memory[0x8437] = 0x02;
      memory[0x8438] = 0x02;
      this.x = 0x06;
      return;
    }
    memory[0x2E] = 0x00;
    do {
      var n = memory[0x2E];
      var a = (memory[0x8433+n]+memory[0x8436+n]) & 0xFF;
      memory[0x8433+n] = a;
      if (a === 0xAA || a === 0x30) {
        this.negate(0x8436+n);
      }
      this.position3DF6(n, memory[0x8430+n], memory[0x8433+n]);
      this.hit44EF(0x04, memory[0x8430+n], memory[0x8433+n]);
      memory[0x2E] = (memory[0x2E]+1) & 0xFF;
    } while (memory[0x2E] !== 0x03);
    a = memory[0x8439];
    memory[0xCFF8] = a;
    memory[0xCFF9] = a;
    memory[0xCFFA] = a;
    memory[0x8439] = (memory[0x8439]+1) & 0xFF;
    if (a === 0x05) {
      memory[0x8439] = 0x00;
    }
    this.vic[0x15] |= 0x07;
  } // three843A

  /**
   * ★ `$8714`: sprite 4 that comes and goes at the room's place (the rooms
   * of `$86FA`): 48 passes away (`$8A87`), then the blocks `$25` to `$2A`
   * three passes each; a touch is two lines.
   */
  timed8714() {
    var memory = this.memory, vic = this.vic;
    if (memory[0x8A87] !== 0) {
      memory[0x8A87] = (memory[0x8A87]-1) & 0xFF;
      if (memory[0x8A87] !== 0) {
        return;
      }
      var x = 0;
      while (memory[(0x86FA+x) & 0xFFFF] !== memory[0x1C]) {
        x++;
        if (x > 0xFF) {
          throw new Error('GameRules: $8714 in a room that is not in its list');
        }
      }
      memory[0x8787] = memory[0x8702+x];
      memory[0x8788] = memory[0x870A+x];
      this.position3DF6(0x04, memory[0x8787], memory[0x8788]);
      memory[0x8712] = 0x25;
      memory[0xCFFC] = 0x25;
      vic[0x2B] = 0x05;
      vic[0x15] |= 0x10;
      this.x = memory[0x8787];
      return;
    }
    memory[0x8713] = (memory[0x8713]-1) & 0xFF;
    if (memory[0x8713] !== 0) {
      return;
    }
    memory[0x8713] = 0x03;
    memory[0x8712] = (memory[0x8712]+1) & 0xFF;
    if (memory[0x8712] === 0x2B) {
      memory[0x8A87] = 0x32;
      vic[0x15] &= 0xEF;
      return;
    }
    memory[0xCFFC] = memory[0x8712];
    this.hit44EF(0x02, memory[0x8787], memory[0x8788]);
  } // timed8714

  /**
   * ★ `$84CE`: two sprites from the left to the right, two points a pass;
   * a touch is a line.
   */
  two84CE() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      memory[0x84C9] = 0x08;
      memory[0x84CA] = 0x78;
      this.copies5482(0x90, 0x00, 0x03);
      this.x = 0x03;
      return;
    }
    memory[0x2E] = 0x00;
    do {
      var n = memory[0x2E];
      memory[0x84C9+n] = (memory[0x84C9+n]+2) & 0xFF;
      if (memory[0x84C9+n] >= 0xF0) {
        memory[0x84C9+n] = 0x08;
      }
      this.position3DF6(n, memory[0x84C9+n], memory[0x84CB+n]);
      this.hit44EF(0x01, memory[0x84C9+n], memory[0x84CB+n]);
      memory[0x2E] = (memory[0x2E]+1) & 0xFF;
    } while (memory[0x2E] !== 0x02);
    memory[0x84CD] = (memory[0x84CD]-1) & 0xFF;
    if (memory[0x84CD] !== 0) {
      return;
    }
    memory[0x84CD] = 0x02;
    var a = memory[0x84C8];
    memory[0xCFF8] = a;
    memory[0xCFF9] = a;
    memory[0x84C8] = (memory[0x84C8]+1) & 0xFF;
    if (a === 0x02) {
      memory[0x84C8] = 0x00;
    }
    this.vic[0x15] |= 0x03;
  } // two84CE

  /**
   * ★ `$864D`: one sprite across the room, bouncing between `$38` and
   * `$A8` with a sound of voice 3; a touch is five lines.
   */
  bouncer864D() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      memory[0x8649] = 0x64;
      memory[0x864A] = 0x3A;
      memory[0x864B] = 0x04;
      this.copies5482(0xB3, 0x00, 0x08);
      this.x = 0x08;
      return;
    }
    var a = (memory[0x864A]+memory[0x864B]) & 0xFF;
    memory[0x864A] = a;
    if (a >= 0xA8 || a < 0x38) {
      this.negate(0x864B);
      this.sid.push([0x12, 0x00, 0], [0x14, 0x00, 4], [0x13, 0x08, 6], [0x0E, 0x08, 6], [0x0F, 0x07, 6], [0x12, 0x21, 6]);
    }
    memory[0x8649] = (memory[0x8649]+1) & 0xFF;
    if (memory[0x8649] >= 0xE8) {
      memory[0x8649] = 0x08;
      memory[0x864A] = 0x98;
      memory[0x864B] = 0xFC;
    }
    this.position3DF6(0x00, memory[0x8649], memory[0x864A]);
    this.hit44EF(0x05, memory[0x8649], memory[0x864A]);
    if ((memory[0x8649] & 0x01) === 0) {
      a = memory[0x864C];
      memory[0x864C] = (memory[0x864C]+1) & 0xFF;
      memory[0xCFF8] = a;
      if (a === 0x07) {
        memory[0x864C] = 0x00;
      }
    }
    this.vic[0x15] |= 0x01;
  } // bouncer864D

  /**
   * ★ `$8296`: room 6 — the two traps snap (five shapes, a sound of voice
   * 3 at the last) and a touch is ten lines. Watered (`$8A73`) with the
   * bucket carried or lying in the room they stand still and do nothing.
   */
  traps8296() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      this.copies5482(0x75, 0x00, 0x05);
      this.position3DF6(0x00, 0x48, 0xA8);
      this.position3DF6(0x01, 0xA8, 0xA8);
      this.x = 0xA8;
      return;
    }
    memory[0xCFF8] = memory[0x8295];
    memory[0xCFF9] = memory[0x8295];
    if (memory[0x8A73] !== 0) {
      this.x = 0x10;
    }
    if (!(memory[0x8A73] !== 0
          && (memory[0x23] === 0x10 || memory[0x24] === 0x10 || memory[0x1A22] === 0x10))) {
      var a = memory[0x8295];
      memory[0x8295] = (memory[0x8295]+1) & 0xFF;
      if (a === 0x04) {
        if (memory[0x51] === 0) {
          this.sid.push([0x12, 0x00, 0], [0x14, 0x00, 4], [0x13, 0x01, 6], [0x0E, 0x98, 6], [0x0F, 0x3A, 6], [0x12, 0x21, 6]);
        }
        memory[0x8295] = 0x00;
      }
      this.hit44EF(0x0A, 0x48, 0xA8);
      this.hit44EF(0x0A, 0xA8, 0xA8);
    }
    this.vic[0x15] |= 0x03;
  } // traps8296

  /**
   * ★ `$83AC`: room 9 — the balloon on its string (two sprites). With the
   * scissors Wally under it on the floor is carried up, a line a delay, 80
   * of them, once in a room (`$8A83`).
   */
  lift83AC() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      this.position3DF6(0x00, 0x18, 0x80);
      this.position3DF6(0x01, 0x18, 0x90);
      this.copies5482(0x73, 0x00, 0x02);
      memory[0xCFF8] = 0x00;
      memory[0xCFF9] = 0x01;
      this.vic[0x15] |= 0x03;
      this.x = 0x01;
      return;
    }
    if (((0x18-memory[0x13]-0x01) & 0xFF) < 0xFE) {
      return;
    }
    if (memory[0x14] !== 0x98) {
      return;
    }
    if (memory[0x23] !== 0x11 && memory[0x24] !== 0x11) {
      return;
    }
    if (memory[0x8A83] !== 0) {
      return;
    }
    memory[0x8A83] = 0x01;
    memory[0x2E] = 0x80;
    do {
      this.position3DF6(0x00, 0x18, memory[0x2E]);
      this.position3DF6(0x01, 0x18, (memory[0x2E]+0x10) & 0xFF);
      memory[0x14] = (memory[0x14]-1) & 0xFF;
      this.wally42E4(0x18);
      this.delay4260();
      memory[0x2E] = (memory[0x2E]-1) & 0xFF;
    } while (memory[0x2E] !== 0x30);
    this.x = 0x18;
  } // lift83AC

  /**
   * ★ `$8545`: room 15 — two sprites falling at the column `$70` (`$46`
   * to `$80`); without the helmet a touch is ten lines.
   */
  drops8545() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      this.copy542D(0xC7, 0x00, 0);
      this.copy542D(0x7A, 0x01, 0);
      this.x = 0x01;
      return;
    }
    memory[0x2E] = 0x00;
    do {
      var n = memory[0x2E];
      memory[0x8543+n] = (memory[0x8543+n]+1) & 0xFF;
      if (memory[0x8543+n] >= 0x80) {
        memory[0x8543+n] = 0x46;
      }
      this.position3DF6(n, 0x70, memory[0x8543+n]);
      this.x = 0x70;
      if (memory[0x23] !== 0x0F && memory[0x24] !== 0x0F) {
        this.hit44EF(0x0A, 0x70, memory[0x8543+n]);
      }
      memory[0x2E] = (memory[0x2E]+1) & 0xFF;
    } while (memory[0x2E] !== 0x02);
    memory[0xCFF8] = 0x00;
    memory[0xCFF9] = 0x01;
    this.vic[0x15] |= 0x03;
  } // drops8545

  /**
   * ★ `$88C8`: room 16 — the belt carries Wally on the floor two points to
   * the right a pass, unless he has its control (object `$12`).
   */
  conveyor88C8() {
    var memory = this.memory;
    if (memory[0x8A79] !== 0) {
      return;
    }
    if (memory[0x23] === 0x12 || memory[0x24] === 0x12) {
      return;
    }
    if (memory[0x14] < 0x91) {
      return;
    }
    memory[0x13] = (memory[0x13]+2) & 0xFF;
    // X is still the room
    this.wally42E4(memory[0x1C]);
  } // conveyor88C8

  /**
   * ★ `$7FA5`: room 16 — the belt moves: the lines `$B8` and `$B9` of the
   * bitmap rotate a pixel to the right, 32 cells from column 4 (★ the bit
   * that comes in at the left is the lowest one of the first cell).
   */
  belt7FA5() {
    var memory = this.memory;
    if (memory[0x23] === 0x12 || memory[0x24] === 0x12) {
      return;
    }
    if (memory[0x8A79] !== 0) {
      return;
    }
    for (var line = 0xB8; line <= 0xB9; line++) {
      var address = ((memory[0x548D+line] | (memory[0x556D+line] << 8))+0x20) & 0xFFFF;
      memory[0x0B] = address & 0xFF;
      memory[0x0C] = address >> 8;
      var carry = memory[address] & 0x01;
      for (var y = 0; y < 0x100; y += 8) {
        var value = memory[(address+y) & 0xFFFF];
        memory[(address+y) & 0xFFFF] = (carry << 7) | (value >> 1);
        carry = value & 0x01;
      }
    }
  } // belt7FA5

  /**
   * ★ `$85B4`: the rooms 22 and 23 — three sprites bouncing off the four
   * sides; a touch is a line.
   */
  three85B4() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      this.copies5482(0xBB, 0x00, 0x04);
      this.x = 0x04;
      return;
    }
    memory[0x2E] = 0x00;
    do {
      var n = memory[0x2E];
      if (memory[0x85A7+n] === 0x08 || memory[0x85A7+n] === 0xE8) {
        this.negate(0x85AD+n);
      }
      if (memory[0x85AA+n] === 0x30 || memory[0x85AA+n] === 0xA8) {
        this.negate(0x85B0+n);
      }
      memory[0x85AA+n] = (memory[0x85AA+n]+memory[0x85B0+n]) & 0xFF;
      memory[0x85A7+n] = (memory[0x85A7+n]+memory[0x85AD+n]) & 0xFF;
      this.position3DF6(n, memory[0x85A7+n], memory[0x85AA+n]);
      this.hit44EF(0x01, memory[0x85A7+n], memory[0x85AA+n]);
      memory[0x2E] = (memory[0x2E]+1) & 0xFF;
    } while (memory[0x2E] !== 0x03);
    var a = memory[0x85B3];
    memory[0xCFF8] = a;
    memory[0xCFF9] = a;
    memory[0xCFFA] = a;
    memory[0x85B3] = (memory[0x85B3]+1) & 0xFF;
    if (a === 0x03) {
      memory[0x85B3] = 0x00;
    }
    this.vic[0x15] |= 0x07;
  } // three85B4

  /**
   * ★ `$801C`: room 25, the moon — four sprites left and right between
   * `$32` and `$E8`; a touch is five lines. They are high above Wally
   * (`$801B` = `$30`) when the laser gun is charged (`$8A72`) and carried
   * or lying in the room, else down where he walks (`$70`).
   */
  moon801C() {
    var memory = this.memory;
    var x;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      var high = memory[0x8A72] !== 0
        && (memory[0x23] === 0x0D || memory[0x24] === 0x0D || memory[0x1A35] === 0x0D);
      memory[0x801B] = high ? 0x30 : 0x70;
      for (x = 0x0C; x !== 0; x--) {
        memory[0x8001+x] = memory[0x800D+x];
      }
      this.copies5482(0x99, 0x00, 0x02);
      this.x = 0x02;
      return;
    }
    memory[0x2E] = 0x00;
    do {
      var n = memory[0x2E];
      var y = (memory[0x8002+n]+memory[0x801B]) & 0xFF;
      var a = (memory[0x8006+n]+memory[0x800A+n]) & 0xFF;
      memory[0x8006+n] = a;
      if (a === 0x32 || a === 0xE8) {
        this.negate(0x800A+n);
      }
      this.position3DF6(n, memory[0x8006+n], y);
      this.hit44EF(0x05, memory[0x8006+n], y);
      memory[0x2E] = (memory[0x2E]+1) & 0xFF;
    } while (memory[0x2E] !== 0x04);
    memory[0x801A] ^= 0x01;
    memory[0xCFF8] = memory[0x801A];
    memory[0xCFF9] = memory[0x801A];
    memory[0xCFFA] = memory[0x801A];
    memory[0xCFFB] = memory[0x801A];
    this.vic[0x15] |= 0x0F;
  } // moon801C

  /**
   * ★ `$886D`: the rooms 26 and 27 — two sprites one above the other at
   * the column `$88`; after 100 passes (`$886C`) they come down from `$30`
   * to `$70`, two lines a pass. A touch is eight lines.
   */
  press886D() {
    var memory = this.memory;
    var y;
    var move = true;
    if (memory[0x8A75] !== 0 && memory[0x886C] === 0) {
      this.x = 0x88;
    }
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      memory[0x886B] = 0x30;
      this.copies5482(0x7F, 0x00, 0x02);
      y = 0x30;
    } else {
      if (memory[0x886C] !== 0) {
        memory[0x886C] = (memory[0x886C]-1) & 0xFF;
        return;
      }
      y = memory[0x886B];
      if (y === 0x70) {
        move = false;
      } else {
        y = (y+2) & 0xFF;
        memory[0x886B] = y;
      }
    }
    if (move) {
      this.position3DF6(0x00, 0x88, y);
      // A is the sprite's number as `$3DF6` leaves it
      memory[0xCFF8] = 0x00;
      y = (y+0x10) & 0xFF;
      this.position3DF6(0x01, 0x88, y);
    }
    this.hit44EF(0x08, 0x88, y);
    memory[0xCFF9] = 0x01;
    this.vic[0x15] |= 0x03;
  } // press886D

  /**
   * ★ `$88F4`: room 28 — four sprites falling from `$68` to `$B0`, the
   * speed of each drawn by chance (one or two) when it starts again; a
   * touch is two lines.
   */
  fire88F4() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      this.copy542D(0x72, 0x00, 0);
      memory[0xCFF8] = 0x00;
      memory[0xCFF9] = 0x00;
      memory[0xCFFA] = 0x00;
      memory[0xCFFB] = 0x00;
      this.copies5482(0x81, 0x01, 0x05);
      this.vic[0x2B] = 0x01;
      this.x = 0x06;
      return;
    }
    memory[0x2E] = 0x00;
    do {
      var n = memory[0x2E];
      var a = (memory[0x88EC+n]+memory[0x88F0+n]) & 0xFF;
      if (a >= 0xB0) {
        memory[0x88F0+n] = (this.random422D() & 0x01)+1;
        a = 0x68;
      }
      memory[0x88EC+n] = a;
      this.position3DF6(n, memory[0x88E8+n], a);
      this.hit44EF(0x02, memory[0x88E8+n], a);
      memory[0x2E] = (memory[0x2E]+1) & 0xFF;
    } while (memory[0x2E] !== 0x04);
    this.vic[0x15] |= 0x0F;
  } // fire88F4

  /**
   * ★ `$8964`: room 28 — sprite 4 at the exit; without the fire
   * extinguisher (object `$0A`) it burns and a touch is 16 lines.
   */
  guard8964() {
    var memory = this.memory;
    this.position3DF6(0x04, 0xDE, 0x98);
    this.x = 0xDE;
    memory[0xCFFC] = memory[0x8963];
    if (memory[0x23] === 0x0A || memory[0x24] === 0x0A) {
      return;
    }
    var a = memory[0x8963];
    memory[0x8963] = (memory[0x8963]+1) & 0xFF;
    if (a === 0x05) {
      memory[0x8963] = 0x01;
    }
    this.vic[0x15] |= 0x10;
    this.hit44EF(0x10, 0xDE, 0x98);
  } // guard8964

  /**
   * ★ `$8232`: room 29 — a line of the door: the lock turned (`$8A86` =
   * `$FF`, the magnet) opens it from the line `($8A74)` up to `$30`, else
   * it closes down to `$B7`. Six bytes of the line are turned over.
   */
  door8232() {
    var memory = this.memory;
    var y;
    if (memory[0x8A86] === 0x01) {
      y = memory[0x8A74];
      if (y === 0xB7) {
        return;
      }
    } else {
      if (memory[0x8A74] === 0x30) {
        return;
      }
      y = (memory[0x8A74]-1) & 0xFF;
    }
    var address = ((memory[0x548D+y] | (memory[0x556D+y] << 8))+0xB8) & 0xFFFF;
    memory[0x0B] = address & 0xFF;
    memory[0x0C] = address >> 8;
    var offsets = [0x00, 0x08, 0x18, 0x30, 0x40, 0x48];
    for (var i = 0; i < offsets.length; i++) {
      memory[(address+offsets[i]) & 0xFFFF] ^= 0x2C;
    }
    memory[0x8A74] = (memory[0x8A74]+memory[0x8A86]) & 0xFF;
  } // door8232

  /**
   * ★ `$89A6`: room 3 — two sprites that go left along the line `$80`,
   * drop to `$A8` at the column `$78` and go on to a side (`$89A4`: left
   * or right), then start again at `$B4`; a touch is a line.
   */
  pair89A6() {
    var memory = this.memory;
    if (memory[0x8A75] === 0) {
      memory[0x8A75] = 0x01;
      memory[0x89A0] = 0x88;
      memory[0x89A2] = 0x80;
      memory[0x89A1] = 0xA8;
      memory[0x89A3] = 0xA8;
      this.copies5482(0x7B, 0x00, 0x04);
      this.x = 0x04;
      return;
    }
    memory[0x2E] = 0x00;
    do {
      var n = memory[0x2E];
      if (memory[0x89A2+n] === 0x80) {
        memory[0x89A0+n] = (memory[0x89A0+n]-2) & 0xFF;
        if (memory[0x89A0+n] === 0x78) {
          memory[0x89A2+n] = 0x82;
        }
      } else if (memory[0x89A2+n] !== 0xA8) {
        memory[0x89A2+n] = (memory[0x89A2+n]+2) & 0xFF;
      } else {
        if (memory[0x89A4+n] !== 0) {
          memory[0x89A0+n] = (memory[0x89A0+n]-2) & 0xFF;
        } else {
          memory[0x89A0+n] = (memory[0x89A0+n]+2) & 0xFF;
        }
        if (memory[0x89A0+n] === (memory[0x89A4+n] !== 0 ? 0x08 : 0xE8)) {
          memory[0x89A0+n] = 0xB4;
          memory[0x89A2+n] = 0x80;
        }
      }
      this.position3DF6(n, memory[0x89A0+n], memory[0x89A2+n]);
      this.hit44EF(0x01, memory[0x89A0+n], memory[0x89A2+n]);
      memory[0x2E] = (memory[0x2E]+1) & 0xFF;
    } while (memory[0x2E] !== 0x02);
    var a = memory[0x899F];
    memory[0xCFF8] = a;
    memory[0xCFF9] = a;
    memory[0x899F] = (memory[0x899F]+1) & 0xFF;
    if (a === 0x03) {
      memory[0x899F] = 0x00;
    }
    this.vic[0x15] |= 0x03;
  } // pair89A6

  // ------------------------------------------------------------ the scripts

  /**
   * The actions 16 to 20 of a script.
   * @param {number} action - Its number.
   * @param {number} y - Y: where the script is.
   */
  actionM4(action, y) {
    switch (action) {
      case 16:
        this.scroll0FC1(y);
        break;
      case 17:
        this.scroll0FD7(y);
        break;
      case 18:
        this.ride1707(y);
        break;
      case 19:
        this.arcade8D13();
        break;
      case 20:
        this.finale10AD();
        break;
    }
  } // actionM4

  /**
   * ★ `$0FC1`: action 16, the rocket goes up — 136 steps, each moves the
   * 135 lines from line `$31` down a line up, in the three cells from
   * column 30.
   */
  scroll0FC1(y) {
    var memory = this.memory;
    memory[0x1010] = 0x88;
    memory[0x1016] = 0x87;
    memory[0x1012] = 0x31;
    memory[0x1020] = 0xF0;
    this.scroll0FEA(y);
  } // scroll0FC1

  /**
   * ★ `$0FD7`: action 17, the same at the other end of the flight — 128
   * steps of the 127 lines from line `$29` down, in the three cells from
   * column 2.
   */
  scroll0FD7(y) {
    var memory = this.memory;
    memory[0x1010] = 0x80;
    memory[0x1016] = 0x7F;
    memory[0x1012] = 0x29;
    memory[0x1020] = 0x10;
    this.scroll0FEA(y);
  } // scroll0FD7

  /**
   * ★ `$0FEA`: the strip of the picture moves — all sprites but the
   * object's off, a noise of voice 2, and every step copies each line of
   * the strip (three bytes at the column `($1020)` / 8 — ★ the operand of
   * an `ADC #`, read as a variable too) into the line above it. ★ There is
   * no delay: a step takes what the copying takes.
   * @param {number} y - Y: kept in `$1F`.
   */
  scroll0FEA(y) {
    var memory = this.memory;
    this.vic[0x15] = 0x80;
    memory[0x1F] = y;
    if (memory[0x51] === 0) {
      this.sid.push([0x0B, 0x00, 0], [0x07, 0x00, 4], [0x0D, 0x00, 4], [0x08, 0x80, 6], [0x0C, 0x9B, 6], [0x0B, 0x81, 6]);
    }
    var steps = memory[0x1010];
    do {
      if (this.onScrollStep) {
        this.onScrollStep();
      }
      memory[0x2A] = memory[0x1012];
      memory[0x33] = memory[0x1016];
      do {
        var line = memory[0x2A];
        var source = ((memory[0x548D+line] | (memory[0x556D+line] << 8))+memory[0x1020]) & 0xFFFF;
        memory[0x31] = source & 0xFF;
        memory[0x32] = source >> 8;
        line = (line-1) & 0xFF;
        var target = ((memory[0x548D+line] | (memory[0x556D+line] << 8))+memory[0x1020]) & 0xFFFF;
        memory[0x2F] = target & 0xFF;
        memory[0x30] = target >> 8;
        memory[target] = memory[source];
        memory[(target+0x08) & 0xFFFF] = memory[(source+0x08) & 0xFFFF];
        memory[(target+0x10) & 0xFFFF] = memory[(source+0x10) & 0xFFFF];
        memory[0x2A] = (memory[0x2A]+1) & 0xFF;
        memory[0x33] = (memory[0x33]-1) & 0xFF;
      } while (memory[0x33] !== 0);
      steps = (steps-1) & 0xFF;
    } while (steps !== 0);
    // ★ `$1056`: in the demo (`$51`) the original jumps from here to the
    // end of its pass (`$105F`: `JMP $51AD`) — the caller is that pass
  } // scroll0FEA

  /**
   * ★ `$1707`: action 18, the ride — Wally rises to the line `$70`, goes
   * right to the column `$E8`, and in room 13 slides down from (`$38`,
   * `$30`) 68 steps of two points across and one down, as the shape `$9B`.
   * @param {number} y - Y: kept in `$1F`.
   */
  ride1707(y) {
    var memory = this.memory, vic = this.vic;
    memory[0x1F] = y;
    memory[0x12] = 0x10;
    // X is the number of the action
    for (;;) {
      memory[0x14] = (memory[0x14]-2) & 0xFF;
      if (memory[0x14] === 0x70) {
        break;
      }
      this.wally42E4(0x12);
      this.delay4260();
    }
    for (;;) {
      memory[0x13] = (memory[0x13]+2) & 0xFF;
      if (memory[0x13] >= 0xE8) {
        break;
      }
      this.wally42E4(0x12);
      this.delay4260();
    }
    memory[0x14] = 0x30;
    memory[0x13] = 0x38;
    memory[0x1C] = 0x0D;
    this.enter458D();
    memory[0x12] = 0x9B;
    memory[0x8A88] = 0x00;
    memory[0x8A75] = 0x00;
    memory[0x8A87] = 0x30;
    this.clear4108(0x30, 0, 0);
    this.room1F18();
    for (var x = 0x44; x !== 0; x--) {
      memory[0x13] = (memory[0x13]+2) & 0xFF;
      memory[0x14] = (memory[0x14]+1) & 0xFF;
      var block = memory[0x4349];
      this.copy542D(memory[0x12], block, memory[0x12]);
      this.copy542D((memory[0x12]+1) & 0xFF, (block+1) & 0xFF, (memory[0x12]+1) & 0xFF);
      this.position3E46(0x05, memory[0x13], memory[0x14]);
      this.position3E46(0x06, memory[0x13], (memory[0x14]+0x10) & 0xFF);
      memory[0xCFFD] = memory[0x4349];
      memory[0xCFFE] = (memory[0x4349]+1) & 0xFF;
      memory[0x4349] = memory[0x4349] === 0x13 ? 0x15 : 0x13;
      vic[0x15] |= 0x60;
      this.delay4260();
    }
    memory[0x12] = 0x10;
    memory[0x13] = 0x99;
    this.wally42E4(0x00);
  } // ride1707

  // ------------------------------------------------------------ the game within the game

  /**
   * ★ `$22DC`: a shape 16 x 16 turned over in the bitmap at the point
   * (`$52`, `$53`) of the game — three bytes a line, shifted by the three
   * low bits of the column.
   * @param {number} a - A: the shape.
   * @param {number} x - X: kept in `$29`.
   * @param {number} y - Y: kept in `$2A`.
   */
  draw22DC(a, x, y) {
    var memory = this.memory;
    memory[0x28] = a;
    memory[0x29] = x;
    memory[0x2A] = y;
    var source = (0x2397+a*32) & 0xFFFF;
    var point = memory[0x52];
    memory[0x2B] = memory[0x53];
    memory[0x5A] = memory[0x3E80+point] & 0x07;
    var high = memory[0x3F83+point];
    memory[0x06] = high >> 1;
    var column = ((((memory[0x3E80+point] >> 1) | ((high & 1) << 7)) >> 2)-3) & 0xFF;
    memory[0x2C] = memory[0x56C0+column];
    memory[0x2D] = memory[0x56E8+column];
    memory[0x11] = 0x10;
    do {
      var line = memory[0x2B];
      var target = ((memory[0x548D+line] | (memory[0x556D+line] << 8))
                    +(memory[0x2C] | (memory[0x2D] << 8))) & 0xFFFF;
      memory[0x02] = target & 0xFF;
      memory[0x03] = target >> 8;
      var bits = ((memory[source] << 16) | (memory[(source+1) & 0xFFFF] << 8)) >> memory[0x5A];
      memory[0x57] = (bits >> 16) & 0xFF;
      memory[0x58] = (bits >> 8) & 0xFF;
      memory[0x59] = bits & 0xFF;
      memory[target] ^= memory[0x57];
      memory[(target+0x08) & 0xFFFF] ^= memory[0x58];
      memory[(target+0x10) & 0xFFFF] ^= memory[0x59];
      source = (source+2) & 0xFFFF;
      memory[0x2B] = (memory[0x2B]+1) & 0xFF;
      memory[0x11] = (memory[0x11]-1) & 0xFF;
    } while (memory[0x11] !== 0);
    memory[0x0B] = source & 0xFF;
    memory[0x0C] = source >> 8;
  } // draw22DC

  /** ★ `$8B06`: the rows of the 24 invaders — `$38`, `$58`, `$78`, eight times. */
  rows8B06() {
    var memory = this.memory;
    for (var x = 0; x < 24; x += 3) {
      memory[0x8AEC+x] = 0x38;
      memory[0x8AEC+x+1] = 0x58;
      memory[0x8AEC+x+2] = 0x78;
    }
  } // rows8B06

  /**
   * ★ `$8B20`: the columns of the 24 invaders — eight threes from `$0A`,
   * 24 points apart; they go right (`$8B04`) and 24 are left (`$8D12`).
   */
  columns8B20() {
    var memory = this.memory;
    var a = 0x0A;
    for (var x = 0; x < 24; x += 3) {
      memory[0x8AD3+x] = a;
      memory[0x8AD3+x+1] = a;
      memory[0x8AD3+x+2] = a;
      a = (a+0x18) & 0xFF;
    }
    memory[0x8B05] = 0x00;
    memory[0x8B04] = 0x01;
    memory[0x8D12] = 0x18;
  } // columns8B20

  /**
   * ★ `$8B4A`: the screen of a wave — the room 29 + `($8C84)`, cleared,
   * with the frame and the strip `$75A9`; Wally, the invaders that are
   * left, no explosion and no bomb.
   */
  wave8B4A() {
    var memory = this.memory;
    memory[0x1C] = (memory[0x8C84]+0x1D) & 0xFF;
    this.clear4108(memory[0x1C], 0, 0);
    this.frame5938();
    memory[0x0B] = 0xA9;
    memory[0x0C] = 0x75;
    this.print3D37(0x00, 0x0F);
    this.wally42E4(memory[0x08]);
    var x = 0;
    for (var y = 0x18; y !== 0; y--) {
      memory[0x53] = memory[0x8AEC+x];
      memory[0x52] = memory[0x8AD3+x];
      if (memory[0x52] !== 0xFE) {
        this.draw22DC(x >= memory[0x8B49] ? memory[0x8B45] : memory[0x8B46], x, y);
      }
      x++;
    }
    for (y = 0; memory[(0x8DF2+y) & 0xFFFF] !== 0xFE; y++) {
      memory[(0x8DF2+y) & 0xFFFF] = 0xFF;
    }
    memory[0x8E8B] = 0xFF;
    memory[0x8E8C] = 0xFF;
    memory[0x8E8D] = 0xFF;
  } // wave8B4A

  /**
   * ★ `$8BAF`: the next invader of the list moves (`$8B49`) — a step
   * across (`$8B04`) and, in the round after one of them came to a side,
   * two lines down (`$8A7F`). Below the line `$A0` it costs a life. Its
   * touch is two lines of the glass, and by chance (8 of 256) it drops a
   * bomb when one of the three is free. The end of the list ends the
   * round: the two shapes are changed and the direction turned.
   */
  invader8BAF() {
    var memory = this.memory;
    var x = memory[0x8B49];
    while (memory[(0x8AD3+x) & 0xFFFF] === 0xFE) {
      x = (x+1) & 0xFF;
      memory[0x8B49] = (memory[0x8B49]+1) & 0xFF;
    }
    var a = memory[(0x8AD3+x) & 0xFFFF];
    if (a === 0xFF) {
      memory[0x8B49] = 0x00;
      memory[0x8B45] = memory[0x8B46];
      a = (memory[0x8B46]+1) & 0xFF;
      if (a === memory[0x8B48]) {
        a = memory[0x8B47];
      }
      memory[0x8B46] = a;
      memory[0x8A7F] = (memory[0x8B05] << 1) & 0xFF;
      if (memory[0x8A7F] !== 0) {
        memory[0x8B05] = 0x00;
        this.negate(0x8B04);
      }
      return;
    }
    memory[0x52] = a;
    memory[0x53] = memory[0x8AEC+x];
    memory[0x8B49] = (memory[0x8B49]+1) & 0xFF;
    memory[0x54] = (memory[0x8B04]+memory[0x52]) & 0xFF;
    memory[0x8AD3+x] = memory[0x54];
    if (memory[0x54] === 0xE8 || memory[0x54] === 0x08) {
      memory[0x8B05] = 0x01;
    }
    memory[0x55] = (memory[0x8A7F]+memory[0x53]) & 0xFF;
    if (memory[0x55] >= 0xA0) {
      memory[0x8A79] = 0x01;
    }
    memory[0x8AEC+x] = memory[0x55];
    this.draw22DC(memory[0x8B45], x, this.y);
    memory[0x52] = memory[0x54];
    memory[0x53] = memory[0x55];
    this.draw22DC(memory[0x8B46], memory[0x54], memory[0x55]);
    this.hit44EF(0x02, memory[0x54], memory[0x55]);
    if (this.random422D() >= 0x08) {
      return;
    }
    this.y = 0x00;
    for (x = 0; x < 3; x++) {
      if (memory[0x8E8B+x] === 0xFF) {
        this.y = 3-x;
        memory[0x8E8B+x] = memory[0x52];
        memory[0x8E8E+x] = memory[0x53];
        memory[0x8C83] = (memory[0x8C83]+1) & 0xFF;
        if (memory[0x8C83] === 0x08) {
          memory[0x8C83] = 0x01;
        }
        memory[0x8E91+x] = memory[0x8C83];
        return;
      }
    }
  } // invader8BAF

  /** ★ `$8E70`: the sound of an explosion, voice 2. */
  sound8E70() {
    this.sid.push([0x0B, 0x00, 0], [0x07, 0x00, 4], [0x0D, 0x00, 4], [0x0C, 0x39, 6], [0x08, 0x04, 6], [0x0B, 0x81, 6]);
  } // sound8E70

  /**
   * ★ `$8E05`: the explosions (five places at `$8DF2`) go through the
   * shapes `$9F` to `$A4`, one a pass.
   */
  explosions8E05() {
    var memory = this.memory;
    for (var x = 0; memory[(0x8DF2+x) & 0xFFFF] !== 0xFE; x++) {
      var a = memory[(0x8DF2+x) & 0xFFFF];
      if (a === 0xFF) {
        continue;
      }
      memory[0x52] = a;
      memory[0x53] = memory[(0x8DF9+x) & 0xFFFF];
      a = memory[(0x8DFF+x) & 0xFFFF];
      this.draw22DC(a, x, this.y);
      a = (a+1) & 0xFF;
      if (a === 0xA5) {
        memory[(0x8DF2+x) & 0xFFFF] = 0xFF;
        continue;
      }
      memory[(0x8DFF+x) & 0xFFFF] = a;
      this.draw22DC(a, x, this.y);
    }
  } // explosions8E05

  /**
   * ★ `$8E3C`: an explosion at the point (`$52`, `$53`) in the first free
   * place, and its sound (the sound alone when no place is free).
   * @param {number} y - Y of the caller, which `$22DC` keeps.
   */
  explosion8E3C(y) {
    var memory = this.memory;
    for (var x = 0; memory[(0x8DF2+x) & 0xFFFF] !== 0xFE; x++) {
      if (memory[(0x8DF2+x) & 0xFFFF] === 0xFF) {
        memory[(0x8DF2+x) & 0xFFFF] = memory[0x52];
        memory[(0x8DF9+x) & 0xFFFF] = memory[0x53];
        memory[(0x8DFF+x) & 0xFFFF] = 0x9F;
        this.draw22DC(0x9F, x, y);
        break;
      }
    }
    this.sound8E70();
  } // explosion8E3C

  /**
   * ★ `$46A6`: the jump key in the game within the game — a shot from
   * Wally's place when none is on its way (`$8D4E`), with a sound of voice
   * 3; left and right are read all the same.
   */
  fire46A6() {
    var memory = this.memory;
    if (memory[0x8D4E] === 0xFF) {
      memory[0x8D4E] = memory[0x13];
      memory[0x8D4F] = (memory[0x14]-0x08) & 0xFF;
      this.sid.push([0x12, 0x00, 0], [0x14, 0x00, 4], [0x13, 0x07, 6], [0x0E, 0x50, 6], [0x0F, 0xC3, 6], [0x12, 0x81, 6]);
    }
    this.walk4611();
  } // fire46A6

  /**
   * ★ `$8D50`: the shot (sprite 3) — an invader within 32 points of it
   * goes up in an explosion; else the shot rises two lines, up to the line
   * `$30`. The last invader of a wave starts the next one (`$8C94`) and
   * the loop again.
   */
  shot8D50() {
    var memory = this.memory, vic = this.vic;
    if (memory[0x8D4E] === 0xFF) {
      return;
    }
    var x = 0;
    for (var y = 0x18; y !== 0; y--, x++) {
      if (memory[0x8AD3+x] === 0xFE) {
        continue;
      }
      if (((memory[0x8D4E]-memory[0x8AD3+x]-0x10) & 0xFF) < 0xE0) {
        continue;
      }
      if (((memory[0x8D4F]-memory[0x8AEC+x]-0x10) & 0xFF) < 0xE0) {
        continue;
      }
      memory[0x8D4E] = 0xFF;
      vic[0x15] &= 0xF7;
      memory[0x52] = memory[0x8AD3+x];
      memory[0x53] = memory[0x8AEC+x];
      this.draw22DC(x >= memory[0x8B49] ? memory[0x8B45] : memory[0x8B46], x, y);
      memory[0x8AD3+x] = 0xFE;
      this.explosion8E3C(y);
      this.y = y;
      memory[0x8D12] = (memory[0x8D12]-1) & 0xFF;
      if (memory[0x8D12] !== 0) {
        return;
      }
      this.next8C94();
      this.arcade = true;
      throw GameLogic.RESTART;
    }
    y = (memory[0x8D4F]-2) & 0xFF;
    this.y = y;
    if (y < 0x30) {
      memory[0x8D4E] = 0xFF;
      vic[0x15] &= 0xF7;
      return;
    }
    memory[0x8D4F] = y;
    this.position3DF6(0x03, memory[0x8D4E], y);
    memory[0xCFFB] = 0x00;
    vic[0x15] |= 0x08;
  } // shot8D50

  /** ★ `$17C0`: the picture of the life that came. */
  life17C0() {
    this.draw57B8(0x4C, ((this.memory[0x34]-1) << 1) & 0xFF, 0x02);
  } // life17C0

  /**
   * ★ `$8C94`: the next of the seven waves (`$8C84`; the shapes `$8C85`,
   * `$8C8D`). After the seventh a life comes, up to three, and the first
   * wave is on again.
   */
  next8C94() {
    var memory = this.memory;
    var x = memory[0x8C84];
    if (memory[(0x8C85+x) & 0xFFFF] === 0xFF) {
      if (memory[0x34] !== 0x03) {
        memory[0x34] = (memory[0x34]+1) & 0xFF;
        this.life17C0();
      }
      x = 0;
    }
    memory[0x8B45] = memory[(0x8C85+x) & 0xFFFF];
    memory[0x8B47] = memory[(0x8C85+x) & 0xFFFF];
    memory[0x8B46] = (memory[(0x8C85+x) & 0xFFFF]+1) & 0xFF;
    memory[0x8B48] = memory[(0x8C8D+x) & 0xFFFF];
    memory[0x8C84] = (x+1) & 0xFF;
    this.columns8B20();
    this.rows8B06();
    this.wave8B4A();
  } // next8C94

  /**
   * ★ `$8E94`: the three bombs (the sprites 0 to 2) fall two lines a pass;
   * a touch is two lines of the glass, and at the line `$A8` a bomb goes
   * up in an explosion.
   */
  bombs8E94() {
    var memory = this.memory, vic = this.vic;
    for (var n = 0; n < 3; n++) {
      if (memory[0x8E8B+n] === 0xFF) {
        continue;
      }
      memory[0x52] = memory[0x8E8B+n];
      var y = (memory[0x8E8E+n]+2) & 0xFF;
      memory[0x53] = y;
      memory[0x8E8E+n] = y;
      if (y >= 0xA8) {
        memory[0x8E8B+n] = 0xFF;
        this.explosion8E3C(this.y);
        vic[0x15] &= ~(1 << n) & 0xFF;
        continue;
      }
      memory[0xCFF8+n] = memory[0x8E91+n];
      this.position3DF6(n, memory[0x52], y);
      this.hit44EF(0x02, memory[0x52], y);
      vic[0x15] |= 1 << n;
    }
  } // bombs8E94

  /**
   * ★ `$8CEF`: Wally at the left side leaves the game within the game —
   * room 21 at (`$D0`, `$98`) and the main loop.
   */
  leave8CEF() {
    var memory = this.memory;
    if (((memory[0x13]-0x09) & 0xFF) < 0xFE) {
      return;
    }
    memory[0x1C] = 0x15;
    memory[0x13] = 0xD0;
    memory[0x14] = 0x98;
    this.entry4558();
    memory[0x56] = 0x00;
    this.arcade = false;
    throw GameLogic.RESTART;
  } // leave8CEF

  /**
   * ★ `$8D13`: action 19, into the game within the game — the eight shapes
   * of the bombs, Wally at (`$10`, `$98`), the wave that is on, and its
   * loop `$8CCE`.
   */
  arcade8D13() {
    var memory = this.memory, vic = this.vic;
    this.copies5482(0xBF, 0x00, 0x08);
    vic[0x28] = 0x0A;
    vic[0x29] = 0x03;
    vic[0x27] = 0x09;
    memory[0x13] = 0x10;
    memory[0x14] = 0x98;
    this.enter458D();
    this.columns8B20();
    this.rows8B06();
    this.wave8B4A();
    memory[0x56] = 0x01;
    memory[0x8D4E] = 0xFF;
    this.arcade = true;
    throw GameLogic.RESTART;
  } // arcade8D13

  /**
   * ★ `$447B`: a life was lost in the game within the game — its invaders
   * go back up, the screen is drawn again and its loop goes on.
   */
  arcade447B() {
    this.rows8B06();
    this.wave8B4A();
    this.arcade = true;
    throw GameLogic.RESTART;
  } // arcade447B

  /**
   * ★ `$8CCE`: a pass of the loop of the game within the game — Wally, the
   * steps, three invaders, the explosions, the way out, the shot, the
   * bombs and the loss of a life. ★ No delay.
   */
  pass8CCE() {
    try {
      this.wally45B6();
      this.steps4289();
      this.invader8BAF();
      this.invader8BAF();
      this.invader8BAF();
      this.explosions8E05();
      this.leave8CEF();
      this.shot8D50();
      this.bombs8E94();
      this.life4396();
    } catch (restart) {
      if (restart !== GameLogic.RESTART) {
        throw restart;
      }
    }
  } // pass8CCE

  // ------------------------------------------------------------ the end

  /**
   * ★ `$589C`: a character 8 x 16 — a character of the set `$5AAE` with
   * every line twice, four columns in, in the colours `($0F)`.
   * @param {number} a - A: the character.
   * @param {number} x - X: the column.
   * @param {number} y - Y: the row.
   */
  char589C(a, x, y) {
    var memory = this.memory;
    memory[0x0A] = a;
    memory[0x09] = y;
    memory[0x08] = x;
    var column = (x+0x04) & 0xFF;
    var source = (0x5AAE+a*8) & 0xFFFF;
    memory[0x02] = source & 0xFF;
    memory[0x03] = source >> 8;
    var colours = ((memory[0x5710+y] | (memory[0x5729+y] << 8))+column) & 0xFFFF;
    memory[colours] = memory[0x0F];
    memory[(colours+0x28) & 0xFFFF] = memory[0x0F];
    memory[0x07] = y;
    memory[0x06] = column;
    var target = ((memory[0x5677+y] | (memory[0x56A7+y] << 8))
                  +(memory[0x56C0+column] | (memory[0x56E8+column] << 8))) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      var at = (target+(line < 4 ? 0 : 0x138)+2*line) & 0xFFFF;
      memory[at] = memory[(source+line) & 0xFFFF];
      memory[(at+1) & 0xFFFF] = memory[(source+line) & 0xFFFF];
    }
    target = (target+0x140) & 0xFFFF;
    memory[0x04] = target & 0xFF;
    memory[0x05] = target >> 8;
  } // char589C

  /**
   * ★ `$3DB5`: prints the string `($0B)` in the characters 8 x 16. Codes:
   * `$FF` the end, `$FE c` the colours, any other from `$80` up is
   * followed by a move across and down.
   * @param {number} x - X: the column.
   * @param {number} y - Y: the row.
   */
  print3DB5(x, y) {
    var memory = this.memory;
    memory[0x08] = x;
    memory[0x09] = y;
    for (;;) {
      var a = this.next3DAA();
      if ((a & 0x80) === 0) {
        this.char589C(a, memory[0x08], memory[0x09]);
        memory[0x08] = (memory[0x08]+1) & 0xFF;
      } else if (a === 0xFF) {
        return;
      } else if (a === 0xFE) {
        memory[0x0F] = this.next3DAA();
      } else {
        memory[0x08] = (this.next3DAA()+memory[0x08]) & 0xFF;
        memory[0x09] = (this.next3DAA()+memory[0x09]) & 0xFF;
      }
    }
  } // print3DB5

  /**
   * ★ `$51D0`, its first half: the original waits for all keys up, then a
   * delay, and for a key.
   */
  keyWait51D0() {
    if (this.onKeyWait) {
      this.onKeyWait();
    }
    this.delay4260();
  } // keyWait51D0

  /**
   * ★ `$51DF`-`$51FC`, the second half: the key is found — its row and its
   * column are kept (`$37`, `$36`) and a delay follows. ? The key is always
   * the space bar's (row 7, column 4): the remake's own controls say when.
   * @returns {number} A: the column byte.
   */
  keyFound51F7() {
    var memory = this.memory;
    memory[0x37] = 0x7F;
    memory[0x36] = 0xEF;
    this.delay4260();
    return 0xEF;
  } // keyFound51F7

  /**
   * ★ `$4A90`: no life is left — `YOU DIPSTICK! …` and a key; then the
   * steps and the percentage (`$4ABD`).
   */
  end4A90() {
    var memory = this.memory;
    // A is the number of lives: nought
    this.clear4168(0x00, 0, 0);
    memory[0x0B] = 0x75;
    memory[0x0C] = 0x49;
    this.print3DB5(0x00, 0x00);
    this.won = false;
    this.end = 'text';
    this.keyWait51D0();
  } // end4A90

  /**
   * ★ `$4AA8`: Wally is awake — the text `$48B9` and a key; then the steps
   * and the percentage.
   */
  end4AA8() {
    var memory = this.memory;
    // A is the count of the items of the finale
    this.clear4168(0x0A, 0, 0);
    memory[0x0B] = 0xB9;
    memory[0x0C] = 0x48;
    this.print3DB5(0x00, 0x00);
    this.won = true;
    this.end = 'text';
    this.keyWait51D0();
    throw GameLogic.RESTART;
  } // end4AA8

  /**
   * ★ `$4BC4`: the percentage, in BCD — the worth (`$4BEA`) of every
   * object that was carried (`$4C0A`, 32 of them) and one for every room
   * visited (`$4C2A`, 30).
   * @returns {number} A.
   */
  percent4BC4() {
    var memory = this.memory;
    var add = function(a, b) {
      var low = (a & 0x0F)+(b & 0x0F);
      var high = (a >> 4)+(b >> 4);
      if (low > 9) {
        low += 6;
        high++;
      }
      if (high > 9) {
        high += 6;
      }
      return ((high << 4) | (low & 0x0F)) & 0xFF;
    };
    memory[0x3A] = 0x00;
    var x;
    for (x = 0; x < 0x20; x++) {
      if (memory[0x4C0A+x] !== 0) {
        memory[0x3A] = add(memory[0x4BEA+x], memory[0x3A]);
      }
    }
    var a = memory[0x3A];
    for (; x < 0x3E; x++) {
      a = add(a, memory[0x4C0A+x]);
    }
    return a;
  } // percent4BC4

  /**
   * ★ `$4C4E`: the count of steps (`$4C48`, eight BCD digits without the
   * leading noughts) and the percentage — the sum `$4BC4` and one more for
   * the finale (`$4C4C`); `$99` is printed as 100.
   */
  stats4C4E() {
    var memory = this.memory;
    memory[0x3C] = 0x04;
    memory[0x3B] = 0x08;
    memory[0x0F] = 0x70;
    var steps = 0;
    do {
      memory[0x3C] = (memory[0x3C]-1) & 0xFF;
      var value = memory[0x4C48+memory[0x3C]];
      steps = steps*100+(value >> 4)*10+(value & 0x0F);
      var digits = [value >> 4, value & 0x0F];
      for (var i = 0; i < 2; i++) {
        if (digits[i] !== 0 || memory[0x4C4D] !== 0) {
          this.char589C(digits[i]+0x30, memory[0x3B], 0x07);
          memory[0x4C4D] = 0x01;
        }
        memory[0x3B] = (memory[0x3B]+1) & 0xFF;
      }
    } while (memory[0x3C] !== 0);
    memory[0x4C4D] = 0x00;
    var a = (this.percent4BC4()+memory[0x4C4C]) & 0xFF;
    memory[0x0F] = 0x10;
    if (a === 0x99) {
      this.char589C(0x31, 0x0E, 0x10);
      this.char589C(0x30, 0x0F, 0x10);
      this.char589C(0x30, 0x10, 0x10);
      this.result = {percent: 100, steps: steps};
    } else {
      memory[0x4C4C] = a;
      this.char589C((a >> 4)+0x30, 0x0E, 0x10);
      this.char589C((a & 0x0F)+0x30, 0x0F, 0x10);
      this.result = {percent: (a >> 4)*10+(a & 0x0F), steps: steps};
    }
    memory[0x4C4C] = 0x00;
  } // stats4C4E

  /**
   * The key the screens of the end wait for (`$51D0`): after the text the
   * steps and the percentage (`$4ABD`), after them the game is over —
   * ★ the original goes to its title (`$506B`).
   */
  endKey() {
    var memory = this.memory;
    if (this.end === 'text') {
      var a = this.keyFound51F7();
      this.clear4168(a, 0, 0);
      memory[0x0B] = 0x47;
      memory[0x0C] = 0x4A;
      this.print3DB5(0x08, 0x02);
      this.stats4C4E();
      this.end = 'stats';
      this.keyWait51D0();
    } else if (this.end === 'stats') {
      this.keyFound51F7();
      this.end = 'title';
      this.gameOver = true;
    }
  } // endKey

  // ------------------------------------------------------------ the finale

  /**
   * ★ `$10AD`: action 20, the finale — the room is cleared, the picture
   * `$5A48` put at (18, 22) and ten items fly: 184 steps, in each of them
   * every item wipes its last picture and draws the next (a list of
   * triples character, column, row; the codes `$FE`, `$FD` and `$FB` stand
   * for three characters side by side). An item at its end (`$FF`) starts
   * again with a colour drawn by chance and the sound of an explosion.
   * Then the screens of the end. ★ There is no delay: a step takes what
   * its ten items take.
   */
  finale10AD() {
    var memory = this.memory;
    var self = this;
    memory[0x4C4C] = 0x01;
    this.clear4108(0x01, 0, 0);
    memory[0x0B] = 0x48;
    memory[0x0C] = 0x5A;
    this.print3D37(0x12, 0x16);
    memory[0x3D] = 0xB8;
    // a triple of the item's list: {code, x, y}; `$3E` moves on by three
    var triple = function() {
      var list = memory[0x3F] | (memory[0x40] << 8);
      var y = memory[0x3E];
      memory[0x0A] = memory[(list+y) & 0xFFFF];
      var x = (memory[(list+((y+1) & 0xFF)) & 0xFFFF]+0x06) & 0xFF;
      var row = memory[(list+((y+2) & 0xFF)) & 0xFFFF];
      memory[0x3E] = (y+3) & 0xFF;
      return {code: memory[0x0A], x: x, y: row};
    };
    // ★ `$1178`, `$1187`, `$1192` and the character after them
    var draw = function(item) {
      var a = item.code, x = item.x;
      if (a === 0xFE) {
        self.char5834(0x10, x, item.y);
        self.char5834(0x11, (x+1) & 0xFF, item.y);
        x = (x+2) & 0xFF;
        a = 0x12;
      } else if (a === 0xFD) {
        self.char5834(0x00, x, item.y);
        self.char5834(0x00, (x+1) & 0xFF, item.y);
        x = (x+2) & 0xFF;
        a = 0x00;
      } else if (a === 0xFB) {
        self.char5834(0x13, x, item.y);
        self.char5834(0x14, (x+1) & 0xFF, item.y);
        x = (x+2) & 0xFF;
        a = 0x15;
      }
      self.char5834(a, x, item.y);
    };
    do {
      if (this.onFinaleStep) {
        this.onFinaleStep();
      }
      memory[0x2E] = 0x00;
      do {
        var n = memory[0x2E];
        memory[0x0F] = memory[0x11A1+n];
        memory[0x3F] = memory[0x11B5+n];
        memory[0x40] = memory[0x11BF+n];
        memory[0x3E] = memory[0x11AB+n];
        var item = triple();
        if (item.code === 0xFF) {
          this.sound8E70();
          memory[0x3E] = 0x00;
          memory[0x11A1+n] = this.random422D() & 0xF0;
        } else {
          draw(item);
          draw(triple());
        }
        memory[0x11AB+n] = memory[0x3E];
        memory[0x2E] = (memory[0x2E]+1) & 0xFF;
      } while (memory[0x2E] !== 0x0A);
      memory[0x3D] = (memory[0x3D]-1) & 0xFF;
    } while (memory[0x3D] !== 0);
    this.end4AA8();
  } // finale10AD

  // ------------------------------------------------------------ the demo

  /** ★ `$4274`: the delay of the demo's loop, 39 600 cycles (`$4260`: 23 000) */
  delay4274() {
    if (this.onDelay) {
      this.onDelay();
    }
  } // delay4274

  /**
   * ★ `$50B3`: the original's demo starts — its title comes here when its
   * wait is over with no key (`$509B`: 200 times two delays). The border
   * and the colours black, the strip of the panel with the lives and the
   * empty glass, and two flags: `($51)` = 1, with which the sounds of the
   * game stay silent (the title's tune plays on) and the steps do not fill
   * the glass, and `($8A79)` = 1, with which no touch of an enemy counts.
   * Then the first part of the script. ★ The game's state is not set: the
   * demo runs over the memory as it is.
   */
  demo50B3() {
    var memory = this.memory;
    this.demo = true;
    this.demoOver = false;
    this.arcade = false;
    this.end = null;
    this.gameOver = false;
    // ★ `$5076`: the title before it has the sprites off
    this.vic[0x15] = 0x00;
    this.vic[0x20] = 0x00;
    memory[0x5D] = 0x00;
    this.fill41C1();
    memory[0x24] = 0x01;
    memory[0x23] = 0x00;
    memory[0x0B] = 0x29;
    memory[0x0C] = 0x48;
    this.print3D37(1, 0);
    this.lives8ABB();
    this.glassEmpty192C();
    memory[0x8A79] = 0x01;
    memory[0x51] = 0x01;
    memory[0x44] = 0xFF;
    this.part5106();
    this.roomRoutine7E93();
    this.delay4274();
  } // demo50B3

  /** ★ `$41C1`: the whole matrix in the colour `($5D)`. */
  fill41C1() {
    var memory = this.memory;
    memory.fill(memory[0x5D], 0xCC00, 0xCFE8);
    memory[0x25] = 0xE8;
    memory[0x26] = 0xCF;
    memory[0x10] = 0xCF;
  } // fill41C1

  /**
   * ★ `$5106`: the next part of the demo's script (`$44` counts them, the
   * addresses are the tables `$5057` / `$5061`) — the room, where Wally
   * is, and from its fourth byte on a byte a pass.
   */
  part5106() {
    var memory = this.memory;
    memory[0x44] = (memory[0x44]+1) & 0xFF;
    var x = memory[0x44];
    memory[0x41] = memory[0x5057+x];
    memory[0x42] = memory[0x5061+x];
    var script = memory[0x41] | (memory[0x42] << 8);
    memory[0x1C] = memory[script];
    memory[0x13] = memory[(script+1) & 0xFFFF];
    memory[0x14] = memory[(script+2) & 0xFFFF];
    memory[0x43] = 0x03;
    this.enter458D();
    this.entry4558();
  } // part5106

  /**
   * ★ `$50E4`: a pass of the demo's loop — a byte of the script `($41)`,
   * `$43` on: `0` a step left, `1` a step right, `$FE` and `$FD` the
   * flight of the rocket, anything else a jump; `$FF` ends the part (the
   * byte after it is skipped) and `$FF $FF` the demo. ★ A fall and a jump
   * under way take no byte, and the pass a jump ends in skips one. The
   * point asked for a floor is eight right of Wally (the game: seven).
   * Then the routine of the room and the delay `$4274` — no steps, no
   * loss of a life, no food, no scripts of the rooms.
   */
  pass50E4() {
    var memory = this.memory;
    var script = memory[0x41] | (memory[0x42] << 8);
    var y = memory[0x43];
    var a = memory[(script+y) & 0xFFFF];
    y = (y+1) & 0xFF;
    if (a === 0xFF) {
      a = memory[(script+y) & 0xFFFF];
      if (a === 0xFF) {
        // ★ `$5103`: `JMP $5076`, the title
        this.demoOver = true;
        return;
      }
      this.part5106();
    } else {
      var x = (memory[0x13]+0x08) & 0xFF;
      var line = (memory[0x14]+0x1F) & 0xFF;
      memory[0x1A] = this.colour4512(x, line);
      memory[0x1B] = this.colour4512(x, (line+1) & 0xFF);
      if (memory[0x8A7C] === 0 && memory[0x1B] !== 0x30 && memory[0x1B] !== 0xA0) {
        memory[0x8A7D] = 0x01;
      }
      if (memory[0x8A7D] !== 0) {
        this.fall4669(x);
      } else if (memory[0x8A7C] !== 0) {
        this.jump46EF();
        if (memory[0x8A7C] === 0) {
          memory[0x43] = (memory[0x43]+1) & 0xFF;
        }
      } else {
        memory[0x43] = y;
        if (a === 0x00) {
          memory[0x8A7B] = 0xFF;
          this.step47CA(x);
        } else if (a === 0x01) {
          memory[0x8A7B] = 0x01;
          this.step47CA(x);
        } else if (a === 0xFE) {
          this.scroll0FC1(y);
        } else if (a === 0xFD) {
          this.scroll0FD7(y);
        } else {
          this.jump46DC();
        }
      }
    }
    this.roomRoutine7E93();
    this.delay4274();
  } // pass50E4

  // ------------------------------------------------------------ the loops

  /**
   * A pass of the loop that runs — `$4B3E`, `$8CCE` of the game within
   * the game, or `$50E4` of the demo. Nothing happens once the game has
   * come to its end ({@link GameRules#endKey} goes on from there) or the
   * demo's script is over.
   */
  pass() {
    if (this.end || this.demoOver) {
      return;
    }
    if (this.demo) {
      this.pass50E4();
    } else if (this.arcade) {
      this.pass8CCE();
    } else {
      this.pass4B3E();
    }
  } // pass

  /**
   * The start of a game ({@link RoomRenderer#start4B09}).
   */
  start4B09(room, x, y, prepare) {
    this.arcade = false;
    this.end = null;
    this.won = false;
    this.result = null;
    this.gameOver = false;
    this.demo = false;
    this.demoOver = false;
    super.start4B09(room, x, y, prepare);
  } // start4B09

} // GameRules

/**
 * ★ What the original takes where it has no delay `$4260`, measured in
 * cycles of the processor (tools/c64/tracerules.py; tools/c64/matchrules.mjs
 * holds the numbers against the records): a line of the rocket's strip, a
 * step of the finale and a pass of the loop of the game within the game.
 * PAL: 985 248 cycles a second.
 */
GameRules.SCROLL_STEP_CYCLES = 13069;
GameRules.FINALE_STEP_CYCLES = 99892;
GameRules.ARCADE_PASS_CYCLES = 21877;
GameRules.CYCLES_PER_MS = 985.248;

if (typeof self !== 'undefined') { self.GameRules = GameRules; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameRules; }
