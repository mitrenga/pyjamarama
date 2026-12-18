// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) loaded before it
// begin code

/**
 * The game of the Commodore 64 original over the original's memory: the
 * main loop `$4B3E` — Wally, the steps, the loss of a life, the scripts of
 * the rooms.
 *
 * **The style is the original's code over its memory, the screen included**
 * (the operator, 2026-12-13; ZADANI chap. 10/2). Every method is one routine
 * of the original, named by its address; the variables are the original's
 * bytes at the original's addresses, the zero page with them, and ★ the
 * movement reads the colours of the screen matrix (`$4512`), which the
 * screen routines of {@link RoomRenderer} write. ★ Wally is two hardware
 * sprites: what moves him are the registers of the VIC-II (`vic`), the
 * pointers of the sprites at `$CFF8` and the shapes in their blocks.
 *
 * **C64-M3: the game without the enemies.** A pass of the main loop here is
 *
 * | `$45B6` | Wally: the floor under him, the controls, walking, a jump, a fall |
 * | `$4289` | the counter of steps, the glass of milk filling with them |
 * | `$4396` | the loss of a life |
 * | `$0EA6` | the next exchange of objects is unlocked when Wally walks away |
 * | `$4CEB` | the room visited and the objects carried are noted |
 * | `$1062` | the script of the room: conditions and actions |
 * | `$4260` | the delay |
 *
 * The rest of the game comes with C64-M4 and C64-M5: the routine of the
 * room `$7E93` (the enemies and the devices), the food `$87B4`, the actions
 * 16-20 of the scripts (the rocket, the bannister, the game within the
 * game, the finale) and the screens of the end of a game `$4A90`. They are
 * empty here, which is the original with an `RTS` at `$7E93` and at `$87B4`
 * — what tools/c64/matchphysics.mjs measures.
 *
 * ★ The original starts its loop again from inside a routine (`LDX #$80` /
 * `TXS` / `JMP $4B3E` after a life is lost and after the guard of an exit);
 * the methods here throw {@link GameLogic.RESTART} there and
 * {@link GameLogic#pass4B3E} catches it.
 *
 * What the original does with the machine is handed out:
 *
 * - **the controls** — `controls` {left, right, jump} in the place of the
 *   keyboard of the CIA and the joystick (`$4235`-`$423B`)
 * - **chance** — `random()` gives the byte the original reads from the
 *   raster line `$D012` (`$422D`); ? the remake's own seeded generator
 *   (ZADANI chap. 10/4), the tools feed it the original's bytes
 * - **time** — `onDelay()` is called where the original calls its delay
 *   `$4260`; a blocking sequence calls it many times in one pass
 * - **sound** — every write to a register of the SID goes to `sid` in its
 *   order, `[register, byte, cycles]`: ★ an effect is six or seven writes
 *   of one voice in a row, and `cycles` is the time since the write before
 *   it in the same effect (0 for the first one) — constants of the
 *   original's code, held by tools/c64/matchsound.mjs (C64-M6). The chip
 *   plays on by itself: the sound does not hold the loop
 *
 * ? The two bytes `$0D` and `$0E` are where the original's routines keep
 * the registers X and Y; the delay `$4260` puts there whatever the
 * registers hold, which the conversion does not follow. Nothing reads them
 * before writing them.
 *
 * tools/c64/matchphysics.mjs holds every pass against the original run in
 * a simulator: the whole memory, the registers of the VIC-II, and the
 * delays, the writes to the SID and the bytes of chance in their order.
 */
class GameLogic extends RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    this.controls = {left: false, right: false, jump: false};
    this.random = function() { return 0; };
    this.onDelay = null;
    // ★ `$4420`: the last life is gone (`JMP $4A90`)
    this.gameOver = false;
    // ★ the registers X and Y where a routine leaves them for the next one
    // to keep (`$42E4` keeps X in `$27`, `$22DC` keeps Y in `$2A`)
    this.x = 0;
    this.y = 0;
  } // constructor

  // ------------------------------------------------------------ the machine

  /** ★ `$4260`: the delay, 23 000 cycles */
  delay4260() {
    if (this.onDelay) {
      this.onDelay();
    }
  } // delay4260

  /**
   * ★ `$422D`: chance — the raster line EOR `$15`, which counts the calls.
   * @returns {number} A.
   */
  random422D() {
    var memory = this.memory;
    var a = (this.random() ^ memory[0x15]) & 0xFF;
    memory[0x15] = (memory[0x15]+1) & 0xFF;
    return a;
  } // random422D

  /**
   * `$7E93`: the routine of the room (`$7EA4` / `$7EC9`) — the enemies and
   * the devices of the rooms. Empty here (C64-M5).
   */
  roomRoutine7E93() {
  } // roomRoutine7E93

  /**
   * `$87B4`: the food. Empty here (C64-M4).
   */
  food87B4() {
  } // food87B4

  /**
   * An action 16-20 of a script (16 and 17 the rocket, 18 the bannister,
   * 19 the game within the game, 20 the finale). Empty here (C64-M4).
   * @param {number} action - Its number.
   * @param {number} y - Y: where the script is.
   */
  actionM4(action, y) {
  } // actionM4

  /**
   * `$46A6`: the jump key in the game within the game (`$56`). C64-M4.
   */
  fire46A6() {
    throw new Error('GameLogic: $46A6 belongs to the game within the game (C64-M4)');
  } // fire46A6

  /**
   * `$447B`: back into the game within the game after a life is lost
   * (rooms from 30 up). C64-M4.
   */
  arcade447B() {
    throw new Error('GameLogic: $447B belongs to the game within the game (C64-M4)');
  } // arcade447B

  /**
   * ★ `$4A90`: no life is left. C64-M4 has the original's screens of the
   * end; here the game is just over.
   */
  end4A90() {
    this.gameOver = true;
  } // end4A90

  // ------------------------------------------------------------ Wally

  /**
   * ★ `$4512`: the colours of the cell at a point of the game — the column
   * out of the sprite's column (`$3E80`, `$3F83`: the nine bits, a quarter
   * of them less 3), the row is Y / 8.
   * @param {number} x - X.
   * @param {number} y - Y.
   * @returns {number} A.
   */
  colour4512(x, y) {
    var memory = this.memory;
    memory[0x18] = x;
    memory[0x19] = y;
    var row = y >> 3;
    var high = memory[0x3F83+x];
    memory[0x06] = high >> 1;
    var column = ((((memory[0x3E80+x] >> 1) | ((high & 1) << 7)) >> 2)-3) & 0xFF;
    memory[0x16] = memory[0x5710+row];
    memory[0x17] = memory[0x5729+row];
    return memory[((memory[0x16] | (memory[0x17] << 8))+column) & 0xFFFF];
  } // colour4512

  /**
   * ★ `$453F`: sets the colours `($0F)` of the cell in column X of row Y.
   * @param {number} a - A: kept in `$18`.
   * @param {number} x - X: the column.
   * @param {number} y - Y: the row.
   */
  colour453F(a, x, y) {
    var memory = this.memory;
    memory[0x18] = a;
    memory[0x19] = y;
    memory[0x16] = memory[0x5710+y];
    memory[0x17] = memory[0x5729+y];
    memory[((memory[0x16] | (memory[0x17] << 8))+x) & 0xFFFF] = memory[0x0F];
  } // colour453F

  /**
   * ★ `$45B6`: Wally. The colours of the two cells under his feet (`$1A`,
   * `$1B`; `$30` and `$A0` are a floor), then a jump under way, a fall, the
   * jump key and the keys left and right.
   */
  wally45B6() {
    var memory = this.memory;
    var x = (memory[0x13]+0x07) & 0xFF;
    var y = (memory[0x14]+0x1F) & 0xFF;
    memory[0x1A] = this.colour4512(x, y);
    memory[0x1B] = this.colour4512(x, (y+1) & 0xFF);
    if (memory[0x8A7C] !== 0) {
      this.jump46EF();
      return;
    }
    if (memory[0x8A7D] === 0) {
      if (memory[0x1B] === 0x30 || memory[0x1B] === 0xA0) {
        // ★ `$45EF`: the jump key comes first; left and right are not read
        // in a pass it is down in
        if (this.controls.jump) {
          this.jumpKey46A2();
        } else {
          this.walk4611();
        }
        return;
      }
      memory[0x8A7D] = 0x01;
    }
    this.fall4669(x);
  } // wally45B6

  /**
   * ★ `$4669`: a fall — four lines a pass, until a floor at a whole row.
   * @param {number} x - X: goes on to `$42E4`.
   */
  fall4669(x) {
    var memory = this.memory;
    if ((memory[0x1B] === 0xA0 || memory[0x1B] === 0x30) && (memory[0x14] & 0x07) === 0) {
      memory[0x8A7D] = 0x00;
      return;
    }
    memory[0x14] = (memory[0x14]+0x04) & 0xFF;
    this.wally42E4(x);
  } // fall4669

  /**
   * ★ `$4611`: the keys right and left (right comes first).
   */
  walk4611() {
    var memory = this.memory;
    memory[0x8A7B] = 0x00;
    if (this.controls.right) {
      memory[0x8A7B] = 0x01;
      memory[0x45B5] = 0x01;
      this.step47CA();
    } else if (this.controls.left) {
      memory[0x8A7B] = 0xFF;
      memory[0x45B5] = 0xFF;
      this.step47CA();
    }
  } // walk4611

  /**
   * ★ `$46A2`: the jump key — a jump starts in the direction Wally walked
   * in the pass before (`$8A7B`), or the one he faces (`$45B5`).
   */
  jumpKey46A2() {
    var memory = this.memory;
    if (memory[0x56] !== 0) {
      this.fire46A6();
      return;
    }
    this.jump46DC();
  } // jumpKey46A2

  /**
   * ★ `$46DC`: a jump starts — in the direction of the last step
   * (`$8A7B`), or the one Wally faces (`$45B5`).
   */
  jump46DC() {
    var memory = this.memory;
    if (memory[0x8A7B] === 0) {
      memory[0x8A7B] = memory[0x45B5];
    }
    memory[0x8A7C] = memory[0x8A7B];
    memory[0x8A7E] = 0x00;
    this.jump46EF();
  } // jump46DC

  /**
   * ★ `$46EF` / `$474B`: a pass of a jump — twelve passes by the table
   * `$468A` (six up, six down; `$4696` is the phase). On the way down a
   * floor at a whole row holds him where he is.
   */
  jump46EF() {
    var memory = this.memory;
    var right = memory[0x8A7B] === 0x01;
    memory[0x8A81] = 0x00;
    var x = memory[0x8A7E];
    if ((memory[0x468A+x] & 0x80) !== 0
        || !((memory[0x1B] === 0xA0 || memory[0x1B] === 0x30) && (memory[0x14] & 0x07) === 0)) {
      memory[0x14] = (memory[0x14]+memory[0x468A+x]) & 0xFF;
      var a;
      if (right) {
        a = (memory[0x13]+0x02) & 0xFF;
        memory[0x13] = a < 0xE9 ? a : 0xE9;
      } else {
        a = (memory[0x13]-0x02) & 0xFF;
        memory[0x13] = a >= 0x07 ? a : 0x07;
      }
    }
    memory[0x12] = (memory[0x4696+x]+(right ? 0x30 : 0x20)) & 0xFF;
    this.wally42E4(x);
    memory[0x8A7E] = (memory[0x8A7E]+1) & 0xFF;
    if (memory[0x8A7E] === 0x0C) {
      memory[0x8A7B] = 0x00;
      memory[0x8A7C] = 0x00;
      this.stepSound42C5();
    }
  } // jump46EF

  /**
   * ★ `$4789`: the blinking — `$4788` counts down while Wally walks; at
   * nought his eyes are shut as he stands (`$8A81`), and at the phase `$0C`
   * / `$1C` the next count is drawn by chance.
   * @param {number} a - A: the phase `$12`.
   */
  blink4789(a) {
    var memory = this.memory;
    if (memory[0x4788] !== 0) {
      memory[0x4788] = (memory[0x4788]-1) & 0xFF;
    } else if (a === 0x00 || a === 0x10) {
      memory[0x8A81] = 0x01;
    } else if (a === 0x0C || a === 0x1C) {
      memory[0x8A81] = 0x00;
      memory[0x4788] = this.random422D() & 0x1F;
    }
  } // blink4789

  /**
   * ★ `$47CA`: a step left or right — two points, the phase two on (0-14
   * left, 16-30 right).
   * @param {number} [x] - X: the point the caller asked `$4512` about (the
   *        game's `$45B6`, seven points right of Wally, when left out).
   */
  step47CA(x) {
    var memory = this.memory;
    // X is still the point `$4512` asked about
    if (x === undefined) {
      x = (memory[0x13]+0x07) & 0xFF;
    }
    var a = memory[0x12];
    this.blink4789(a);
    if (memory[0x8A7B] === 0x01) {
      if (a < 0x10) {
        memory[0x8A81] = 0x00;
        a = 0x10;
      } else {
        a = (a+0x02) & 0xFF;
        if (a >= 0x20) {
          memory[0x8A81] = 0x00;
          a = 0x10;
        }
      }
      memory[0x12] = a;
      a = (memory[0x13]+0x02) & 0xFF;
      memory[0x13] = a < 0xE9 ? a : 0xE9;
    } else {
      a = (a+0x02) & 0xFF;
      if (a >= 0x10) {
        memory[0x8A81] = 0x00;
        a = 0x00;
      }
      memory[0x12] = a;
      a = (memory[0x13]-0x02) & 0xFF;
      memory[0x13] = a >= 0x07 ? a : 0x07;
    }
    this.wally42E4(x);
  } // step47CA

  // ------------------------------------------------------------ the steps

  /**
   * ★ `$4289`: the counter of steps — a step is the pass Wally's phase
   * comes to a multiple of eight in (`$4288` holds it for the passes he
   * stands there): the four BCD bytes at `$4C48`, the glass `$51B7` and the
   * sound of a step.
   */
  steps4289() {
    var memory = this.memory;
    if ((memory[0x12] & 0xE7) !== 0) {
      memory[0x4288] = 0x00;
      return;
    }
    if (memory[0x4288] !== 0) {
      return;
    }
    memory[0x4288] = 0x01;
    var carry = 1;
    for (var i = 0; i < 4; i++) {
      var low = (memory[0x4C48+i] & 0x0F)+carry;
      var high = memory[0x4C48+i] >> 4;
      if (low > 9) {
        low -= 10;
        high++;
      }
      carry = 0;
      if (high > 9) {
        high -= 10;
        carry = 1;
      }
      memory[0x4C48+i] = (high << 4) | low;
    }
    this.energy51B7();
    this.stepSound42C5();
  } // steps4289

  /**
   * ★ `$51B7`: every 256th step fills the glass of milk by a line.
   */
  energy51B7() {
    var memory = this.memory;
    if (memory[0x51] !== 0) {
      return;
    }
    memory[0x51B6] = (memory[0x51B6]-1) & 0xFF;
    if (memory[0x51B6] === 0) {
      this.glassFill1937(0x01);
    }
  } // energy51B7

  /** ★ `$42C5`: the sound of a step, voice 1. */
  stepSound42C5() {
    if (this.memory[0x51] === 0) {
      this.sid.push([0x04, 0x00, 0], [0x06, 0x00, 4], [0x00, 0x00, 4], [0x05, 0x10, 6], [0x01, 0x10, 6], [0x04, 0x21, 6]);
    }
  } // stepSound42C5

  // ------------------------------------------------------------ a life

  /**
   * ★ `$4086`: two sprites side by side — sprite A at the column X and the
   * next one `($5C)` points to the right of it, both at the line Y (Wally
   * lying).
   * @param {number} a - A: the first sprite.
   * @param {number} x - X: the game's column.
   * @param {number} y - Y: the game's line.
   */
  pair4086(a, x, y) {
    var memory = this.memory, vic = this.vic;
    memory[0x0A] = a;
    memory[0x0E] = y;
    memory[0x0D] = x;
    var register = a*2;
    memory[0x06] = memory[0x3E80+x];
    if (memory[0x3F83+x] === 0) {
      vic[0x10] &= memory[0x3E78+a];
      vic[register] = memory[0x06];
      var sum = memory[0x06]+memory[0x5C];
      memory[0x06] = sum & 0xFF;
      if (sum > 0xFF) {
        vic[0x10] |= memory[0x3E70+a+1];
      } else {
        vic[0x10] &= memory[0x3E78+a+1];
      }
    } else {
      vic[0x10] |= memory[0x3E70+a];
      vic[register] = memory[0x06];
      memory[0x06] = (memory[0x06]+memory[0x5C]) & 0xFF;
      vic[0x10] |= memory[0x3E70+a+1];
    }
    vic[register+2] = memory[0x06];
    vic[register+3] = (y+0x32) & 0xFF;
    vic[register+1] = (y+0x32) & 0xFF;
  } // pair4086

  /** ★ `$44E0`: six passes of the delay and of the room. */
  wait44E0() {
    var memory = this.memory;
    memory[0x5B] = 0x06;
    do {
      this.delay4260();
      this.roomRoutine7E93();
      memory[0x5B] = (memory[0x5B]-1) & 0xFF;
    } while (memory[0x5B] !== 0);
  } // wait44E0

  /**
   * ★ `$4487`: Wally drops to the bottom of the room (`$434A`), four lines
   * a delay, and sits there (the blocks 27 and 28, then 29 and 30).
   */
  drop4487() {
    var memory = this.memory;
    var bottom = memory[0x434A+memory[0x1C]];
    while (memory[0x14] < bottom) {
      memory[0x14] = (memory[0x14]+0x04) & 0xFF;
      this.position3DF6(0x05, memory[0x13], memory[0x14]);
      this.position3DF6(0x06, memory[0x13], (memory[0x14]+0x10) & 0xFF);
      this.delay4260();
      this.roomRoutine7E93();
    }
    memory[0x14] = bottom;
    this.position3DF6(0x05, memory[0x13], bottom);
    this.position3DF6(0x06, memory[0x13], (bottom+0x10) & 0xFF);
    memory[0xCFFD] = 0x1B;
    memory[0xCFFE] = 0x1C;
    this.wait44E0();
    memory[0xCFFD] = 0x1D;
    memory[0xCFFE] = 0x1E;
    this.x = 0x1E;
  } // drop4487

  /**
   * ★ `$4396`: the loss of a life, when the glass of milk is full
   * (`$8A79`).
   */
  life4396() {
    if (this.memory[0x8A79] === 0) {
      return;
    }
    this.drop4487();
    this.wait44E0();
    this.lost43A2();
  } // life4396

  /**
   * ★ `$43A2`: a life is lost — Wally lies for 40 delays (two sprites side
   * by side, the blocks 25 and 26), rises out of the picture two lines a
   * delay, the glass is emptied and a life taken off the panel. With no
   * life left the game ends (`$4A90`); else he comes back at the room's
   * place (`$434A`, `$4370`) through six shapes (the blocks 31 to 36) and
   * the loop starts again.
   */
  lost43A2() {
    var memory = this.memory, vic = this.vic;
    vic[0x15] &= 0x9F;
    var a = memory[0x13]-0x07;
    if (a < 0) {
      a = 0x00;
    }
    if (a >= 0xE0) {
      a = 0xE0;
    }
    memory[0x13] = a;
    memory[0x14] = (memory[0x14]+0x10) & 0xFF;
    memory[0x5C] = 0x10;
    this.pair4086(0x05, memory[0x13], memory[0x14]);
    memory[0xCFFD] = 0x19;
    memory[0xCFFE] = 0x1A;
    vic[0x15] |= 0x60;
    memory[0x35] = 0x28;
    do {
      this.delay4260();
      this.roomRoutine7E93();
      memory[0x35] = (memory[0x35]-1) & 0xFF;
    } while (memory[0x35] !== 0);
    do {
      memory[0x14] = (memory[0x14]-2) & 0xFF;
      this.pair4086(0x05, memory[0x13], memory[0x14]);
      this.delay4260();
      this.roomRoutine7E93();
    } while (memory[0x14] >= 0x30);
    this.lost4405();
  } // lost43A2

  /**
   * ★ `$4405`: the rest of a lost life — the glass is emptied and a life
   * taken off the panel; the end of the game, or Wally comes back and the
   * loop starts again. ★ The balloon of room 0 jumps in here (`$83A9`).
   */
  lost4405() {
    var memory = this.memory, vic = this.vic;
    memory[0x8A78] = 0x00;
    this.glassEmpty192C();
    memory[0x34] = (memory[0x34]-1) & 0xFF;
    this.draw57B8(0xC8, (memory[0x34]*2) & 0xFF, 0x02);
    if (memory[0x34] === 0) {
      this.end4A90();
      throw GameLogic.RESTART;
    }
    var room = memory[0x1C];
    memory[0x14] = memory[0x434A+room];
    memory[0x13] = memory[0x4370+room];
    this.position3DF6(0x05, memory[0x13], memory[0x14]);
    this.position3DF6(0x06, memory[0x13], (memory[0x14]+0x10) & 0xFF);
    memory[0x35] = 0x1F;
    do {
      memory[0xCFFD] = memory[0x35];
      memory[0xCFFE] = memory[0x35];
      vic[0x15] |= 0x60;
      this.delay4260();
      this.roomRoutine7E93();
      this.delay4260();
      this.roomRoutine7E93();
      memory[0x35] = (memory[0x35]+1) & 0xFF;
    } while (memory[0x35] !== 0x25);
    memory[0x8A79] = 0x00;
    this.enter458D();
    // X is `$80`, what the stack pointer was just set to
    this.wally42E4(0x80);
    if (memory[0x1C] >= 0x1E) {
      this.arcade447B();
    }
    throw GameLogic.RESTART;
  } // lost4405

  // ------------------------------------------------------------ the scripts

  /**
   * ★ `$0EA6`: an exchange of objects locks the next one (`$8A76`) until
   * Wally is 12 points away from the object of the room.
   */
  unlock0EA6() {
    var memory = this.memory;
    if (memory[0x8A76] === 0) {
      return;
    }
    if (((memory[0x19E0+memory[0x1C]]-memory[0x13]-0x06) & 0xFF) < 0xF4) {
      memory[0x8A76] = 0x00;
    }
  } // unlock0EA6

  /**
   * ★ `$4CEB`: the room is noted as visited (`$4C2A`) and the two objects
   * as carried (`$4C0A`) — the percentage of the end counts them.
   */
  visited4CEB() {
    var memory = this.memory;
    memory[0x4C2A+memory[0x1C]] = 0x01;
    memory[0x4C0A+memory[0x23]] = 0x01;
    memory[0x4C0A+memory[0x24]] = 0x01;
  } // visited4CEB

  /** ★ `$0E89`: the sound of an exchange of objects, voice 2. */
  sound0E89() {
    this.sid.push([0x0B, 0x00, 0], [0x0D, 0x00, 4], [0x0C, 0x52, 6], [0x07, 0xA0, 6], [0x08, 0x8C, 6], [0x0B, 0x11, 6]);
  } // sound0E89

  /**
   * ★ `$0F5B`: the shape `$71` straight into the bitmap at column 19 and
   * the row given, with a sound of voice 2 (the actions 9 and 14).
   * @param {number} y - Y: the row.
   */
  mark0F5B(y) {
    this.draw57B8(0x71, 0x13, y);
    this.sid.push([0x0B, 0x00, 0], [0x0D, 0x00, 4], [0x0C, 0x05, 6], [0x07, 0x10, 6], [0x08, 0x27, 6], [0x0A, 0x04, 6],
                  [0x0B, 0x41, 6]);
  } // mark0F5B

  /**
   * ★ `$17CF`: action 12 — the colours `$20` in four cells of row 12
   * (columns 12, 18, 24, 30) and `$10` in the one the parameter picks
   * (column 12 + 6n).
   * @param {number} n - The parameter.
   */
  highlight17CF(n) {
    var memory = this.memory;
    memory[0x10] = 0x04;
    memory[0x0F] = 0x20;
    var x = 0x0C;
    var a = 0x20;
    do {
      this.colour453F(a, x, 0x0C);
      x = (x+0x06) & 0xFF;
      a = x;
      memory[0x10] = (memory[0x10]-1) & 0xFF;
    } while (memory[0x10] !== 0);
    // CLC / ROL A / STA $10 / ROL A / ADC $10 / ADC #$0C
    var twice = (n << 1) & 0xFF;
    memory[0x10] = twice;
    var sum = (((twice << 1) | (n >> 7)) & 0xFF)+twice+(twice >> 7);
    x = ((sum & 0xFF)+0x0C+(sum >> 8)) & 0xFF;
    memory[0x0F] = 0x10;
    this.colour453F(0x10, x, 0x0C);
  } // highlight17CF

  /**
   * ★ `$1804`: action 13, the magnet — once in a room (`$8A88`) it turns
   * the lock (`$8A86` = `$FF`) and colours 18 cells `$30`: up from (19, 20)
   * to (28, 16) and down again to (36, 20). ★ The routine returns from the
   * script itself: nothing after it is run.
   */
  magnet1804() {
    var memory = this.memory;
    if (memory[0x8A88] !== 0) {
      return;
    }
    memory[0x8A86] = 0xFF;
    memory[0x0F] = 0x30;
    var x = 0x13, y = 0x14;
    for (var cell = 0; cell < 18; cell++) {
      if (cell !== 0 && (cell & 1) === 0) {
        y += cell < 10 ? -1 : 1;
      }
      this.colour453F(0x30, x, y);
      x++;
    }
    memory[0x8A88] = 0x01;
  } // magnet1804

  /**
   * ★ `$8167`: condition 8, the guard of an exit. With the towel (object
   * `$15`) or out of the guard's room (`$815E`) it holds. Else the guard
   * (sprite 4) pushes Wally 16 points back, he drops and sits, and it
   * costs him five lines of the glass — or a life, when the glass is at 26
   * lines or more. The guard moves on to the next room of its list
   * (`$8160`, the index `$815F`) and the loop starts again.
   *
   * ★ The end of the list is asked by `CMP $FF` — the byte at `$FF` of the
   * zero page, not the number: the list never starts again. After its
   * seven rooms the guard's room is `$FF` and it is gone for good.
   */
  guard8167() {
    var memory = this.memory, vic = this.vic;
    if (memory[0x23] === 0x15 || memory[0x24] === 0x15 || memory[0x1C] !== memory[0x815E]) {
      return true;
    }
    this.sid.push([0x04, 0x00, 0], [0x06, 0x00, 4], [0x05, 0x0B, 6], [0x00, 0xD0, 6], [0x01, 0x07, 6], [0x04, 0x21, 6]);
    memory[0x8A79] = 0x01;
    var index = memory[0x815F];
    memory[0x815E] = memory[(0x8160+index) & 0xFFFF];
    index = (index+1) & 0xFF;
    if (memory[(0x8160+index) & 0xFFFF] === memory[0xFF]) {
      index = 0x00;
    }
    memory[0x815F] = index;
    this.position3DF6(0x04, 0xE8, 0x98);
    vic[0x2B] = 0x02;
    memory[0x39] = 0x0A;
    do {
      memory[0xCFFC] = memory[0x39];
      vic[0x15] |= 0x10;
      memory[0x13] = (memory[0x13]-2) & 0xFF;
      this.wally42E4(0xE8);
      this.delay4260();
      this.roomRoutine7E93();
      memory[0x39] = (memory[0x39]+1) & 0xFF;
    } while (memory[0x39] !== 0x12);
    this.drop4487();
    vic[0x15] &= 0xEF;
    memory[0x39] = 0x28;
    do {
      this.delay4260();
      this.roomRoutine7E93();
      memory[0x39] = (memory[0x39]-1) & 0xFF;
    } while (memory[0x39] !== 0);
    if (memory[0x8A78] >= 0x1A) {
      this.lost43A2();
    }
    memory[0x12] = 0x10;
    // X is `$1E`, the last block `$4487` gave Wally — or what the routine
    // of the room left there
    this.wally42E4(this.x);
    this.glassFill1937(0x05);
    memory[0x39] = 0x0A;
    do {
      this.delay4260();
      this.roomRoutine7E93();
      memory[0x39] = (memory[0x39]-1) & 0xFF;
    } while (memory[0x39] !== 0);
    memory[0x8A79] = 0x00;
    memory[0x8A7C] = 0x00;
    memory[0x8A7B] = 0x00;
    throw GameLogic.RESTART;
  } // guard8167

  /**
   * ★ `$1062`: the script of the room `($1C)` — rules `conditions $FD
   * actions $FE`, `$FF` the end. A condition that does not hold skips to
   * the byte after the next `$FE`. ★ The interpreter jumps through the
   * operand of a `JMP` it writes (`$108A`, `$10AB`).
   */
  script1062() {
    var memory = this.memory;
    var room = memory[0x1C];
    memory[0x1D] = memory[0x0D83+room];
    memory[0x1E] = memory[0x0DA1+room];
    var script = memory[0x1D] | (memory[0x1E] << 8);
    var y = 0;
    var next = function() {
      var value = memory[(script+y) & 0xFFFF];
      y = (y+1) & 0xFF;
      return value;
    };
    var a;
    for (;;) {
      // $1070: the conditions of a rule
      a = next();
      if (a === 0xFF) {
        return;
      }
      if (a !== 0xFD) {
        memory[0x108A] = memory[0x0D47+a];
        memory[0x108B] = memory[0x0D50+a];
        var holds;
        switch (a) {
          case 0:
            // $0DBF: near a point
            holds = false;
            if (((next()-memory[0x13]-0x09) & 0xFF) < 0xEF) {
              y = (y+1) & 0xFF;
            } else if (((next()-memory[0x14]-0x03) & 0xFF) >= 0xFA) {
              holds = true;
            }
            break;
          case 1:
            // $0DE0: at a point, unless an exchange has locked it
            holds = false;
            if (memory[0x8A76] === 0) {
              if (((next()-memory[0x13]-0x03) & 0xFF) < 0xFA) {
                y = (y+1) & 0xFF;
              } else if (((next()-memory[0x14]-0x03) & 0xFF) >= 0xFA) {
                holds = true;
              }
            }
            break;
          case 2:
            // $0E09: an object is carried
            a = next();
            holds = a === memory[0x23] || a === memory[0x24];
            break;
          case 3:
            holds = memory[0x8A77] !== 0;
            break;
          case 4:
            holds = memory[0x8A70] !== 0;
            break;
          case 5:
            holds = next() === memory[0x8A7A];
            break;
          case 6:
            holds = memory[0x8A70] === 0;
            break;
          case 7:
            holds = memory[0x8A71] === 0;
            break;
          case 8:
            holds = this.guard8167();
            break;
          default:
            throw new Error('GameLogic: no condition '+a+' of a script');
        }
        if (holds) {
          continue;
        }
        // $108C: on to the next rule
        do {
          a = next();
        } while (a !== 0xFE);
        continue;
      }
      // $1096: the actions of a rule
      for (;;) {
        a = next();
        if (a === 0xFE) {
          break;
        }
        memory[0x10AB] = memory[0x0D59+a];
        memory[0x10AC] = memory[0x0D6E+a];
        var object;
        switch (a) {
          case 0:
            // $0E28: the object carried that is named <-> the room's
            memory[0x8A76] = 0x01;
            object = next();
            memory[0x1F] = y;
            if (object === memory[0x23]) {
              memory[0x23] = memory[0x1A1C+room];
            } else {
              memory[0x24] = memory[0x1A1C+room];
            }
            memory[0x1A1C+room] = object;
            this.copy542D((object+0x50) & 0xFF, 0x09, object);
            this.objects7DF8();
            this.sound0E89();
            break;
          case 1:
            // $0E5A: the room's -> pocket 1 -> pocket 2 -> the room
            memory[0x8A76] = 0x01;
            memory[0x1F] = y;
            memory[0x0A] = memory[0x23];
            object = memory[0x24];
            memory[0x23] = memory[0x1A1C+room];
            memory[0x24] = memory[0x0A];
            memory[0x1A1C+room] = object;
            this.copy542D((object+0x50) & 0xFF, 0x09, object);
            this.objects7DF8();
            this.sound0E89();
            break;
          case 2:
            // $0EC1: another room; ★ the rest of this room's rule goes on
            memory[0x1C] = next();
            memory[0x13] = next();
            memory[0x14] = next();
            memory[0x1F] = y;
            this.enter458D();
            this.entry4558();
            room = memory[0x1C];
            break;
          case 3:
            this.setFlag(0x8A73, y);
            break;
          case 4:
            this.setFlag(0x8A72, y);
            break;
          case 5:
            memory[0x8A72] = 0x00;
            break;
          case 6:
            memory[0x8A73] = 0x00;
            break;
          case 7:
            this.setFlag(0x8A77, y);
            break;
          case 8:
            memory[0x8A77] = 0x00;
            break;
          case 9:
            memory[0x8A70] = 0x04;
            memory[0x1F] = y;
            this.mark0F5B(0x11);
            break;
          case 10:
            memory[0x8A7A] = next();
            break;
          case 11:
            memory[0x8A70] = (memory[0x8A70]-1) & 0xFF;
            break;
          case 12:
            a = next();
            memory[0x1F] = y;
            this.highlight17CF(a);
            break;
          case 13:
            this.magnet1804();
            return;
          case 14:
            memory[0x8A71] = 0x01;
            memory[0x1F] = y;
            this.mark0F5B(0x0C);
            break;
          case 15:
            memory[0x8A71] = 0x00;
            break;
          case 16: case 17: case 18: case 19: case 20:
            // ★ `STY $1F` … `LDY $1F` / `JMP $1096`: the rule goes on
            this.actionM4(a, y);
            room = memory[0x1C];
            break;
          default:
            throw new Error('GameLogic: no action '+a+' of a script');
        }
      }
    }
  } // script1062

  /**
   * ★ `$0EDD`, `$0EFC`, `$0F1B`: a flag is set and, when it was not, the
   * two objects carried are printed again (FULL / EMPTY).
   * @param {number} address - The flag.
   * @param {number} y - Y: kept in `$1F`.
   */
  setFlag(address, y) {
    var memory = this.memory;
    if (memory[address] !== 0) {
      return;
    }
    memory[address] = 0x01;
    memory[0x1F] = y;
    this.objects7DF8();
  } // setFlag

  // ------------------------------------------------------------ the loop

  /**
   * ★ `$4B3E`: a pass of the main loop. A pass that the loss of a life or
   * the guard of an exit ends starts the loop again without the last delay
   * (`JMP $4B3E`).
   */
  pass4B3E() {
    try {
      this.wally45B6();
      this.steps4289();
      this.life4396();
      this.unlock0EA6();
      this.food87B4();
      this.roomRoutine7E93();
      this.visited4CEB();
      this.script1062();
      this.delay4260();
    } catch (restart) {
      if (restart !== GameLogic.RESTART) {
        throw restart;
      }
    }
  } // pass4B3E

} // GameLogic

// ★ `LDX #$80` / `TXS` / `JMP $4B3E`: the loop starts again from inside a routine
GameLogic.RESTART = {restart: true};

if (typeof self !== 'undefined') { self.GameLogic = GameLogic; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameLogic; }
