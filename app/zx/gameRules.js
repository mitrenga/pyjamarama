// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) and GameLogic (gameLogic.js) loaded before it
// begin code

/**
 * The whole game of the original over the original's memory: what
 * {@link GameLogic} leaves empty.
 *
 * | `$E735` | the routine of the room (`$E616`): the enemies and the devices |
 * | `$EE7A` | the food |
 * | `$8B95`, `$8BB1` | the actions 16 and 17: the flight of the rocket |
 * | `$ED7F` | the action 18: the ride down the bannister |
 * | `$F4E1` | the action 19: the game within the game, its own loop `$F491` |
 * | `$B5FB` | the action 20: the finale |
 * | `$B293`, `$B2A4` | the screens of the end — lost and won, the steps and the percentage |
 *
 * **The style is the original's code over its memory, video memory
 * included** (the operator, 2026-12-13; ZADANI chap. 10/2): a method is a
 * routine of the original, named by its address, and the variables are the
 * original's bytes at its addresses — the ones kept in the operands of
 * instructions too (the rocket writes five of them, `$8BD1`-`$8BEC`).
 *
 * ★ The original leaves a routine in the middle by resetting its stack
 * (`LD SP,$0000` and a jump to a loop). Here that is {@link
 * GameRules.RESTART}, thrown and caught by {@link GameRules#pass}.
 *
 * What the original does with the machine is handed out, as in
 * {@link GameLogic}, and there is more of it:
 *
 * - **chance** — `random()` gives the byte of the register R at `$E853`
 *   (the speed of a drop), `$F41C` (a bomb of the game within the game) and
 *   `$B6AF` (a colour of the finale); R has seven bits
 * - **time** — `onScrollStep()` at every line the rocket's strip moves,
 *   `onFinaleItem()` at every item of the finale and `onArcadeDelay(left)`
 *   at the delay of the game within the game; none of them calls `$AC3C`
 * - **sound** — `onNoise(pointer)` where the original calls `$AFE2` (25
 *   pulses out of the program's own bytes); the writes of port `$FE` go to
 *   `beeper` as those of `$AFB5` do (GameLogic)
 * - **a key** — `onKeyWait()` where the original waits for any key
 *   (`$B1A3`); {@link GameRules#endKey} is that key
 *
 * tools/matchrules.mjs holds whole games against the original run in a
 * simulator with no patch of its code: every pass the whole video memory
 * and the whole program, and all of the above in their order.
 */
class GameRules extends GameLogic {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    this.onNoise = null;
    this.onScrollStep = null;
    this.onFinaleItem = null;
    this.onFinaleStep = null;
    this.onArcadeDelay = null;
    this.onKeyWait = null;
    // ★ which loop runs: `$B33F`, or `$F491` of the game within the game
    this.arcade = false;
    // the screens of the end: null while the game goes on, 'text' (lost or
    // won), 'stats' (the steps and the percentage), 'title' when they are
    // over (the original goes to its title, `$B2C5`)
    this.end = null;
    // ★ `$B2A4` and not `$B293`: Wally is awake
    this.won = false;
    // what the last screen said: {percent, steps}
    this.result = null;
    // ★ the original's demo (`$F80E`) runs: its own loop `$F834`
    this.demo = false;
    // its script has come to its end (the original goes to its title, `$B2C5`)
    this.demoOver = false;
  } // constructor

  // ------------------------------------------------------------ helpers

  /** `LD ($AAEB),HL`: where the next sprite goes */
  at(x, y) {
    this.memory[0xAAEB] = x;
    this.memory[0xAAEC] = y;
  } // at

  /**
   * A sprite of an enemy or of a device of a room: `$AAF2` as for anything
   * else — ★ the original XORs them into the picture with no colour of
   * their own, they take the attributes of the cells they cross and make
   * holes in the scenery. ? The display shows them as a layer of their own,
   * as it does Wally (ZADANI chap. 10/3), in the colour they had where
   * they were first shown ({@link GameLogic#layerAAF2}).
   * @param {number} sprite - A.
   */
  enemyAAF2(sprite) {
    this.layerAAF2(sprite, null);
  } // enemyAAF2

  /**
   * Is an object in a pocket?
   * @param {number} object
   * @returns {boolean}
   */
  carrying(object) {
    return this.memory[0x89D0] === object || this.memory[0x89D1] === object;
  } // carrying

  /**
   * ★ `$8470`: an enemy at a place against Wally — a window of 26 by 42
   * points — takes energy. Not while a life is being lost.
   * @param {number} x - L.
   * @param {number} y - H.
   * @param {number} units - B.
   * @returns {number} B after it.
   */
  hit8470(x, y, units) {
    var memory = this.memory;
    if (memory[0xF16B] !== 0) {
      return units;
    }
    if (((x-memory[0xAB7A]-0x0D) & 0xFF) < 0xE6) {
      return units;
    }
    if (((y-memory[0xAB7B]-0x1C) & 0xFF) < 0xD6) {
      return units;
    }
    return this.energyLoss83E7(units);
  } // hit8470

  /**
   * ★ `$AFE2`: the noise of an explosion — 25 pulses whose lengths are the
   * program's own bytes from `($AFE0)` on, two a pulse (`$10` for the
   * first, `$00` for the second), `$8000`-`$9BFF` round: ★ the pointer is
   * put back to `$80xx` only when a call ends in the page `$9C`, so a call
   * may read up to `$9C31`. ★ Those bytes are the game's code and data as
   * they are at the moment — the state of the game is among them; what of
   * them the game itself does not use comes with data/zx/sound.json.
   */
  noiseAFE2() {
    var memory = this.memory;
    var pointer = this.word(0xAFE0);
    if (this.onNoise) {
      this.onNoise(pointer);
    }
    var run = this.beeper;
    if (run) {
      // PUSH AF / PUSH BC / PUSH HL / LD HL,($AFE0) / LD B,$19
      run.t += 56;
      for (var i = 0; i < 0x19; i++) {
        var first = memory[(pointer+2*i) & 0xFFFF];
        var second = memory[(pointer+2*i+1) & 0xFFFF];
        // PUSH BC / LD B,(HL) / INC HL / LD A,$10
        run.t += 31;
        run.writes.push(run.t, 0x10);
        // OUT / PUSH BC / DJNZ / POP BC / LD B,(HL) / INC HL / LD A,$00
        run.t += 52+((first || 256)-1)*13+8;
        run.writes.push(run.t, 0x00);
        // OUT / DJNZ / POP BC / DJNZ $AFEA
        run.t += 21+((second || 256)-1)*13+8+(i < 0x18 ? 13 : 8);
      }
    }
    pointer = (pointer+0x32) & 0xFFFF;
    if ((pointer >> 8) === 0x9C) {
      pointer = 0x8000 | (pointer & 0xFF);
      if (run) {
        // LD A,H / CP $9C / JR NZ / LD H,$80
        run.t += 25;
      }
    } else if (run) {
      run.t += 23;
    }
    this.setWord(0xAFE0, pointer);
    if (run) {
      // LD ($AFE0),HL / POP HL / POP BC / POP AF / RET
      run.t += 56;
    }
  } // noiseAFE2

  /**
   * ADD and DAA of the Z80.
   * @returns {number} The sum, a byte.
   */
  static addDaa(a, b) {
    var sum = a+b;
    var half = ((a & 0x0F)+(b & 0x0F)) > 0x0F;
    var carry = sum > 0xFF;
    sum &= 0xFF;
    var correction = 0;
    if (half || (sum & 0x0F) > 9) {
      correction |= 0x06;
    }
    if (carry || sum > 0x99) {
      correction |= 0x60;
    }
    return (sum+correction) & 0xFF;
  } // addDaa

  // ------------------------------------------------------------ energy up

  /**
   * ★ `$8411`: lines of the glass of milk out of a table, the level
   * `($F16A)` one up a line; at 32 a life is lost. ★ The three `LDI` of a
   * line count BC down as well, so a C under 3 takes one off the lines.
   * @param {number} line - IX: into the table of lines `$906B`.
   * @param {number} glass - HL: three bytes a line.
   * @param {number} bc - B the lines, C whatever it is.
   */
  glass8411(line, glass, bc) {
    var memory = this.memory;
    for (;;) {
      var address = (this.word(line)+0x0B) & 0xFFFF;
      line += 2;
      for (var i = 0; i < 3; i++) {
        memory[(address+i) & 0xFFFF] = memory[glass++];
        bc = (bc-1) & 0xFFFF;
      }
      memory[0xF16A] = (memory[0xF16A]+1) & 0xFF;
      if (memory[0xF16A] === 0x20) {
        memory[0xF16B] = 1;
        return;
      }
      // DJNZ
      bc = (bc-0x100) & 0xFFFF;
      if ((bc >> 8) === 0) {
        return;
      }
    }
  } // glass8411

  /**
   * ★ `$843C`: energy comes back — the glass fills by B lines, or to the
   * brim.
   * @param {number} units - B.
   */
  energyGain843C(units) {
    var memory = this.memory;
    var level = memory[0xF16A]-units;
    memory[0xF16A] = level & 0xFF;
    if (level < 0) {
      this.glass83C2();
      memory[0xF16A] = 0;
      return;
    }
    this.glass8411(0x906B+level*2, 0x8302+level*3, (((units+1) & 0xFF) << 8) | level);
    memory[0xF16A] = level;
  } // energyGain843C

  // ------------------------------------------------------------ the food

  /**
   * The food of this room in the list `($EE78)`: the entry there, or the
   * one `$16` further (the list goes round, so that is the fourth after
   * it).
   * @returns {number} The entry (room, x, sprite), or -1.
   */
  foodEntry() {
    var memory = this.memory;
    var entry = this.word(0xEE78);
    if (memory[entry] !== memory[0xE538]) {
      entry = (entry+0x16) & 0xFFFF;
      if (memory[entry] !== memory[0xE538]) {
        return -1;
      }
    }
    return entry;
  } // foodEntry

  /**
   * ★ `$EE7A`: Wally on the food of the room (y `$98`, x on the point)
   * eats it — ten lines of milk — and the list moves on.
   */
  foodEE7A() {
    var memory = this.memory;
    var entry = this.foodEntry();
    if (entry < 0) {
      return;
    }
    if (((memory[0xAB7A]-memory[entry+1]-1) & 0xFF) < 0xFE) {
      return;
    }
    if (memory[0xAB7B] !== 0x98) {
      return;
    }
    this.at(memory[entry+1], 0xA8);
    this.spriteAAF2(memory[entry+2]);
    var next = (this.word(0xEE78)+3) & 0xFFFF;
    if (memory[next] === 0xFF) {
      next = 0xEE4D;
    }
    this.setWord(0xEE78, next);
    this.energyGain843C(0x0A);
    this.soundAFB5(0x643C, 0x0128, 0x0103);
  } // foodEE7A

  /**
   * ★ `$EEC8`: the food of the room is drawn when the room is come into —
   * once (`($F177)`).
   */
  foodEEC8() {
    var memory = this.memory;
    if (memory[0xF177] !== 0) {
      return;
    }
    memory[0xF177] = 1;
    var entry = this.foodEntry();
    if (entry < 0) {
      return;
    }
    this.at(memory[entry+1], 0xA8);
    this.spriteAAF2(memory[entry+2]);
  } // foodEEC8

  // ------------------------------------------------------------ the rooms

  /**
   * ★ `$E735`: the routine of the room `($E538)` out of the table `$E616`.
   */
  roomRoutineE735() {
    // a colour let go in the last call and not taken is nobody's
    this.released.length = 0;
    switch (this.memory[0xE538]) {
      case 0: this.balloonE9B6(); break;
      case 1: this.crawlerEEF2(); break;
      case 2: this.bouncersEB12(); this.foodEEC8(); this.popperF258(); break;
      case 3: this.runnersECCA(); break;
      case 4: this.walkersEF5C(); break;
      case 5: this.ballF1C9(); break;
      case 6: this.trapsEBA7(); break;
      case 7: this.crawlerEEF2(); break;
      case 8: this.walkersEF5C(); break;
      case 9: this.foodEEC8(); this.liftEA4B(); this.popperF258(); break;
      case 10: this.ballF1C9(); break;
      case 11: this.bouncersEB12(); break;
      case 12: this.bouncersEB12(); this.popperF258(); break;
      case 13: this.popperF258(); break;
      case 14: this.bouncersEB12(); break;
      case 15: this.foodEEC8(); this.pistonsEC30(); break;
      case 16: this.conveyorE7E9(); this.beltEAD7(); this.popperF258(); break;
      case 17: this.foodEEC8(); this.bouncersEB12(); break;
      case 18: this.ballF1C9(); break;
      case 19: this.walkersEF5C(); break;
      case 20: this.popperF258(); break;
      case 21: this.foodEEC8(); this.ballF1C9(); break;
      case 22: this.diagonalsEFDF(); break;
      case 23: this.diagonalsEFDF(); this.foodEEC8(); break;
      case 24: this.popperF258(); break;
      case 25:
        // ★ `$E6E7`: the room of the moon takes two delays more a pass
        this.aliensF0AA();
        this.delayAC3C();
        this.delayAC3C();
        break;
      case 26: this.foodEEC8(); this.dropperEDEB(); break;
      case 27: this.dropperEDEB(); this.popperF258(); break;
      case 28: this.dropsE823(); this.flameE89B(); break;
      case 29:
        this.ballF1C9();
        for (var i = 0; i < 5; i++) {
          this.lockE746();
        }
        break;
      default:
        // ★ `$E719`: the rooms 30-37 are the game within the game
        for (var k = 0; k < 6; k++) {
          this.invaderF392();
        }
        this.explosionsF5BC();
        this.bulletF505();
        this.bombsF627();
        break;
    }
  } // roomRoutineE735

  /**
   * ★ `$E98E`: the balloon of room 0, eight columns of seven characters
   * (`$E956`, the set `$E8C6`) from a column to the left — the part of it
   * that is in the picture.
   * @param {number} row - D.
   * @param {number} col - E.
   */
  balloonE98E(row, col) {
    var memory = this.memory;
    this.setWord(0xC131, 0xE8C6);
    var characters = 0xE956;
    for (var c = 0; c < 8; c++) {
      for (var b = 0; b < 7; b++) {
        if (col < 0x20) {
          this.charC100(memory[characters], row, col, 0x05);
          // ? what the balloon printed over is not Wally's any more
          if (this.covered) {
            this.covered.add(row*32+col);
          }
        }
        row = (row+1) & 0xFF;
        characters++;
      }
      col = (col-1) & 0xFF;
      row = (row-7) & 0xFF;
    }
  } // balloonE98E

  /**
   * ★ `$E9B6`, room 0: 200 passes after Wally came (`($E9B5)`) a balloon
   * crosses the room in 38 steps and takes him away — into room 28, and a
   * life with it (`$BE14`).
   */
  balloonE9B6() {
    var memory = this.memory;
    if (memory[0xE9B5] !== 0) {
      memory[0xE9B5]--;
      return;
    }
    // ? the cells the balloon prints over, for the display: ★ it is whole
    // characters, Wally under them is gone for good (GameLogic.wallyShown)
    this.covered = new Set();
    for (var i = 0; i < 0x26; i++) {
      var col = memory[0xF175];
      memory[0xF175] = (col+1) & 0xFF;
      this.balloonE98E(0x0E, col);
      this.delayAC3C();
    }
    memory[0xE538] = 0x1C;
    memory[0xF175] = 0;
    memory[0xF167] = 0;
    memory[0xF16B] = 1;
    memory[0xE9B5] = 0xC8;
    // the wipe takes the picture with Wally in it
    this.shown = null;
    this.covered = null;
    this.wipeE21B();
    this.roomE539();
    this.returnBE14();
    // ★ `LD SP,$0000` / `JP $B33F`
    throw GameRules.RESTART;
  } // balloonE9B6

  /**
   * ★ `$EEF2`, rooms 1 and 7: a creature comes down the stairs from the
   * top left — 2 points to the right and, from x `$1A` on, one down — and
   * at x `$B0` straight down to the floor, then from the top again. Ten
   * units.
   */
  crawlerEEF2() {
    var memory = this.memory;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      this.setWord(0xEEF0, 0x3008);
      this.at(0x08, 0x30);
      this.enemyAAF2(memory[0xEEEF]);
      return;
    }
    var x = memory[0xEEF0], y = memory[0xEEF1];
    this.at(x, y);
    var sprite = memory[0xEEEF];
    this.enemyAAF2(sprite);
    if (x === 0xB0) {
      y = (y+2) & 0xFF;
      if (y >= 0xAA) {
        x = 0x08;
        y = 0x30;
      }
    } else {
      if (x >= 0x1A) {
        y = (y+1) & 0xFF;
      }
      x = (x+2) & 0xFF;
    }
    this.at(x, y);
    if ((x & 0x02) === 0) {
      sprite = (sprite+1) & 0xFF;
      if (sprite === 0x90) {
        sprite = 0x8D;
      }
    }
    this.enemyAAF2(sprite);
    memory[0xEEEF] = sprite;
    memory[0xEEF0] = x;
    memory[0xEEF1] = y;
    this.hit8470(x, y, 0x0A);
  } // crawlerEEF2

  /**
   * ★ `$EB12`, rooms 2, 11, 12, 14 and 17: three things go up and down
   * between y `$30` and `$AA`, 2 points a pass (`$EB08`: x, y, dy). Four
   * units.
   */
  bouncersEB12() {
    var memory = this.memory;
    var sprite;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      memory[0xEB0A] = 2;
      memory[0xEB0D] = 2;
      memory[0xEB10] = 2;
      sprite = memory[0xEB11];
      this.setWord(0xEB08, 0x3278);
      this.at(0x78, 0x32);
      this.enemyAAF2(sprite);
      this.setWord(0xEB0B, 0x6438);
      this.at(0x38, 0x64);
      this.enemyAAF2(sprite);
      this.setWord(0xEB0E, 0x50B8);
      this.at(0xB8, 0x50);
      this.enemyAAF2(sprite);
      return;
    }
    sprite = (memory[0xEB11]+1) & 0xFF;
    if (sprite === 0x99) {
      sprite = 0x93;
    }
    for (var entry = 0xEB08; entry < 0xEB11; entry += 3) {
      var x = memory[entry], y = memory[entry+1], dy = memory[entry+2];
      this.at(x, y);
      y = (y+dy) & 0xFF;
      if (y === 0xAA || y === 0x30) {
        dy = (-dy) & 0xFF;
      }
      memory[entry+2] = dy;
      memory[entry+1] = y;
      this.enemyAAF2(memory[0xEB11]);
      this.at(x, y);
      this.enemyAAF2(sprite);
      this.hit8470(x, y, 0x04);
    }
    memory[0xEB11] = sprite;
  } // bouncersEB12

  /**
   * ★ `$F258`, eight rooms (`$F23D`: room, x, y): a thing comes up at a
   * place, grows through six frames `$AD`-`$B2`, three passes each, and is
   * gone for 50 passes. Two units.
   */
  popperF258() {
    var memory = this.memory;
    var entry;
    if (memory[0xF23C] !== 0) {
      memory[0xF23C]--;
      if (memory[0xF23C] !== 0) {
        return;
      }
      entry = this.popperPlace();
      this.at(memory[entry+1], memory[entry+2]);
      memory[0xF256] = 0xAD;
      this.enemyAAF2(0xAD);
      return;
    }
    memory[0xF257] = (memory[0xF257]-1) & 0xFF;
    if (memory[0xF257] !== 0) {
      return;
    }
    memory[0xF257] = 3;
    entry = this.popperPlace();
    var x = memory[entry+1], y = memory[entry+2];
    this.at(x, y);
    var sprite = memory[0xF256];
    this.enemyAAF2(sprite);
    sprite = (sprite+1) & 0xFF;
    if (sprite === 0xB3) {
      memory[0xF23C] = 0x32;
      return;
    }
    memory[0xF256] = sprite;
    this.enemyAAF2(sprite);
    this.hit8470(x, y, 0x02);
  } // popperF258

  /** the entry of the room in `$F23D` */
  popperPlace() {
    var memory = this.memory;
    var entry = 0xF23D;
    while (memory[entry] !== memory[0xE538]) {
      entry = (entry+3) & 0xFFFF;
    }
    return entry;
  } // popperPlace

  /**
   * ★ `$ECCA`, room 3: two creatures run a circuit — along y `$80` to the
   * left, at x `$78` down to y `$A8`, there to the left or to the right
   * (`$ECC4`: x, y, which) and at the wall back to x `$B4`, y `$80`. One
   * unit.
   */
  runnersECCA() {
    var memory = this.memory;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      this.setWord(0xECC4, 0x8088);
      this.at(0x88, 0x80);
      memory[0xECC3] = 0x7B;
      this.enemyAAF2(0x7B);
      this.setWord(0xECC7, 0xA8A8);
      this.at(0xA8, 0xA8);
      this.enemyAAF2(0x7B);
      return;
    }
    var sprite = (memory[0xECC3]+1) & 0xFF;
    if (sprite === 0x7F) {
      sprite = 0x7B;
    }
    for (var entry = 0xECC4; entry < 0xECCA; entry += 3) {
      var x = memory[entry], y = memory[entry+1], left = memory[entry+2];
      this.at(x, y);
      this.hit8470(x, y, 0x01);
      this.enemyAAF2(memory[0xECC3]);
      if (y === 0x80) {
        x = (x-2) & 0xFF;
        if (x === 0x78) {
          y = 0x82;
        }
      } else if (y !== 0xA8) {
        y = (y+2) & 0xFF;
      } else if (left !== 0) {
        x = (x-2) & 0xFF;
        if (x === 0x08) {
          x = 0xB4;
          y = 0x80;
        }
      } else {
        x = (x+2) & 0xFF;
        if (x === 0xE8) {
          x = 0xB4;
          y = 0x80;
        }
      }
      this.at(x, y);
      this.enemyAAF2(sprite);
      memory[entry] = x;
      memory[entry+1] = y;
    }
    memory[0xECC3] = sprite;
  } // runnersECCA

  /**
   * ★ `$EF5C`, rooms 4, 8 and 19: two things walk to the right, 2 points a
   * pass, and come back in at the left (`$EF56`: x, y; the frame `($EF5A)`
   * `$90`-`$92` changes every other pass). One unit.
   */
  walkersEF5C() {
    var memory = this.memory;
    var sprite;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      sprite = memory[0xEF5A];
      this.setWord(0xEF56, 0x8808);
      this.at(0x08, 0x88);
      this.enemyAAF2(sprite);
      this.setWord(0xEF58, 0xA878);
      this.at(0x78, 0xA8);
      this.enemyAAF2(sprite);
      return;
    }
    sprite = memory[0xEF5A];
    memory[0xEF5B] = (memory[0xEF5B]-1) & 0xFF;
    if (memory[0xEF5B] === 0) {
      memory[0xEF5B] = 2;
      sprite = (sprite+1) & 0xFF;
      if (sprite === 0x93) {
        sprite = 0x90;
      }
    }
    for (var entry = 0xEF56; entry < 0xEF5A; entry += 2) {
      var x = memory[entry], y = memory[entry+1];
      this.at(x, y);
      this.enemyAAF2(memory[0xEF5A]);
      x = (x+2) & 0xFF;
      if (x >= 0xF0) {
        x = 0x08;
      }
      this.at(x, y);
      this.enemyAAF2(sprite);
      memory[entry] = x;
      this.hit8470(x, y, 0x01);
    }
    memory[0xEF5A] = sprite;
  } // walkersEF5C

  /** ★ `$F1B0`: the sound of the ball on the floor */
  soundF1B0() {
    this.soundAFB5(0x640A, 0x050A, 0x0801);
  } // soundF1B0

  /**
   * ★ `$F1C9`, rooms 5, 10, 18, 21 and 29: a ball bounces across the room
   * to the right, a point a pass, between y `$38` and `$A8` (`$F1C5`: x, y,
   * dy; the frame `($F1C8)` `$B3`-`$BA`). Five units.
   */
  ballF1C9() {
    var memory = this.memory;
    if (memory[0xF167] === 0) {
      this.setWord(0xF1C5, 0x3A64);
      this.at(0x64, 0x3A);
      memory[0xF1C7] = 4;
      this.enemyAAF2(memory[0xF1C8]);
      memory[0xF167] = 1;
      return;
    }
    var x = memory[0xF1C5], y = memory[0xF1C6];
    this.at(x, y);
    var dy = memory[0xF1C7];
    y = (y+dy) & 0xFF;
    if (y >= 0xA8 || y < 0x38) {
      dy = (-dy) & 0xFF;
      this.soundF1B0();
    }
    this.enemyAAF2(memory[0xF1C8]);
    x = (x+1) & 0xFF;
    if (x >= 0xE8) {
      x = 0x08;
      y = 0x98;
      dy = 0xFC;
    }
    this.at(x, y);
    memory[0xF1C5] = x;
    memory[0xF1C6] = y;
    memory[0xF1C7] = dy;
    var sprite = memory[0xF1C8];
    if ((x & 0x01) !== 0) {
      sprite = (sprite+1) & 0xFF;
      if (sprite === 0xBB) {
        sprite = 0xB3;
      }
      memory[0xF1C8] = sprite;
    }
    this.enemyAAF2(sprite);
    this.hit8470(x, y, 0x05);
  } // ballF1C9

  /**
   * ★ `$EBA7`, room 6: two fly-traps snap (frames `$75`-`$79`), eight
   * units each — and stand still once they were watered (`($F165)`) and
   * the bucket is carried or left in this room (`($8549)`).
   */
  trapsEBA7() {
    var memory = this.memory;
    var sprite;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      sprite = memory[0xEBA6];
      this.at(0x48, 0xA8);
      this.enemyAAF2(sprite);
      this.at(0xA8, 0xA8);
      this.enemyAAF2(sprite);
      return;
    }
    if (memory[0xF165] !== 0 && (this.carrying(0x10) || memory[0x8549] === 0x10)) {
      return;
    }
    sprite = memory[0xEBA6];
    this.at(0x48, 0xA8);
    this.enemyAAF2(sprite);
    this.at(0xA8, 0xA8);
    this.enemyAAF2(sprite);
    sprite = (sprite+1) & 0xFF;
    if (sprite === 0x7A) {
      sprite = 0x75;
    }
    memory[0xEBA6] = sprite;
    this.at(0x48, 0xA8);
    this.enemyAAF2(sprite);
    var units = this.hit8470(0x48, 0xA8, 0x08);
    this.at(0xA8, 0xA8);
    this.enemyAAF2(sprite);
    this.hit8470(0xA8, 0xA8, units);
    if (memory[0xEBA6] === 0x75) {
      this.soundAFB5(0x1408, 0x0108, 0x7F82);
    }
  } // trapsEBA7

  /**
   * ★ `$EC30`, room 15: two things at x `$70` come down a point a pass
   * from y `$46` to `$7F` (`($EC2E)`, `($EC2F)`; sprites `$7A` and `$C7`).
   * Sixteen units — none with the helmet (object `$0F`). ★ The window is
   * taken at the place before the step.
   */
  pistonsEC30() {
    var memory = this.memory;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      memory[0xEC2E] = 0x58;
      this.at(0x70, 0x58);
      this.enemyAAF2(0x7A);
      memory[0xEC2F] = 0x77;
      this.at(0x70, 0x77);
      this.enemyAAF2(0xC7);
      return;
    }
    var places = [0xEC2E, 0xEC2F], sprites = [0x7A, 0xC7];
    for (var i = 0; i < 2; i++) {
      var y = memory[places[i]];
      this.at(0x70, y);
      this.enemyAAF2(sprites[i]);
      var next = (y+1) & 0xFF;
      if (next >= 0x80) {
        next = 0x46;
      }
      memory[places[i]] = next;
      memory[0xAAEC] = next;
      this.enemyAAF2(sprites[i]);
      if (!this.carrying(0x0F)) {
        this.hit8470(0x70, y, 0x10);
      }
    }
  } // pistonsEC30

  /**
   * ★ `$E7E9`, room 16: the conveyor carries Wally to the right, 2 points a
   * pass, while he is on it (y from `$91`) — not with the conveyor control
   * (object `$12`).
   */
  conveyorE7E9() {
    var memory = this.memory;
    if (memory[0xF16B] !== 0 || this.carrying(0x12) || memory[0xAB7B] < 0x91) {
      return;
    }
    this.eraseAE3B();
    var x = (memory[0xAB7A]+2) & 0xFF;
    if (x >= 0xE8) {
      x = 0xE8;
    }
    memory[0xAB7A] = x;
    this.drawAEF8();
  } // conveyorE7E9

  /**
   * ★ `$EAD7`, room 16: the belt runs — the lines 185 and 184 of the
   * picture, every byte rolled a bit to the right.
   */
  beltEAD7() {
    var memory = this.memory;
    if (this.carrying(0x12) || memory[0xF16B] !== 0) {
      return;
    }
    var table = 0x91DD;
    for (var c = 0; c < 2; c++) {
      var line = (this.word(table)-2) & 0xFFFF;
      table -= 2;
      for (var b = 0; b < 0x20; b++) {
        var value = memory[line];
        memory[line] = ((value >> 1) | (value << 7)) & 0xFF;
        line = (line+1) & 0xFFFF;
      }
    }
  } // beltEAD7

  /**
   * ★ `$EFDF`, rooms 22 and 23: three things fly on the diagonals and turn
   * at x 8 and `$E8`, y `$30` and `$A8` (`$EFD2`: x, y, dx, dy; frames
   * `$BB`-`$BE`). One unit.
   */
  diagonalsEFDF() {
    var memory = this.memory;
    var sprite;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      sprite = memory[0xEFDE];
      this.setWord(0xEFD2, 0xA064);
      this.at(0x64, 0xA0);
      this.enemyAAF2(sprite);
      this.setWord(0xEFD6, 0x50DC);
      this.at(0xDC, 0x50);
      this.enemyAAF2(sprite);
      this.setWord(0xEFDA, 0x3A30);
      this.at(0x30, 0x3A);
      this.enemyAAF2(sprite);
      return;
    }
    sprite = (memory[0xEFDE]+1) & 0xFF;
    if (sprite === 0xBF) {
      sprite = 0xBB;
    }
    for (var entry = 0xEFD2; entry < 0xEFDE; entry += 4) {
      var x = memory[entry], y = memory[entry+1], dx = memory[entry+2], dy = memory[entry+3];
      if (x === 0x08 || x === 0xE8) {
        dx = (-dx) & 0xFF;
      }
      if (y === 0x30 || y === 0xA8) {
        dy = (-dy) & 0xFF;
      }
      this.at(x, y);
      this.enemyAAF2(memory[0xEFDE]);
      x = (x+dx) & 0xFF;
      y = (y+dy) & 0xFF;
      this.at(x, y);
      this.enemyAAF2(sprite);
      memory[entry+3] = dy;
      memory[entry+2] = dx;
      memory[entry+1] = y;
      memory[entry] = x;
      this.hit8470(x, y, 0x01);
    }
    memory[0xEFDE] = sprite;
  } // diagonalsEFDF

  /**
   * ★ `$F0AA`, room 25 (the moon): six aliens in two rows walk between x
   * `$32` and `$E8` (`$F085`: x, dx, row; the start out of `$F097`). They
   * stand `$70` down, in Wally's way — or `$30` down, above him, once the
   * laser gun (object `$0D`) is charged (`($F164)`) and carried or left
   * here (`($8582)`). Three units; ★ the window is taken at the place
   * before the step.
   */
  aliensF0AA() {
    var memory = this.memory;
    var down = 0x70;
    if (memory[0xF164] !== 0 && (this.carrying(0x0D) || memory[0x8582] === 0x0D)) {
      down = 0x30;
    }
    var entry, x, y;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      memory.copyWithin(0xF085, 0xF097, 0xF097+0x12);
      for (entry = 0xF085; entry < 0xF097; entry += 3) {
        this.at(memory[entry], (memory[entry+2]+down) & 0xFF);
        this.enemyAAF2(memory[0xF0A9]);
      }
      return;
    }
    var sprite = (memory[0xF0A9]+1) & 0xFF;
    if (sprite === 0x9B) {
      sprite = 0x99;
    }
    for (entry = 0xF085; entry < 0xF097; entry += 3) {
      x = memory[entry];
      var dx = memory[entry+1];
      y = (memory[entry+2]+down) & 0xFF;
      if (x === 0x32 || x === 0xE8) {
        dx = (-dx) & 0xFF;
        memory[entry+1] = dx;
      }
      this.at(x, y);
      this.enemyAAF2(memory[0xF0A9]);
      memory[entry] = (x+dx) & 0xFF;
      memory[0xAAEB] = memory[entry];
      this.enemyAAF2(sprite);
      this.hit8470(x, y, 0x03);
    }
    memory[0xF0A9] = sprite;
  } // aliensF0AA

  /**
   * ★ `$EDEB`, rooms 26 and 27: a thing of two sprites (`$7F`, `$80`) at x
   * `$88` waits 100 passes at y `$30` and comes down 2 points a pass to
   * `$70`, where it stays. Two units; ★ once down, the window is 16 points
   * higher than on the way.
   */
  dropperEDEB() {
    var memory = this.memory;
    var x = 0x88, y;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      memory[0xEDEA] = 0x64;
      memory[0xEDE9] = 0x30;
      y = 0x30;
    } else {
      if (memory[0xEDEA] !== 0) {
        memory[0xEDEA]--;
        return;
      }
      y = memory[0xEDE9];
      if (y === 0x70) {
        this.hit8470(x, y, 0x02);
        return;
      }
      this.at(x, y);
      this.enemyAAF2(0x7F);
      memory[0xAAEC] = (y+0x10) & 0xFF;
      this.enemyAAF2(0x80);
      y = (y+2) & 0xFF;
      memory[0xEDE9] = y;
    }
    this.at(x, y);
    this.enemyAAF2(0x7F);
    y = (y+0x10) & 0xFF;
    memory[0xAAEC] = y;
    this.enemyAAF2(0x80);
    this.hit8470(x, y, 0x02);
  } // dropperEDEB

  /**
   * ★ `$E823`, room 28: five drops fall from y `$68` to `$B0` (`$E814`: x,
   * y, speed) and start again with a speed of chance, 1 or 2. Two units;
   * the window is taken before the step.
   */
  dropsE823() {
    var memory = this.memory;
    var entry;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      for (entry = 0xE814; entry < 0xE823; entry += 3) {
        this.at(memory[entry], memory[entry+1]);
        this.enemyAAF2(0x72);
      }
      this.at(0xE0, 0x98);
      this.enemyAAF2(memory[0xE89A]);
      return;
    }
    for (entry = 0xE814; entry < 0xE823; entry += 3) {
      var x = memory[entry], y = memory[entry+1], speed = memory[entry+2];
      this.hit8470(x, y, 0x02);
      this.at(x, y);
      this.enemyAAF2(0x72);
      y = (y+speed) & 0xFF;
      if (y >= 0xB0) {
        // ★ `LD A,R` / `AND $01` / `INC A`
        speed = (this.random() & 0x01)+1;
        y = 0x68;
      }
      memory[entry+1] = y;
      memory[entry+2] = speed;
      memory[0xAAEC] = y;
      this.enemyAAF2(0x72);
    }
  } // dropsE823

  /**
   * ★ `$E89B`, room 28: the fire at the exit (x `$E0`, y `$98`, frames
   * `$81`-`$85`) — sixteen units, and out with the fire extinguisher
   * (object `$0A`).
   */
  flameE89B() {
    var memory = this.memory;
    if (this.carrying(0x0A)) {
      return;
    }
    var sprite = memory[0xE89A];
    this.at(0xE0, 0x98);
    this.enemyAAF2(sprite);
    sprite = (sprite+1) & 0xFF;
    if (sprite === 0x86) {
      sprite = 0x81;
    }
    memory[0xE89A] = sprite;
    this.enemyAAF2(sprite);
    this.hit8470(0xE0, 0x98, 0x10);
  } // flameE89B

  /**
   * ★ `$E746`, room 29: the magnetic lock — a bar of six bytes XORed
   * `$2C`, a line a call, from the line `$30` down to `$B7` (`($F166)`),
   * and back up once the magnet was used (`($E745)` = `$FF`, the action
   * 13).
   */
  lockE746() {
    var memory = this.memory;
    var line = memory[0xF166];
    if (memory[0xE745] === 0x01) {
      if (line === 0xB7) {
        return;
      }
    } else {
      if (line === 0x30) {
        return;
      }
      line = (line-1) & 0xFF;
    }
    var address = (this.word(0x906B+line*2)+0x0F) & 0xFFFF;
    var offsets = [0, 1, 3, 6, 8, 9];
    for (var i = 0; i < offsets.length; i++) {
      memory[(address+offsets[i]) & 0xFFFF] ^= 0x2C;
    }
    memory[0xF166] = (memory[0xF166]+memory[0xE745]) & 0xFF;
  } // lockE746

  /**
   * ★ `$EA4B`, room 9: the balloon at x `$18` (sprites `$73`, `$74`). With
   * the scissors (object `$11`) Wally under it (x `$18`, y `$98`) is taken
   * up 80 points, a point a delay — once (`($F176)`).
   */
  liftEA4B() {
    var memory = this.memory;
    if (memory[0xF167] === 0) {
      memory[0xF167] = 1;
      this.at(0x18, 0x80);
      this.enemyAAF2(0x73);
      memory[0xAAEC] = 0x90;
      this.enemyAAF2(0x74);
      return;
    }
    if (((0x18-memory[0xAB7A]-1) & 0xFF) < 0xFE || memory[0xAB7B] !== 0x98) {
      return;
    }
    if (!this.carrying(0x11) || memory[0xF176] !== 0) {
      return;
    }
    var y = 0x80;
    for (var i = 0; i < 0x50; i++) {
      this.at(0x18, y);
      this.enemyAAF2(0x73);
      this.at(0x18, (y-1) & 0xFF);
      this.enemyAAF2(0x73);
      this.at(0x18, (y+0x10) & 0xFF);
      this.enemyAAF2(0x74);
      this.at(0x18, (y+0x0F) & 0xFF);
      this.enemyAAF2(0x74);
      this.eraseAE3B();
      memory[0xAB7B] = (memory[0xAB7B]-1) & 0xFF;
      this.drawAEF8();
      this.delayAC3C();
      y = (y-1) & 0xFF;
    }
    memory[0xF176] = 1;
  } // liftEA4B

  // ------------------------------------------------------------ the actions 16-20

  /**
   * The actions 16-20 of a script.
   * @param {number} action
   * @param {number} hl - The script after it.
   */
  actionM4(action, hl) {
    switch (action) {
      case 16: this.rocket8BCD(0x88, 0x90CB, 0x0016); break;
      case 17: this.rocket8BCD(0x80, 0x90BB, 0x0000); break;
      case 18: this.bannisterED7F(); break;
      case 19: this.arcadeF4E1(); break;
      case 20: this.finaleB5FB(); break;
    }
  } // actionM4

  /**
   * ★ `$8B95` (the action 16) and `$8BB1` (17): the rocket flies — a strip
   * of the picture three bytes wide moves up a line, as many times as it is
   * high, so that it leaves the picture. ★ The two actions write their
   * numbers **into the operands** of the one loop `$8BCD`: the count
   * (`$8BD1`), the lines less one (`$8BD3`), the first line in the table
   * `$906B` (`$8BD6`) and the column (`$8BE0`, `$8BEB`).
   * @param {number} count - The lines of the strip.
   * @param {number} table - Its first line in the table of lines.
   * @param {number} column - Its column.
   */
  rocket8BCD(count, table, column) {
    var memory = this.memory;
    memory[0x8BD1] = count;
    memory[0x8BD3] = (count-1) & 0xFF;
    this.setWord(0x8BD6, table);
    this.setWord(0x8BE0, column);
    this.setWord(0x8BEB, column);
    // the strip takes what is drawn in it along. ★ Not in the demo: there
    // the room's routine goes on after the flight (`$8BFE` → `$F8FC`) and
    // rubs its sprites out where they were — none of them is in the strip
    // (tools/matchdemo.mjs)
    if (!this.demo) {
      this.layered.clear();
    }
    this.eraseAE3B();
    for (var c = 0; c < count; c++) {
      if (this.onScrollStep) {
        this.onScrollStep();
      }
      var line = table;
      for (var b = 0; b < count-1; b++) {
        var to = (this.word(line)+column) & 0xFFFF;
        var from = (this.word(line+2)+column) & 0xFFFF;
        line += 2;
        memory[to] = memory[from];
        memory[(to+1) & 0xFFFF] = memory[(from+1) & 0xFFFF];
        memory[(to+2) & 0xFFFF] = memory[(from+2) & 0xFFFF];
      }
    }
  } // rocket8BCD

  /**
   * ★ `$ED7F`, the action 18: Wally rides the bannister — up to y `$70`, to
   * the right edge, into room 13 at its top left, and lying down the
   * bannister there, 68 steps of 2 points right and one down.
   */
  bannisterED7F() {
    var memory = this.memory;
    for (;;) {
      this.eraseAE3B();
      memory[0xF16F] = 0x10;
      memory[0xAB7B] = (memory[0xAB7B]-2) & 0xFF;
      if (memory[0xAB7B] === 0x70) {
        break;
      }
      this.drawAEF8();
      this.delayAC3C();
    }
    for (;;) {
      memory[0xAB7A] = (memory[0xAB7A]+2) & 0xFF;
      if (memory[0xAB7A] >= 0xE8) {
        break;
      }
      this.drawAEF8();
      this.delayAC3C();
      this.eraseAE3B();
    }
    this.setWord(0xAB7A, 0x3038);
    memory[0xE538] = 0x0D;
    this.standEA22();
    memory[0xF16F] = 0x9B;
    this.changeE9F5();
    for (var i = 0; i < 0x44; i++) {
      this.eraseAE3B();
      memory[0xAB7A] = (memory[0xAB7A]+2) & 0xFF;
      memory[0xAB7B] = (memory[0xAB7B]+1) & 0xFF;
      this.drawAEF8();
      this.delayAC3C();
    }
    this.eraseAE3B();
    memory[0xF16F] = 0x10;
    this.drawAEF8();
  } // bannisterED7F

  // ------------------------------------------------------------ the game within the game

  /**
   * ★ `$F2FF`: the 24 invaders of a wave in their columns (`$F2B8`: x, y —
   * eight columns of three, `$18` points apart from x `$0A`), going right.
   */
  columnsF2FF() {
    var memory = this.memory;
    var x = 0x0A;
    for (var entry = 0xF2B8; entry < 0xF2E8; entry += 6) {
      memory[entry] = x;
      memory[entry+2] = x;
      memory[entry+4] = x;
      x = (x+0x18) & 0xFF;
    }
    memory[0xF2EA] = 0;
    memory[0xF2E9] = 1;
    memory[0xF4E0] = 0x18;
  } // columnsF2FF

  /** ★ `$F2EB`: the invaders back in their three rows, y `$38`, `$58`, `$78` */
  rowsF2EB() {
    var memory = this.memory;
    for (var entry = 0xF2B8; entry < 0xF2E8; entry += 6) {
      memory[entry+1] = 0x38;
      memory[entry+3] = 0x58;
      memory[entry+5] = 0x78;
    }
  } // rowsF2EB

  /**
   * The frame an invader is drawn in right now: the ones the round has
   * moved already (`($F38F)`) are a frame ahead.
   * @param {number} entry - Its entry in `$F2B8`.
   * @returns {number} The sprite.
   */
  invaderFrame(entry) {
    return entry >= ((this.word(0xF38F)-1) & 0xFFFF) ? this.memory[0xF38B] : this.memory[0xF38C];
  } // invaderFrame

  /**
   * ★ `$F321`: the screen of a wave — the room is 29 + the wave
   * (`($F458)`), wiped and built of the frame `$8C65` and the string
   * `$DC1C`; Wally, the invaders that are left, no explosions, no bombs.
   */
  waveF321() {
    var memory = this.memory;
    memory[0xE538] = ((((this.word(0xF458)-0xF449) & 0xFF) >> 1)+0x1D) & 0xFF;
    // the wipe takes the picture with Wally in it
    this.shown = null;
    this.wipeE21B();
    this.frame8C65();
    this.printE18F(0xDC1C, 0x0F, 0x00);
    this.drawAEF8();
    var entry;
    for (entry = 0xF2B8; entry < 0xF2E8; entry += 2) {
      if (memory[entry] === 0xFE) {
        continue;
      }
      this.at(memory[entry], memory[entry+1]);
      // ★ `$F356`: the pointer here is the entry + 2 against `($F38F)` + 1
      this.spriteAAF2(this.invaderFrame(entry));
    }
    for (entry = 0xF5A9; memory[entry] !== 0xFE; entry += 3) {
      memory[entry] = 0xFF;
    }
    for (entry = 0xF61E; entry < 0xF627; entry += 3) {
      memory[entry] = 0xFF;
    }
  } // waveF321

  /**
   * ★ `$F392`: the next invader of the round moves — a point to the side
   * (`($F2E9)`) and, in the round after one of them touched an edge, 2
   * down (`($F391)`). The end of the list ends the round: the frame goes
   * on (`($F38B)`, `($F38C)` within `($F38D)`-`($F38E)`) and, an edge
   * touched, the invaders turn. An invader down at y `$A0` takes a life;
   * two units for a touch; and with a chance of 8 in 128 it drops a bomb
   * (`$F61E`, three of them at most).
   */
  invaderF392() {
    var memory = this.memory;
    var entry = this.word(0xF38F);
    while (memory[entry] === 0xFE) {
      entry = (entry+2) & 0xFFFF;
    }
    if (memory[entry] === 0xFF) {
      this.setWord(0xF38F, 0xF2B8);
      var frame = memory[0xF38C];
      memory[0xF38B] = frame;
      frame = (frame+1) & 0xFF;
      if (frame === memory[0xF38E]) {
        frame = memory[0xF38D];
      }
      memory[0xF38C] = frame;
      memory[0xF391] = (memory[0xF2EA]*2) & 0xFF;
      if (memory[0xF391] !== 0) {
        memory[0xF2EA] = 0;
        memory[0xF2E9] = (-memory[0xF2E9]) & 0xFF;
      }
      return;
    }
    var x = memory[entry], y = memory[entry+1];
    this.setWord(0xF38F, entry+2);
    this.at(x, y);
    x = (x+memory[0xF2E9]) & 0xFF;
    memory[entry] = x;
    if (x === 0xE8 || x === 0x08) {
      memory[0xF2EA] = 1;
    }
    y = (y+memory[0xF391]) & 0xFF;
    if (y >= 0xA0) {
      memory[0xF16B] = 1;
    }
    memory[entry+1] = y;
    this.spriteAAF2(memory[0xF38B]);
    this.at(x, y);
    this.spriteAAF2(memory[0xF38C]);
    this.hit8470(x, y, 0x02);
    // ★ `LD A,R` / `CP $08`: R has seven bits
    if ((this.random() & 0x7F) >= 0x08) {
      return;
    }
    for (var bomb = 0xF61E; bomb < 0xF627; bomb += 3) {
      if (memory[bomb] === 0xFF) {
        memory[bomb] = x;
        memory[bomb+1] = y;
        var sprite = (memory[0xF448]+1) & 0xFF;
        memory[0xF448] = sprite;
        if (sprite === 0xC7) {
          sprite = 0xC0;
          memory[0xF448] = sprite;
        }
        memory[bomb+2] = sprite;
        this.spriteAAF2(sprite);
        return;
      }
    }
  } // invaderF392

  /**
   * ★ `$F45A`: a wave is shot down — the next one out of the table `$F449`
   * (the first frame and the frame after the last one of its invaders);
   * after the seventh a life comes back (three at most) and the first wave
   * is next.
   */
  nextWaveF45A() {
    var memory = this.memory;
    var wave = this.word(0xF458);
    if (memory[wave] === 0xFF) {
      if (memory[0xAB55] !== 0x03) {
        memory[0xAB55]++;
        this.lifeAB59(memory[0xAB55]);
      }
      wave = 0xF449;
    }
    memory[0xF38B] = memory[wave];
    memory[0xF38D] = memory[wave];
    memory[0xF38C] = (memory[wave]+1) & 0xFF;
    memory[0xF38E] = memory[wave+1];
    this.setWord(0xF458, wave+2);
    this.columnsF2FF();
    this.rowsF2EB();
    this.waveF321();
  } // nextWaveF45A

  /**
   * ★ `$AD57`: the jump key fires — a bullet (sprite `$BF`) 8 points above
   * Wally, when none is on its way (`($F503)`).
   */
  fireAD57() {
    var memory = this.memory;
    if (memory[0xF503] !== 0xFF) {
      return;
    }
    var x = memory[0xAB7A], y = (memory[0xAB7B]-0x08) & 0xFF;
    memory[0xF503] = x;
    memory[0xF504] = y;
    this.at(x, y);
    this.spriteAAF2(0xBF);
    this.soundAFB5(0x1E0F, 0x010F, 0x08F8);
  } // fireAD57

  /**
   * ★ `$F5F2`: an explosion at a place (`$F5A9`: x, y, frame from `$9F`),
   * if one of the six is free, and the noise `$AFE2`.
   * @param {number} x - L.
   * @param {number} y - H.
   */
  explodeF5F2(x, y) {
    var memory = this.memory;
    for (var entry = 0xF5A9; memory[entry] !== 0xFE; entry += 3) {
      if (memory[entry] === 0xFF) {
        memory[entry] = x;
        memory[entry+1] = y;
        memory[entry+2] = 0x9F;
        this.at(x, y);
        this.spriteAAF2(0x9F);
        break;
      }
    }
    this.noiseAFE2();
  } // explodeF5F2

  /** ★ `$F5BC`: the explosions go through their frames `$9F`-`$A4` */
  explosionsF5BC() {
    var memory = this.memory;
    for (var entry = 0xF5A9; memory[entry] !== 0xFE; entry += 3) {
      if (memory[entry] === 0xFF) {
        continue;
      }
      this.at(memory[entry], memory[entry+1]);
      var sprite = memory[entry+2];
      this.spriteAAF2(sprite);
      sprite = (sprite+1) & 0xFF;
      if (sprite === 0xA5) {
        memory[entry] = 0xFF;
        continue;
      }
      memory[entry+2] = sprite;
      this.spriteAAF2(sprite);
    }
  } // explosionsF5BC

  /**
   * ★ `$F4BD`: Wally at the left edge (x 8) leaves the game within the
   * game — back into room 21 and the main loop.
   */
  exitF4BD() {
    var memory = this.memory;
    if (((memory[0xAB7A]-0x08-0x01) & 0xFF) < 0xFE) {
      return;
    }
    memory[0xE538] = 0x15;
    this.setWord(0xAB7A, 0x98D0);
    this.changeE9F5();
    memory[0xF172] = 0;
    // ★ `LD SP,$0000` / `JP $B33F`
    this.arcade = false;
    throw GameRules.RESTART;
  } // exitF4BD

  /**
   * ★ `$F505`: the bullet — 3 points up a pass, gone above y `$30`. An
   * invader within 16 points of it is shot down with an explosion; the
   * last one of the wave brings the next wave (`$F45A`).
   */
  bulletF505() {
    var memory = this.memory;
    var x = memory[0xF503], y = memory[0xF504];
    if (x === 0xFF) {
      return;
    }
    for (var entry = 0xF2B8; entry < 0xF2E8; entry += 2) {
      if (memory[entry] === 0xFE) {
        continue;
      }
      if (((x-memory[entry]-0x10) & 0xFF) < 0xE0) {
        continue;
      }
      if (((y-memory[entry+1]-0x10) & 0xFF) < 0xE0) {
        continue;
      }
      this.at(x, y);
      memory[0xF503] = 0xFF;
      this.spriteAAF2(0xBF);
      var ix = memory[entry], iy = memory[entry+1];
      memory[entry] = 0xFE;
      this.at(ix, iy);
      this.spriteAAF2(this.invaderFrame(entry));
      this.explodeF5F2(ix, iy);
      memory[0xF4E0] = (memory[0xF4E0]-1) & 0xFF;
      if (memory[0xF4E0] !== 0) {
        return;
      }
      this.nextWaveF45A();
      // ★ `LD SP,$0000` / `JP $F491`
      throw GameRules.RESTART;
    }
    this.at(x, y);
    this.spriteAAF2(0xBF);
    y = (y-3) & 0xFF;
    if (y < 0x30) {
      memory[0xF503] = 0xFF;
      return;
    }
    memory[0xF504] = y;
    memory[0xAAEC] = y;
    this.spriteAAF2(0xBF);
  } // bulletF505

  /**
   * ★ `$F627`: the bombs fall 2 points a pass and explode at y `$A8`. Two
   * units.
   */
  bombsF627() {
    var memory = this.memory;
    for (var entry = 0xF61E; entry < 0xF627; entry += 3) {
      if (memory[entry] === 0xFF) {
        continue;
      }
      var x = memory[entry], y = memory[entry+1], sprite = memory[entry+2];
      this.at(x, y);
      this.spriteAAF2(sprite);
      y = (y+2) & 0xFF;
      if (y >= 0xA8) {
        memory[entry] = 0xFF;
        this.explodeF5F2(x, (y-2) & 0xFF);
        continue;
      }
      memory[entry+1] = y;
      this.at(x, y);
      this.spriteAAF2(sprite);
      this.hit8470(x, y, 0x02);
    }
  } // bombsF627

  /**
   * ★ `$F593`: the delay of the game within the game — the fewer invaders
   * are left (`($F4E0)`), the longer, so that the pass keeps its length.
   */
  delayF593() {
    if (this.onArcadeDelay) {
      this.onArcadeDelay(this.memory[0xF4E0]);
    }
  } // delayF593

  /**
   * ★ `$F4E1`, the action 19: into the game within the game — Wally at x
   * `$10`, a wave built, and the loop `$F491` in the place of the main
   * one. The jump key fires from now on (`($F172)`).
   */
  arcadeF4E1() {
    var memory = this.memory;
    this.setWord(0xAB7A, 0x9810);
    this.standEA22();
    this.columnsF2FF();
    this.rowsF2EB();
    this.waveF321();
    memory[0xF172] = 1;
    memory[0xF503] = 0xFF;
    // ★ `LD SP,$0000` / `JP $F491`
    this.arcade = true;
    throw GameRules.RESTART;
  } // arcadeF4E1

  /**
   * ★ `$BEC3`: a life was lost in the game within the game — the invaders
   * go back up and the wave is drawn again.
   */
  arcadeBEC3() {
    this.rowsF2EB();
    this.waveF321();
    this.arcade = true;
  } // arcadeBEC3

  /**
   * ★ `$F491`: a pass of the game within the game — Wally, six invaders,
   * the explosions, the way out, the bullet, the bombs, the delay, the
   * loss of a life.
   */
  passF491() {
    this.wallyAB7C();
    this.stepsAEB7();
    for (var i = 0; i < 6; i++) {
      this.invaderF392();
    }
    this.explosionsF5BC();
    this.exitF4BD();
    this.bulletF505();
    this.bombsF627();
    this.delayF593();
    this.lifeBDA0();
  } // passF491

  // ------------------------------------------------------------ the ends

  /**
   * ★ `$C09C`: a character of the text set `$C18B`, 8 x 16 — every line
   * twice — with its attribute in two cells.
   * @param {number} code - A.
   * @param {number} row - D.
   * @param {number} col - E.
   * @param {number} attribute - C.
   */
  charC09C(code, row, col, attribute) {
    var memory = this.memory;
    var cell = (0x5800+row*32+col) & 0xFFFF;
    memory[cell] = attribute;
    memory[(cell+0x20) & 0xFFFF] = attribute;
    var table = (0x906B+row*16) & 0xFFFF;
    var glyph = (0xC18B+code*8) & 0xFFFF;
    for (var line = 0; line < 8; line++) {
      memory[(this.word(table)+col-2) & 0xFFFF] = memory[glyph];
      memory[(this.word(table+2)+col-2) & 0xFFFF] = memory[glyph];
      table = (table+4) & 0xFFFF;
      glyph = (glyph+1) & 0xFFFF;
    }
  } // charC09C

  /**
   * ★ `$E1D0`: prints a string in the tall characters — `$FF` ends, `$FE a`
   * sets the attribute, `$FC dx dy` moves.
   * @param {number} address - HL.
   * @param {number} row - D.
   * @param {number} col - E.
   */
  printE1D0(address, row, col) {
    var memory = this.memory;
    for (;;) {
      var code = memory[address];
      address = (address+1) & 0xFFFF;
      if (code === 0xFF) {
        return;
      }
      if (code === 0xFE) {
        this.attribute = memory[address];
        address = (address+1) & 0xFFFF;
        continue;
      }
      if (code === 0xFC) {
        col = (col+memory[address]) & 0xFF;
        row = (row+memory[(address+1) & 0xFFFF]) & 0xFF;
        address = (address+2) & 0xFFFF;
        continue;
      }
      this.charC09C(code, row, col, this.attribute);
      col = (col+1) & 0xFF;
    }
  } // printE1D0

  /**
   * ★ `$84F4`: the percentage, BCD — the worth (`$8491`, the second byte of
   * a pair) of every object that was carried and one for every room that
   * was visited (`$84D1`). ★ It counts the marks of the objects down while
   * it reads them.
   * @returns {number} A.
   */
  percent84F4() {
    var memory = this.memory;
    var sum = 0;
    var address = 0x8491;
    var i;
    for (i = 0; i < 0x20; i++) {
      memory[address] = (memory[address]-1) & 0xFF;
      if (memory[address] === 0) {
        sum = GameRules.addDaa(sum, memory[address+1]);
      }
      address += 2;
    }
    for (i = 0; i < 0x1E; i++) {
      sum = GameRules.addDaa(sum, memory[address]);
      address++;
    }
    return sum;
  } // percent84F4

  /**
   * ★ `$B210`: the steps (`$84EF`, eight digits without the noughts at the
   * head) and the percentage — 100 when the sum with `($84F3)`, which the
   * finale makes 1, comes to 99.
   */
  statsB210() {
    var memory = this.memory;
    var col = 0x08;
    var steps = 0;
    for (var i = 0; i < 4; i++) {
      var value = memory[0x84F2-i];
      var digits = [value >> 4, value & 0x0F];
      for (var k = 0; k < 2; k++) {
        steps = steps*10+digits[k];
        if (digits[k] !== 0 || memory[0xB20F] !== 0) {
          // ★ a nought after the first digit: A holds the flag `($B20F)`
          // = 1 by then, and the original prints `1` (250 paces read 251)
          this.charC09C((digits[k] !== 0 ? digits[k] : 1)+0x30, 0x07, col, 0x46);
          memory[0xB20F] = 1;
        }
        col++;
      }
    }
    memory[0xB20F] = 0;
    var bonus = memory[0x84F3];
    var percent = GameRules.addDaa(this.percent84F4(), bonus);
    if (percent === 0x99) {
      this.charC09C(0x31, 0x10, 0x0E, 0x47);
      this.charC09C(0x30, 0x10, 0x0F, 0x47);
      this.charC09C(0x30, 0x10, 0x10, 0x47);
      this.result = {percent: 100, steps: steps};
      return;
    }
    memory[0x84F3] = percent;
    this.charC09C((percent >> 4)+0x30, 0x10, 0x0E, 0x47);
    this.charC09C((percent & 0x0F)+0x30, 0x10, 0x0F, 0x47);
    this.result = {percent: (percent >> 4)*10+(percent & 0x0F), steps: steps};
  } // statsB210

  /** ★ `$B1A3`: the original waits for all keys up and for a key */
  keyB1A3() {
    if (this.onKeyWait) {
      this.onKeyWait();
    }
  } // keyB1A3

  /**
   * ★ `$B293`: no life is left — `YOU DIPSTICK! …` and a key; then the
   * steps and the percentage (`$B2B3`).
   */
  endB293() {
    this.clearAFA0();
    this.printE1D0(0xB0D1, 0x00, 0x00);
    this.won = false;
    this.end = 'text';
    this.shown = null;
    this.keyB1A3();
    throw GameRules.RESTART;
  } // endB293

  /**
   * ★ `$B2A4`: Wally is awake — `CONGRATULATIONS! …` and a key; then the
   * steps and the percentage.
   */
  endB2A4() {
    this.clearAFA0();
    this.printE1D0(0xB00E, 0x00, 0x00);
    this.won = true;
    this.end = 'text';
    this.shown = null;
    this.keyB1A3();
    throw GameRules.RESTART;
  } // endB2A4

  /**
   * ★ `$B2B3`: `WALLY HAS WALKED … PACES AND HAS SOLVED … % OF THE
   * ADVENTURE`.
   */
  statsB2B3() {
    this.clearAFA0();
    this.printE1D0(0xB1C6, 0x02, 0x08);
    this.statsB210();
  } // statsB2B3

  /**
   * The key the screens of the end wait for (`$B1A3`): after the text the
   * steps and the percentage, after them the game is over — ★ the original
   * goes to its title (`$B2C5`).
   */
  endKey() {
    if (this.end === 'text') {
      this.statsB2B3();
      this.end = 'stats';
      this.keyB1A3();
    } else if (this.end === 'stats') {
      this.end = 'title';
      this.gameOver = true;
    }
  } // endKey

  /**
   * ★ The three characters `$B6DF` (`$10`-`$12`), `$B6ED` (blank) and
   * `$B6F8` (`$13`-`$15`) put in the place of the codes `$FE`, `$FD` and
   * `$FB` of an item of the finale: two of them at the columns + 2 and
   * + 3, and the third is left to the caller — who puts it 2 further.
   * @returns {Object} {code, col} as the routine leaves A and E.
   */
  finaleCode(code, row, col, attribute) {
    var first;
    if (code === 0xFE) {
      first = 0x10;
    } else if (code === 0xFD) {
      this.charC100(0x00, row, (col+2) & 0xFF, attribute);
      this.charC100(0x00, row, (col+3) & 0xFF, attribute);
      return {code: 0x00, col: (col+3) & 0xFF};
    } else if (code === 0xFB) {
      first = 0x13;
    } else {
      return {code: code, col: col};
    }
    this.charC100(first, row, (col+2) & 0xFF, attribute);
    this.charC100(first+1, row, (col+3) & 0xFF, attribute);
    return {code: first+2, col: (col+3) & 0xFF};
  } // finaleCode

  /**
   * ★ `$B63F`: a step of the finale — ten items (`$B706`: the start, the
   * place and the end of a list of triples character, column, row; an
   * attribute), each of them two triples further: one rubs the last
   * picture out, the other draws the next. An item at its end starts again
   * in a colour of chance (not blue) with a sound.
   */
  finaleB63F() {
    var memory = this.memory;
    for (var item = 0xB706; item < 0xB706+10*7; item += 7) {
      var place = (this.word(item+2)+6) & 0xFFFF;
      if (place === this.word(item+4)) {
        var colour;
        do {
          // ★ `LD A,R` / `AND $07`
          colour = this.random() & 0x07;
        } while (colour === 0x01);
        memory[item+6] = colour | 0x40;
        place = this.word(item);
        this.setWord(item+2, place);
        this.soundAFB5(0x320A, 0x0114, 0x7698);
      } else {
        this.setWord(item+2, place);
      }
      var attribute = memory[item+6];
      for (var k = 0; k < 2; k++) {
        var drawn = this.finaleCode(memory[place], memory[(place+2) & 0xFFFF], memory[(place+1) & 0xFFFF], attribute);
        this.charC100(drawn.code, memory[(place+2) & 0xFFFF], (drawn.col+2) & 0xFF, attribute);
        place = (place+3) & 0xFFFF;
      }
      if (this.onFinaleItem) {
        this.onFinaleItem();
      }
    }
  } // finaleB63F

  /**
   * ★ `$B5FB`, the action 20: the alarm clock rings — 25 times two sounds
   * and two delays — the room is wiped, the clock printed (`$BD3A`) and
   * 184 steps of the finale follow; then `$B2A4`.
   */
  finaleB5FB() {
    var memory = this.memory;
    this.eraseAE3B();
    memory[0x84F3] = 1;
    var i;
    for (i = 0; i < 0x19; i++) {
      this.soundAFB5(0x020F, 0x1902, 0x6401);
      this.delayAC3C();
      this.soundAFB5(0x050F, 0x1902, 0x6401);
      this.delayAC3C();
    }
    this.wipeE21B();
    this.printE18F(0xBD3A, 0x16, 0x0E);
    for (i = 0; i < 0xB8; i++) {
      if (this.onFinaleStep) {
        this.onFinaleStep();
      }
      this.finaleB63F();
    }
    this.endB2A4();
  } // finaleB5FB

  // ------------------------------------------------------------ the demo

  /**
   * ★ `$F80E`: the original's demo starts — the title jumps here when its
   * tune has played out with no key. The picture is cleared, the panel
   * printed with the lives and the glass **as the memory has them** (no
   * `$F178`: nothing of a game is set up), `($F16B)` = 1 so that nothing
   * hurts Wally, `($8210)` = 1 (no energy is lost, the rocket comes back
   * here) and the script `$F905` begins. ★ The border goes black.
   */
  demoF80E() {
    var memory = this.memory;
    this.arcade = false;
    this.end = null;
    this.won = false;
    this.result = null;
    this.gameOver = false;
    this.shown = null;
    this.demo = true;
    this.demoOver = false;
    this.clearAFA0();
    this.printE18F(0x826C, 0, 1);
    this.livesAB6A();
    this.glass83C2();
    memory[0xF16B] = 1;
    memory[0x8210] = 1;
    memory[0xF80D] = 0;
    this.setWord(0x820E, 0xF905);
  } // demoF80E

  /**
   * ★ `$F834`: a pass of the demo's loop, a byte of the script `($820E)`
   * a pass —
   *
   * - `$FF room x y`: the room is built and Wally stands at x, y;
   *   `$FF $FF`: the end, the original goes back to its title
   * - 0 a step to the left, 1 a step to the right, `$FE` and `$FD` the
   *   rocket of the actions 16 and 17, anything else a jump in the
   *   direction of the last step
   *
   * ★ A fall and a jump under way do not take a byte: the pass reads one
   * and leaves the pointer where it was — and when a jump ends the pointer
   * goes on by one, so **the byte after a jump is never done**. After
   * Wally the room's routine `$E735` and the delay `$AC3C`; no steps
   * counted, no life lost, no food, no script of the room. ★ The original
   * looks at the keyboard first (any key: its menu, `$B2FB`) — here that
   * is the caller's.
   */
  passF834() {
    var memory = this.memory;
    var hl = this.word(0x820E);
    var code = memory[hl];
    hl = (hl+1) & 0xFFFF;
    if (code === 0xFF) {
      var room = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (room === 0xFF) {
        // `JP $B2C5`
        this.demoOver = true;
        return;
      }
      memory[0xE538] = room;
      var x = memory[hl], y = memory[(hl+1) & 0xFFFF];
      this.setWord(0x820E, (hl+2) & 0xFFFF);
      memory[0xAB7A] = x;
      memory[0xAB7B] = y;
      this.standEA22();
      this.changeE9F5();
    } else {
      // `$F865`: what is under his feet, as `$AB7C` reads it
      if (memory[0xAEF7] === 0) {
        memory[0xAB79] = this.attributeC07E((memory[0xAB7A]+0x08) & 0xFF, (memory[0xAB7B]+0x20) & 0xFF);
        memory[0xAB78] = memory[0xAE35];
      } else {
        memory[0xAB78] = memory[0xAE38];
        memory[0xAB79] = memory[0xAE38];
      }
      if (memory[0xF16E] === 0 && memory[0xAB79] !== 0x45 && memory[0xAB79] !== 0x42) {
        memory[0xF170] = 1;
      }
      if (memory[0xF170] !== 0) {
        this.fallAC4A();
      } else if (memory[0xF16E] !== 0) {
        this.jumpAC8E();
        if (memory[0xF16E] === 0) {
          this.setWord(0x820E, (this.word(0x820E)+1) & 0xFFFF);
        }
      } else {
        this.setWord(0x820E, hl);
        if (code === 0x00) {
          // ★ `$ADC8`: the step to the left, past its `CALL $FC62`
          memory[0xF16D] = 0xFF;
          this.stepADBE();
        } else if (code === 0x01) {
          memory[0xF16D] = 0x01;
          this.stepADBE();
        } else if (code === 0xFE) {
          // ★ `$8B95`; `$8BFE` sends the demo back to `$F8FC`
          this.rocket8BCD(0x88, 0x90CB, 0x0016);
        } else if (code === 0xFD) {
          this.rocket8BCD(0x80, 0x90BB, 0x0000);
        } else {
          // ★ `$AC78`: a jump begins, past the game within the game
          this.energyFC62();
          var direction = memory[0xF16D];
          if (direction === 0) {
            direction = memory[0xAC49];
            memory[0xF16D] = direction;
          }
          memory[0xF16E] = direction;
          memory[0xF171] = 0;
          this.jumpAC8E();
        }
      }
    }
    // `$F8FC`
    this.roomRoutineE735();
    this.delayAC3C();
  } // passF834

  // ------------------------------------------------------------ the loops

  /**
   * A pass of the loop that runs — `$B33F`, `$F491` of the game within
   * the game, or `$F834` of the demo. Nothing happens once the game has come to its end
   * ({@link GameRules#endKey} goes on from there).
   */
  pass() {
    if (this.end || this.demoOver) {
      return;
    }
    try {
      if (this.demo) {
        this.passF834();
      } else if (this.arcade) {
        this.passF491();
      } else {
        this.passB33F();
      }
    } catch (error) {
      if (error !== GameRules.RESTART) {
        throw error;
      }
    }
  } // pass

  /**
   * The start of a game ({@link GameLogic#startB301}).
   */
  startB301(room, x, y, prepare) {
    this.arcade = false;
    this.end = null;
    this.won = false;
    this.result = null;
    this.demo = false;
    this.demoOver = false;
    super.startB301(room, x, y, prepare);
  } // startB301

} // GameRules

/**
 * ★ What the original takes where it has no delay `$AC3C`, measured
 * (tools/tracerules.py; tools/matchrules.mjs holds the numbers against the
 * records): a line of the rocket's strip and an item of the finale, in T.
 */
GameRules.SCROLL_STEP_T = 31758;
GameRules.FINALE_ITEM_T = 29913;

/**
 * ? The remake's own bytes in the place of the program's instructions the
 * noise `$AFE2` takes its pulses from (the `filler` of data/zx/sound.json:
 * a key and a length only — the data carry none of the program): a fixed
 * xorshift, the same in every game. To be called before the data files are
 * loaded, so that the state the original keeps in the operands of its
 * instructions stays what the data say. The tools put the original's bytes
 * there instead (tools/matchsound.mjs).
 * @param {Uint8Array} memory - The 64 KB of the machine.
 * @param {Object[]} ranges - `{key, length}`; the key's place is in
 * `RoomRenderer.MEMORY`.
 */
GameRules.fillNoise = function(memory, ranges) {
  var x = 0x50594A41;
  for (var r = 0; r < ranges.length; r++) {
    var from = RoomRenderer.address(ranges[r].key);
    for (var address = from; address < from+ranges[r].length; address++) {
      x ^= x << 13;
      x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5;
      x >>>= 0;
      memory[address] = (x >>> 8) & 0xFF;
    }
  }
}; // fillNoise

/** ★ `LD SP,$0000` and a jump into a loop: the rest of the pass is dropped */
GameRules.RESTART = {restart: true};

if (typeof self !== 'undefined') { self.GameRules = GameRules; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameRules; }
