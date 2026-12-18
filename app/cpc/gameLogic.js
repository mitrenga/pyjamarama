// classic script (importScripts): no import, no export — R-001
// begin code

/**
 * The game of the Amstrad CPC original over the original's memory:
 * **CPC-M3, the game without the enemies**, and the original's demo (the
 * operator, 2026-12-14: the title, its tune and its demo for the CPC
 * version too) with the routines of the thirteen rooms it goes through.
 *
 * ★ The main loop (`$341F`, `pass341F`): `KM RESET`, Wally (`$5875`),
 * `KM RESET`, the steps (`$3108`), the loss of a life (`$3E50`), the
 * room's object let go (`$2A77`), the rooms and objects seen (`$24D4`),
 * the room's routine (`$464E`), the wait for the frame (`$5FB7`), the ESC
 * key (`$35A6`), the food (`$4E3E`) and the room's script (`$2BF7`: ten
 * conditions, the actions 0 to 17 — the things swapped, the ways out,
 * the flags of the vessels, the lift's stations, the scrolled strip — and
 * the guard of a way out, `$4023`). ? Without the enemies (`enemies`
 * false, what tools/cpc/tracephysics.py records with a `RET` at `$464E`
 * and at `$4E3E`) the room's routine and the food do nothing; the
 * routines of the other seventeen rooms, the food, the ride (action 18),
 * the game within the game (19) and the finale (20) are CPC-M4 and
 * CPC-M5. tools/cpc/matchphysics.mjs holds every pass against the
 * original.
 *
 * ★ The original's demo (`$3509`) is the game played by a script: the
 * state of a new game, room 1, and a loop of its own (`$3533`) that takes
 * a byte of the script `$3609` a pass in the place of the keyboard — 0
 * nothing (a frame's wait more), 1 left, 2 right, 3 jump, `$FF` a room and
 * a place for Wally, `$FE` / `$FC` the lift of a room (a strip of the
 * screen scrolled up, `$2B80` / `$2B9C`), `$FD` the end — and then runs
 * **the game's own routines**: Wally (`$5875`), the room's routine
 * (`$464E`) and the wait for the frame (`$5FB7`). A full glass of milk
 * costs a life as in the game (`$3E55`). The game's sounds are off
 * (`($34E1)` = 1 skips `SOUND QUEUE` in `$20ED`); the title's tune plays
 * on from the firmware's ticker.
 *
 * So what is here of the game is what the demo runs, routine by routine
 * and whole: Wally's walk, jump and fall — ★ **he feels the floor in the
 * video memory**, the left pixels of two bytes under his feet being pen 2
 * or pen 3 (`$08`, `$88`) —, his blinking (★ the register R, the
 * original's only chance), the steps counted in BCD, the glass that fills
 * with time and with every touch of an enemy (`$2429`), the loss of a
 * life, and the routines of the thirteen rooms the demo goes through (1,
 * 3, 6, 7, 11, 12, 18, 19, 20, 21, 22, 24, 25). ? The routines of the
 * other rooms and the game within the game throw
 * `GameLogic.NOT_CONVERTED`, and tools/cpc/matchdemo.mjs holds every pass
 * of the demo against the original:
 * every byte the original wrote, the whole video memory, the pens and the
 * calls of the firmware in their order.
 *
 * What the original does with the machine is handed in:
 *
 * - `random()` — a byte in the place of `LD A,R`
 * - `onFlyback()` — `MC WAIT FLYBACK`: the original waits for the next
 *   frame here, with the screen as it is
 * - `onScroll()` — a line of the lift's strip has been scrolled
 * - `onSound(address)` — `SOUND QUEUE` with the block at the address
 *   (CPC-M6; never in the demo)
 * - `onKey(key)` — `KM TEST KEY`: whether the key of the firmware's
 *   number is down
 * - `onActionM4(action)` — ? a script has come to an action of CPC-M4
 *
 * ★ Where the original throws its stack away and jumps back to its loop
 * (`LD SP,$A8DC` / `JP $341F`: a lost life, the guard), the conversion
 * throws `GameLogic.RESTART`; `pass341F()` catches it.
 */
class GameLogic extends RoomRenderer {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    this.random = function() { return 0; };
    this.onFlyback = null;
    this.onScroll = null;
    this.onSound = null;
    this.onKey = null;
    this.onActionM4 = null;
    // ? the routines of the rooms and the food run (false: CPC-M3, the
    // game without the enemies)
    this.enemies = true;
    // the lives are gone (`$3380`); ? ESC was pressed (`$35B4`)
    this.gameOver = false;
    this.escaped = false;
    // the demo runs; its script is over
    this.demo = false;
    this.demoOver = false;
  } // constructor

  // -------------------------------------------------------------- firmware

  /** ★ `MC WAIT FLYBACK` (`$BD19`) */
  flybackBD19() {
    this.calls.push([0xBD19]);
    if (this.onFlyback) {
      this.onFlyback();
    }
  } // flybackBD19

  /** ★ `$5FB7`: the wait for the frame flyback and a short loop after it */
  wait5FB7() {
    this.flybackBD19();
  } // wait5FB7

  /**
   * ★ `$20ED`: a sound of the game — `SOUND QUEUE` with the block at HL,
   * unless the demo runs (`($34E1)`).
   */
  sound20ED(hl) {
    if (this.memory[0x34E1] == 0) {
      this.calls.push([0xBCAA, hl]);
      if (this.onSound) {
        this.onSound(hl);
      }
    }
  } // sound20ED

  /**
   * ★ `KM TEST KEY` (`$BB1E`).
   * @param {number} a - A: the key's number (the row of the matrix times 8, and the bit).
   * @returns {boolean} Whether it is down.
   */
  testKeyBB1E(a) {
    this.calls.push([0xBB1E, a]);
    return this.onKey ? !!this.onKey(a) : false;
  } // testKeyBB1E

  /** the keys of a control one after another, until one is down */
  anyKey(keys) {
    for (var i = 0; i < keys.length; i++) {
      if (this.testKeyBB1E(keys[i])) {
        return true;
      }
    }
    return false;
  } // anyKey

  // ----------------------------------------------------------------- Wally

  /**
   * ★ `$5BC4`: a half of Wally — a sprite of 16 lines, six bytes a line,
   * XORed into the screen at x `($5C23)`, y `($5C24)`; the shape is 96
   * bytes at `$0041` + 96·A, whole bytes of the screen (the table the
   * program's start unpacks).
   */
  sprite5BC4(a) {
    var memory = this.memory;
    var hl = (0x0041+96*a) & 0xFFFF;
    var c = memory[0x5C23] >> 1;
    var table = (this.word(0x5C24)*2+0xA2D5) & 0xFFFF;
    for (var row = 0; row < 16; row++) {
      var de = (this.word(table)+c) & 0xFFFF;
      // `($5813)` is left at the high byte of the line's address
      this.setWord(0x5813, table+1);
      for (var i = 0; i < 6; i++) {
        memory[(de+i) & 0xFFFF] ^= memory[(hl+i) & 0xFFFF];
      }
      hl = (hl+6) & 0xFFFF;
      table = (table+2) & 0xFFFF;
    }
  } // sprite5BC4

  /** the shape of Wally's upper half: `($51B4)`, or — `($51B8)` — the one with his eyes shut */
  head() {
    var memory = this.memory;
    var a = memory[0x51B4];
    if (memory[0x51B8] != 0) {
      a = (a+(a < 0x10 ? 0x3E : 0x2F)) & 0xFF;
    }
    return a;
  } // head

  /** ★ `$5815`: Wally XORed at `($5873)` — two halves, the lower one the shape `($51B4)` + 1 */
  wally5815() {
    var memory = this.memory;
    var hl = this.word(0x5873);
    this.setWord(0x5C23, hl);
    this.sprite5BC4(this.head());
    memory[0x5C24] = ((hl >> 8)+0x10) & 0xFF;
    this.sprite5BC4((memory[0x51B4]+1) & 0xFF);
  } // wally5815

  /**
   * ★ `$5C26`: the same after a wait for the frame — the routine that
   * takes Wally off the screen before he moves; his eyes follow `($51B9)`
   * from the next drawing on.
   * @returns {number} HL: `($5873)`.
   */
  wally5C26() {
    var memory = this.memory;
    var hl = this.word(0x5873);
    this.setWord(0x5C23, hl);
    var a = this.head();
    this.flybackBD19();
    this.sprite5BC4(a);
    memory[0x5C24] = ((hl >> 8)+0x10) & 0xFF;
    this.sprite5BC4((memory[0x51B4]+1) & 0xFF);
    memory[0x51B8] = memory[0x51B9];
    return hl;
  } // wally5C26

  /** ★ `$49AC`: Wally as he comes into a room — standing, facing the room's middle */
  enter49AC() {
    var memory = this.memory;
    memory[0x51B4] = 0;
    memory[0x51B8] = 0;
    memory[0x51B9] = 0;
    memory[0x51B5] = 0;
    memory[0x51B2] = 0;
    memory[0x51B3] = 0;
    memory[0x599C] = 0xFF;
    if (memory[0x5873] < 0x4B) {
      memory[0x51B4] = 0x10;
      memory[0x599C] = 1;
    }
  } // enter49AC

  /** ★ `$5875`: Wally's pass; when he has not moved, a frame's wait in the place of the one of his drawing */
  wally5875() {
    var hl = this.word(0x5873);
    this.setWord(0x588D, hl);
    this.wally588F();
    if (this.word(0x5873) == hl) {
      this.wait5FB7();
    }
  } // wally5875

  /** is the byte a floor: the left pixel in pen 2 or pen 3 */
  static floor(a) {
    return a == 0x08 || a == 0x88;
  } // floor

  /**
   * ★ `$588F`: Wally — what is under his feet, then the jump under way,
   * the fall, or the keys.
   */
  wally588F() {
    var memory = this.memory;
    var e = memory[0x5873];
    var d = memory[0x5874];
    // the line 32 under his top, and the one three lower
    var table = ((((d+0x20) & 0xFF)*2)+0xA2D5) & 0xFFFF;
    var bc = this.word(table);
    this.setWord(0x5813, table+6);
    e = ((e >> 1)+4) & 0xFF;
    memory[0x5871] = memory[(bc+e) & 0xFFFF] & 0xAA;
    memory[0x5872] = memory[(this.word(table+6)+e-2) & 0xFFFF] & 0xAA;

    if (memory[0x51B3] != 0) {
      this.jump59EF();
      return;
    }
    if (memory[0x51B5] != 0) {
      this.fall599D();
      return;
    }
    if (!GameLogic.floor(memory[0x5872]) && !GameLogic.floor(memory[0x5871])) {
      // `$58F3`: nothing under him
      memory[0x51B5] = 1;
      this.fall599D();
      return;
    }
    // `$58FB`: on the floor — the jump
    if (memory[0x34DC] != 0 || (memory[0x34E1] == 0 && this.anyKey(GameLogic.KEYS_JUMP))) {
      this.jump59D4();
      return;
    }
    this.keys591F();
  } // wally588F

  /** ★ `$591F`: the keys of the walk — right, then left */
  keys591F() {
    var memory = this.memory;
    memory[0x51B2] = 0;
    if (memory[0x34DB] != 0 || (memory[0x34E1] == 0 && this.anyKey(GameLogic.KEYS_RIGHT))) {
      memory[0x51B2] = 1;
      memory[0x599C] = 1;
      this.walk5B54();
      return;
    }
    if (memory[0x34DA] != 0 || (memory[0x34E1] == 0 && this.anyKey(GameLogic.KEYS_LEFT))) {
      memory[0x51B2] = 0xFF;
      memory[0x599C] = 0xFF;
      this.walk5B54();
    }
  } // keys591F

  /** ★ `$599D`: the fall — four lines a pass until a floor at a line that is a multiple of eight */
  fall599D() {
    var memory = this.memory;
    if ((GameLogic.floor(memory[0x5872]) || GameLogic.floor(memory[0x5871])) && (memory[0x5874] & 7) == 0) {
      memory[0x51B5] = 0;
      return;
    }
    var hl = this.wally5C26();
    memory[0x5874] = ((hl >> 8)+4) & 0xFF;
    this.wally5815();
  } // fall599D

  /** ★ `$59D4`: a jump starts — in the way he walks, or the way he faces */
  jump59D4() {
    var memory = this.memory;
    if (memory[0x51B7] != 0) {
      this.fire5ADD();
      return;
    }
    if (memory[0x51B2] == 0) {
      memory[0x51B2] = memory[0x599C];
    }
    memory[0x51B3] = memory[0x51B2];
    memory[0x51B6] = 0;
    this.jump59EF();
  } // jump59D4

  /** ★ `$5ADD`: the jump key in the game within the game is the fire. ? CPC-M4 (gameRules.js) */
  fire5ADD() {
    throw new Error(GameLogic.NOT_CONVERTED+': $5ADD');
  } // fire5ADD

  /**
   * ★ `$59EF`: a step of the jump — twelve of them out of the table
   * `$584C` (dx, dy, shape); on the way down a floor under a line that is a
   * multiple of eight stops the movement, not the jump.
   */
  jump59EF() {
    var memory = this.memory;
    var right = memory[0x51B2] == 1;
    memory[0x51B9] = 0;
    var entry = 0x584C+3*memory[0x51B6];
    var e = memory[entry];
    var d = memory[entry+1];
    var b = memory[entry+2];
    var hl;
    if (!((d-1) & 0x80) && (GameLogic.floor(memory[0x5872]) || GameLogic.floor(memory[0x5871]))
        && (memory[0x5874] & 7) == 0) {
      this.wally5C26();
    } else {
      hl = this.wally5C26();
      var h = ((hl >> 8)+d) & 0xFF;
      var l = hl & 0xFF;
      if (right) {
        l = (l+e) & 0xFF;
        if (l >= 0x91) {
          l = 0x91;
        }
      } else {
        l = (l-e) & 0xFF;
        if (l < 4) {
          l = 4;
        }
      }
      this.setWord(0x5873, h << 8 | l);
    }
    memory[0x51B4] = (b+(right ? 0x30 : 0x20)) & 0xFF;
    this.wally5815();
    memory[0x51B6] = (memory[0x51B6]+1) & 0xFF;
    if (memory[0x51B6] != 0x0C) {
      return;
    }
    memory[0x51B2] = 0;
    memory[0x51B3] = 0;
    this.step3121();
  } // jump59EF

  /**
   * ★ `$3108`: the steps — one is counted when Wally comes to a shape
   * of standing (0, 8, `$10`, `$18`) from another (`($A861)`).
   */
  steps3108() {
    var memory = this.memory;
    if ((memory[0x51B4] & 0xE7) != 0) {
      memory[0xA861] = 0;
      return;
    }
    if (memory[0xA861] != 0) {
      return;
    }
    memory[0xA861] = 1;
    this.step3121();
  } // steps3108

  /** ★ `$3121`: a step — its sound, and the steps counted in BCD (`$24B5`, eight digits) */
  step3121() {
    var memory = this.memory;
    this.sound20ED(0xA83D);
    var carry = 1;
    for (var hl = 0x24B5; hl < 0x24B9; hl++) {
      var low = (memory[hl] & 0x0F)+carry;
      var high = memory[hl] >> 4;
      carry = 0;
      if (low > 9) {
        low -= 10;
        high++;
      }
      if (high > 9) {
        high -= 10;
        carry = 1;
      }
      memory[hl] = high << 4 | low;
    }
  } // step3121

  /**
   * ★ `$5B54`: a step of the walk — two pixels, the next of the eight
   * shapes of the way he walks.
   */
  walk5B54() {
    var memory = this.memory;
    this.time57F2();
    var a = memory[0x51B4];
    this.blink5B0D(a);
    var hl, l;
    if (memory[0x51B2] == 1) {
      // `$5B91`: right, the shapes `$10`-`$1E`
      if (a < 0x10) {
        memory[0x51B9] = 0;
        a = 0x10;
      } else {
        a += 2;
        if (a >= 0x20) {
          memory[0x51B9] = 0;
          a = 0x10;
        }
      }
      hl = this.wally5C26();
      memory[0x51B4] = a;
      l = ((hl & 0xFF)+2) & 0xFF;
      if (l >= 0x91) {
        l = 0x91;
      }
    } else {
      // left, the shapes 0-`$0E`
      a = (a+2) & 0xFF;
      if (a >= 0x10) {
        memory[0x51B9] = 0;
        a = 0;
      }
      hl = this.wally5C26();
      memory[0x51B4] = a;
      l = ((hl & 0xFF)-2) & 0xFF;
      if (l < 4) {
        l = 4;
      }
    }
    this.setWord(0x5873, (hl & 0xFF00) | l);
    this.wally5815();
  } // walk5B54

  /**
   * ★ `$5B0D`: Wally's eyes. A counter `($5B0C)` runs down a step of the
   * walk at a time; at nought the first shape of a walk shuts the eyes
   * (`($51B9)` = 1) and the seventh opens them and draws the next count
   * from the register R.
   * @param {number} a - The shape he has.
   */
  blink5B0D(a) {
    var memory = this.memory;
    if (memory[0x5B0C] != 0) {
      memory[0x5B0C]--;
      return;
    }
    if (a == 0x00 || a == 0x10) {
      memory[0x51B9] = 1;
    } else if (a == 0x0C || a == 0x1C) {
      memory[0x51B9] = 0;
      memory[0x5B0C] = this.random() & 0x1F;
    }
  } // blink5B0D

  /** ★ `$57F2`: time — every 300 steps of the walk a line of milk */
  time57F2() {
    var hl = (this.word(0x57F0)-1) & 0xFFFF;
    this.setWord(0x57F0, hl);
    if (hl == 0) {
      this.setWord(0x57F0, 0x012C);
      this.fill2378(1);
    }
  } // time57F2

  // ----------------------------------------------------------------- glass

  /**
   * ★ `$2378`: the glass fills — B lines of the full glass's picture
   * (`$22B9`) from the line `($51AF)`; the thirty-second line is the end
   * (`($51B0)` = 1).
   * @param {number} b - B: how many lines (0 is 256).
   * @returns {number} B as the routine leaves it.
   */
  fill2378(b) {
    var memory = this.memory;
    this.sound20ED(0xA822);
    do {
      var line = memory[0x51AF];
      this.glassLine(0x22B9+3*line, this.word(0xA2D5+2*line));
      memory[0x51AF] = (line+1) & 0xFF;
      if (memory[0x51AF] == 0x20) {
        memory[0x51B0] = 1;
        return b;
      }
      b = (b-1) & 0xFF;
    } while (b != 0);
    return b;
  } // fill2378

  /**
   * ★ `$2429`: an enemy at (L, H) against Wally — closer than twelve
   * pixels across and from fourteen lines above him to twenty-seven below
   * his top, it fills B lines of the glass.
   * @returns {number} B as the routine leaves it.
   */
  touch2429(l, h, b) {
    var memory = this.memory;
    if (memory[0x51B0] != 0) {
      return b;
    }
    if (((l-memory[0x5873]-0x0C) & 0xFF) < 0xE8) {
      return b;
    }
    if (((h-memory[0x5874]-0x1C) & 0xFF) < 0xD6) {
      return b;
    }
    var mask = memory[0x21E9];
    memory[0x21E9] = 0x82;
    b = this.fill2378(b);
    memory[0x21E9] = mask;
    return b;
  } // touch2429

  // ------------------------------------------------------- the loss of a life

  /** ★ `$4007`: six frames with the room's routine */
  frames4007() {
    for (var b = 6; b > 0; b--) {
      this.wait5FB7();
      this.room464E();
    }
  } // frames4007

  /**
   * ★ `$3FB9`: Wally falls to the room's floor (`$4146`), three lines a
   * frame, and sits down.
   * @returns {number} D: the floor and sixteen lines.
   */
  faint3FB9() {
    var memory = this.memory;
    var c = memory[0x4146+memory[0x4456]];
    var hl;
    for (;;) {
      this.room464E();
      this.wait5FB7();
      this.wally5C26();
      memory[0x51B8] = 0;
      memory[0x51B9] = 0;
      hl = (this.word(0x5873)+0x0300) & 0xFFFF;
      if ((hl >> 8) >= c) {
        break;
      }
      this.setWord(0x5873, hl);
      this.wally5815();
    }
    this.setWord(0x5873, c << 8 | (hl & 0xFF));
    memory[0x51B4] = 0x4E;
    this.wally5815();
    this.frames4007();
    this.wally5C26();
    memory[0x51B4] = 0x50;
    this.wally5815();
    return (c+0x10) & 0xFF;
  } // faint3FB9

  /** Wally lying: the two halves side by side at (L, H) */
  lying(hl) {
    this.setWord(0x5C23, hl);
    this.sprite5BC4(0x4C);
    this.memory[0x5C23] = ((hl & 0xFF)+0x0C) & 0xFF;
    this.sprite5BC4(0x4D);
  } // lying

  /**
   * ★ `$3E55`: the glass is full — Wally faints, lies, floats up out of
   * the room, a life is taken off the panel and he comes back at the
   * room's place for it (`$4146`, `$416C`). The original throws its stack
   * away at the end and goes back to its loop: this is the last thing of
   * a pass.
   */
  life3E55() {
    var d = this.faint3FB9();
    this.frames4007();
    this.life3E5E(this.wally5C26(), d);
  } // life3E55

  /**
   * ★ `$3E50`: the main loop's look at the glass — full (`($51B0)`), a
   * life is lost and the pass is over.
   */
  life3E50() {
    if (this.memory[0x51B0] != 0) {
      this.life3E55();
      throw GameLogic.RESTART;
    }
  } // life3E50

  /**
   * ★ `$3E5E`: the rest of `$3E55`, from Wally lying — the guard of a way
   * out comes in here too.
   * @param {number} hl - HL: Wally's place (`$5C26`).
   * @param {number} d - D: the line he lies on.
   */
  life3E5E(hl, d) {
    var memory = this.memory;
    var l = (hl & 0xFF)-8;
    if (l < 0) {
      l = 0;
    }
    if (l >= 0x78) {
      l = 0x78;
    }
    hl = d << 8 | l;
    this.lying(hl);
    var b;
    for (b = 0x28; b > 0; b--) {
      this.wait5FB7();
      this.wait5FB7();
      this.room464E();
    }
    // `$3E90`: up, two lines at a time
    for (;;) {
      this.room464E();
      this.wait5FB7();
      this.wait5FB7();
      this.setWord(0x5C23, hl);
      this.flybackBD19();
      this.sprite5BC4(0x4C);
      memory[0x5C23] = ((hl & 0xFF)+0x0C) & 0xFF;
      this.sprite5BC4(0x4D);
      hl = (hl-0x0200) & 0xFFFF;
      if ((hl >> 8) < 0x30) {
        break;
      }
      this.lying(hl);
    }
    this.life3ECD();
  } // life3E5E

  /**
   * ★ `$3ECD`: the end of a lost life — the glass empty, a life off the
   * panel, and Wally back at the room's place for it; with no life left,
   * the end of the game (`$3380`). The balloon of room 0 comes in here.
   */
  life3ECD() {
    var memory = this.memory;
    var hl, d, b;
    memory[0x51AF] = 0;
    this.glass2319();
    memory[0x30C8] = (memory[0x30C8]-1) & 0xFF;
    memory[0x5C23] = (memory[0x30C8]*16+0x18) & 0xFF;
    memory[0x5C24] = 0x10;
    memory[0x2186] = 8;
    memory[0x21C6] = 8;
    memory[0x3F00] = memory[0x21E9];
    memory[0x21E9] = 0x82;
    this.sprite213F(0x4C);
    memory[0x21E9] = memory[0x3F00];
    memory[0x2186] = 6;
    memory[0x21C6] = 6;
    if (memory[0x30C8] == 0) {
      this.over3380();
      return;
    }
    // `$3F13`: he comes back — five times two shapes of a twinkle
    var room = memory[0x4456];
    hl = memory[0x4146+room] << 8 | memory[0x416C+room];
    var twinkle = (shape) => {
      this.setWord(0x5C23, hl);
      this.sprite213F(shape);
      memory[0x5C24] = ((hl >> 8)+0x10) & 0xFF;
      this.sprite213F(shape);
    };
    twinkle(0x9F);
    this.wait5FB7();
    d = 0x9F;
    for (b = 5; b > 0; b--) {
      twinkle(d);
      d = (d+1) & 0xFF;
      twinkle(d);
      this.room464E();
      this.wait5FB7();
      this.wait5FB7();
      this.room464E();
      this.wait5FB7();
      this.wait5FB7();
    }
    this.setWord(0x5873, hl);
    twinkle(d);
    memory[0x51B0] = 0;
    this.enter49AC();
    this.wally5815();
    if (memory[0x34E1] == 0 && memory[0x4456] >= 0x1E) {
      this.arcade3FAB();
    }
  } // life3ECD

  /** ★ `$3380`: the end of a game. ? Its screens are CPC-M4 (gameRules.js) — here the game is just over */
  over3380() {
    this.gameOver = true;
  } // over3380

  /** ★ `$3FAB`: back into the game within the game after a lost life. ? CPC-M4 (gameRules.js) */
  arcade3FAB() {
    throw new Error(GameLogic.NOT_CONVERTED+': the game within the game after a lost life ($3FAB)');
  } // arcade3FAB

  // ------------------------------------------------------------- the lifts

  /**
   * ★ `$2B80` (`wide` false) and `$2B9C`: a lift — Wally taken off, and a
   * strip of the screen fifteen bytes wide scrolled up a line at a time
   * until all of it has gone: 136 times 135 lines from line 48 at byte
   * `$3A`, or 128 times 127 lines from line 40 at byte 2. ★ The numbers go
   * into the operands of the loop.
   */
  lift2B80(second) {
    var memory = this.memory;
    memory[0x2BC2] = second ? 0x80 : 0x88;
    memory[0x2BC4] = second ? 0x7F : 0x87;
    this.setWord(0x2BC7, second ? 0xA325 : 0xA335);
    this.setWord(0x2BD1, second ? 0x0002 : 0x003A);
    this.setWord(0x2BDC, second ? 0x0002 : 0x003A);
    this.wally5C26();
    this.sound20ED(0xA82B);
    for (var c = memory[0x2BC2]; c > 0; c--) {
      var ix = this.word(0x2BC7);
      for (var b = memory[0x2BC4]; b > 0; b--) {
        var de = (this.word(ix)+this.word(0x2BD1)) & 0xFFFF;
        var hl = (this.word(ix+2)+this.word(0x2BDC)) & 0xFFFF;
        ix += 2;
        memory.copyWithin(de, hl, hl+15);
      }
      if (this.onScroll) {
        this.onScroll();
      }
    }
  } // lift2B80

  // -------------------------------------------------- the routines of the rooms

  /** `LD ($2186),A` / `LD ($21C6),A`: the sprites 12 pixels wide (6) or 16 (8) */
  width(a) {
    this.memory[0x2186] = a;
    this.memory[0x21C6] = a;
  } // width

  /** a sprite of `$213F` at (L, H) */
  spriteAt(hl, a) {
    this.setWord(0x5C23, hl);
    this.sprite213F(a);
  } // spriteAt

  /** ★ `$464E`: the routine of the room `($4456)`, out of the table `$452C` */
  room464E() {
    var memory = this.memory;
    if (!this.enemies) {
      return;
    }
    var room = memory[0x4456];
    if (room < 0x1D) {
      memory[0x21E9] = 0x82;
    }
    switch (this.word(0x452C+2*room)) {
      case 0x457C:
      case 0x459A:
        this.room4EB7();
        break;
      case 0x458A:
        this.room4C7A();
        break;
      case 0x4596:
        this.room4B4D();
        break;
      case 0x45B0:
        this.room4AB8();
        break;
      case 0x45B4:
        this.room4AB8();
        this.room52AA();
        break;
      case 0x45DB:
        this.room5203();
        break;
      case 0x45DF:
        this.room4F4E();
        break;
      case 0x45E3:
        this.wait5FB7();
        break;
      case 0x45E7:
        this.food4E8D();
        this.room5203();
        break;
      case 0x45EE:
        this.room4FF4();
        break;
      case 0x45F9:
        this.room52AA();
        break;
      case 0x45FD:
        this.room50D7();
        this.wait5FB7();
        this.wait5FB7();
        this.wait5FB7();
        break;
      default:
        throw new Error(GameLogic.NOT_CONVERTED+': the routine of room '+room);
    }
  } // room464E

  /** ★ `$4E8D`: the room's food, drawn once (`($51BC)`) — the list at `($4E3C)` */
  food4E8D() {
    var memory = this.memory;
    if (memory[0x51BC] != 0) {
      return;
    }
    memory[0x51BC] = 1;
    var hl = this.word(0x4E3C);
    var room = memory[0x4456];
    if (memory[hl] != room) {
      hl = (hl+0x16) & 0xFFFF;
      if (memory[hl] != room) {
        return;
      }
    }
    this.spriteAt(0xA800 | memory[hl+1], memory[hl+2]);
  } // food4E8D

  /**
   * ★ `$4EB7` (rooms 1 and 7): one enemy in pen 6 round a path — right
   * along line `$30`, down at x `$5E`, back from the bottom.
   */
  room4EB7() {
    var memory = this.memory;
    this.setInkBC32(6, 0x0D, 0x0D);
    memory[0x21E9] = 0x28;
    var hl;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      hl = 0x300A;
      this.setWord(0x4EB5, hl);
      this.spriteAt(hl, memory[0x4EB4]);
      memory[0x21E9] = 0x82;
      return;
    }
    hl = this.word(0x4EB5);
    this.setWord(0x5C23, hl);
    var b = memory[0x4EB4];
    var l = hl & 0xFF, h = hl >> 8;
    this.flybackBD19();
    if (l != 0x5E) {
      this.sprite213F(b);
      if (l >= 0x0E) {
        h = (h+2) & 0xFF;
      }
      l = (l+2) & 0xFF;
    } else {
      h = (h+4) & 0xFF;
      this.sprite213F(b);
      if (h >= 0xAA) {
        h = 0x30;
        l = 0x08;
      }
    }
    hl = h << 8 | l;
    var a = b;
    if (!(l & 2)) {
      a = (a+1) & 0xFF;
      if (a == 0x90) {
        a = 0x8D;
      }
    }
    this.spriteAt(hl, a);
    memory[0x4EB4] = a;
    this.setWord(0x4EB5, hl);
    this.touch2429(l, h, 0x0A);
    memory[0x21E9] = 0x82;
  } // room4EB7

  /** ★ `$4C7A` (room 3): two enemies round a rectangle */
  room4C7A() {
    var memory = this.memory;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      this.setWord(0x4C74, 0x8055);
      memory[0x4C73] = 0x7B;
      this.spriteAt(0x8055, 0x7B);
      this.setWord(0x4C77, 0xA869);
      this.spriteAt(0xA869, 0x7B);
      return;
    }
    var d = (memory[0x4C73]+1) & 0xFF;
    if (d == 0x7F) {
      d = 0x7B;
    }
    var ix = 0x4C74;
    for (var b = 2; b > 0; b--) {
      var l = memory[ix], h = memory[ix+1], c = memory[ix+2];
      this.setWord(0x5C23, h << 8 | l);
      this.touch2429(l, h, 1);
      ix += 3;
      this.flybackBD19();
      this.sprite213F(memory[0x4C73]);
      if (h == 0x80) {
        l = (l-1) & 0xFF;
        if (l == 0x40) {
          h = 0x82;
        }
      } else if (h != 0xA8) {
        h = (h+2) & 0xFF;
      } else if (c != 0) {
        l = (l-1) & 0xFF;
        if (l == 0x08) {
          l = 0x70;
          h = 0x80;
        }
      } else {
        l = (l+1) & 0xFF;
        if (l == 0x89) {
          l = 0x70;
          h = 0x80;
        }
      }
      this.spriteAt(h << 8 | l, d);
      memory[ix-3] = l;
      memory[ix-2] = h;
    }
    memory[0x4C73] = d;
  } // room4C7A

  /** ★ `$4B4D` (room 6): two enemies in pen 6 that stand and change their shape */
  room4B4D() {
    var memory = this.memory;
    var a;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      this.setInkBC32(6, 0x13, 0x13);
      memory[0x21E9] = 0x28;
      a = memory[0x4B4C];
      this.spriteAt(0xA83B, a);
      this.spriteAt(0xA867, a);
      memory[0x21E9] = 0x82;
      return;
    }
    if (memory[0x51AA] != 0
        && (memory[0x29BA] == 0x10 || memory[0x29BB] == 0x10 || memory[0x250F] == 0x10)) {
      this.wait5FB7();
      return;
    }
    this.setInkBC32(6, 0x13, 0x13);
    memory[0x21E9] = 0x28;
    a = memory[0x4B4C];
    this.setWord(0x5C23, 0xA83B);
    this.flybackBD19();
    this.sprite213F(a);
    this.spriteAt(0xA867, a);
    a = (a+1) & 0xFF;
    if (a == 0x7A) {
      a = 0x75;
    }
    memory[0x4B4C] = a;
    this.spriteAt(0xA83B, a);
    var b = this.touch2429(0x3B, 0xA8, 0x11);
    this.spriteAt(0xA867, a);
    memory[0x21E9] = 0x82;
    this.touch2429(0x67, 0xA8, b);
    if (memory[0x4B4C] == 0x75) {
      this.sound20ED(0xA834);
    }
  } // room4B4D

  /** ★ `$4AB8` (rooms 11 and 12): three enemies up and down between the lines `$31` and `$AA` */
  room4AB8() {
    var memory = this.memory;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      memory[0x4AB0] = 2;
      memory[0x4AB3] = 2;
      memory[0x4AB6] = 2;
      var a = memory[0x4AB7];
      this.setWord(0x4AAE, 0x324B);
      this.spriteAt(0x324B, a);
      this.setWord(0x4AB1, 0x6423);
      this.spriteAt(0x6423, a);
      this.setWord(0x4AB4, 0x5076);
      this.spriteAt(0x5076, a);
      return;
    }
    var d = (memory[0x4AB7]+1) & 0xFF;
    if (d == 0x99) {
      d = 0x93;
    }
    var ix = 0x4AAE;
    for (var b = 3; b > 0; b--) {
      var l = memory[ix], h = memory[ix+1], c = memory[ix+2];
      ix += 3;
      this.setWord(0x5C23, h << 8 | l);
      h = (h+c) & 0xFF;
      if (h >= 0xAA || h < 0x31) {
        c = (-c) & 0xFF;
      }
      memory[ix-1] = c;
      memory[ix-2] = h;
      this.sprite213F(memory[0x4AB7]);
      this.spriteAt(h << 8 | l, d);
      this.touch2429(l, h, 4);
    }
    memory[0x4AB7] = d;
  } // room4AB8

  /** the place of the room's enemy of `$52AA`: the list `$5292` of a room, x and y */
  place5292() {
    var memory = this.memory;
    var hl = 0x5292;
    while (memory[hl] != memory[0x4456]) {
      hl += 3;
    }
    return memory[hl+2] << 8 | memory[hl+1];
  } // place5292

  /**
   * ★ `$52AA` (rooms 12 and 24, and room 2 in another mask): an enemy
   * that comes for six shapes every `$32` passes — a wait `($5291)`, then
   * a shape every third pass.
   */
  room52AA() {
    var memory = this.memory;
    var pen = () => {
      if (memory[0x4456] == 2) {
        memory[0x21E9] = 0xA0;
      } else {
        this.setInkBC32(6, 0x10, 0x10);
        memory[0x21E9] = 0x28;
      }
    };
    if (memory[0x5291] != 0) {
      memory[0x5291]--;
      if (memory[0x5291] != 0) {
        this.wait5FB7();
        return;
      }
      // `$52B8`: it comes
      this.width(8);
      pen();
      memory[0x52A8] = 0xAD;
      this.spriteAt(this.place5292(), 0xAD);
      this.width(6);
      memory[0x21E9] = 0x82;
      return;
    }
    memory[0x52A9] = (memory[0x52A9]-1) & 0xFF;
    if (memory[0x52A9] != 0) {
      this.wait5FB7();
      return;
    }
    memory[0x52A9] = 3;
    pen();
    this.width(8);
    var hl = this.place5292();
    this.setWord(0x5C23, hl);
    var a = memory[0x52A8];
    this.flybackBD19();
    this.sprite213F(a);
    a = (a+1) & 0xFF;
    if (a == 0xB3) {
      memory[0x5291] = 0x32;
    } else {
      memory[0x52A8] = a;
      this.sprite213F(a);
      this.touch2429(hl & 0xFF, hl >> 8, 3);
      memory[0x21E9] = 0x82;
    }
    this.width(6);
    memory[0x21E9] = 0x82;
  } // room52AA

  /** ★ `$5203` (rooms 18 and 21): one enemy that bounces between the lines `$35` and `$A8` and goes right */
  room5203() {
    var memory = this.memory;
    this.width(8);
    var hl;
    if (memory[0x51AC] == 0) {
      hl = 0x3A3F;
      this.setWord(0x51FF, hl);
      memory[0x5201] = 4;
      this.spriteAt(hl, memory[0x5202]);
      memory[0x51AC] = 1;
      this.width(6);
      return;
    }
    hl = this.word(0x51FF);
    this.setWord(0x5C23, hl);
    var d = memory[0x5201];
    var l = hl & 0xFF;
    var h = ((hl >> 8)+d) & 0xFF;
    if (h >= 0xA8) {
      d = (-d) & 0xFF;
      this.sound20ED(0xA810);
    } else if (h < 0x35) {
      d = (-d) & 0xFF;
      this.sound20ED(0xA810);
    }
    this.flybackBD19();
    this.sprite213F(memory[0x5202]);
    l = (l+1) & 0xFF;
    if (l >= 0x8D) {
      h = 0x98;
      l = 0x05;
      d = 0xFC;
    }
    hl = h << 8 | l;
    this.setWord(0x5C23, hl);
    this.setWord(0x51FF, hl);
    memory[0x5201] = d;
    var a = memory[0x5202];
    if (l & 1) {
      a = (a+1) & 0xFF;
      if (a == 0xBB) {
        a = 0xB3;
      }
      memory[0x5202] = a;
    }
    this.sprite213F(a);
    this.width(6);
    this.touch2429(l, h, 5);
  } // room5203

  /** ★ `$4F4E` (room 19): two enemies along the lines `$88` and `$A8`, two pixels a pass */
  room4F4E() {
    var memory = this.memory;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      this.setWord(0x4F48, 0x8808);
      this.width(8);
      var a = memory[0x4F4C];
      this.spriteAt(0x8808, a);
      this.setWord(0x4F4A, 0xA84C);
      this.spriteAt(0xA84C, a);
      this.width(6);
      return;
    }
    var d = memory[0x4F4C];
    memory[0x4F4D] = (memory[0x4F4D]-1) & 0xFF;
    if (memory[0x4F4D] == 0) {
      memory[0x4F4D] = 2;
      d = (d+1) & 0xFF;
      if (d == 0x93) {
        d = 0x90;
      }
    }
    this.width(8);
    var ix = 0x4F48;
    for (var b = 2; b > 0; b--) {
      var l = memory[ix], h = memory[ix+1];
      ix += 2;
      this.spriteAt(h << 8 | l, memory[0x4F4C]);
      l = (l+2) & 0xFF;
      if (l >= 0x8D) {
        l = 0x08;
      }
      this.spriteAt(h << 8 | l, d);
      memory[ix-2] = l;
      this.touch2429(l, h, 1);
    }
    memory[0x4F4C] = d;
    this.wait5FB7();
    this.width(6);
  } // room4F4E

  /** ★ `$4FF4` (room 22): three enemies that bounce off the room's four walls */
  room4FF4() {
    var memory = this.memory;
    this.width(8);
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      var a = memory[0x4FF3];
      this.setWord(0x4FE7, 0xA03E);
      this.spriteAt(0xA03E, a);
      this.setWord(0x4FEB, 0x5082);
      this.spriteAt(0x5082, a);
      this.setWord(0x4FEF, 0x3A1E);
      this.spriteAt(0x3A1E, a);
      this.width(6);
      return;
    }
    var c = (memory[0x4FF3]+1) & 0xFF;
    if (c == 0xBF) {
      c = 0xBB;
    }
    var ix = 0x4FE7;
    for (var b = 3; b > 0; b--) {
      var l = memory[ix], h = memory[ix+1], e = memory[ix+2], d = memory[ix+3];
      ix += 4;
      if (l == 0x08 || l == 0x89) {
        e = (-e) & 0xFF;
      }
      if (h == 0x30 || h == 0xA8) {
        d = (-d) & 0xFF;
      }
      this.spriteAt(h << 8 | l, memory[0x4FF3]);
      l = (l+e) & 0xFF;
      h = (h+d) & 0xFF;
      this.spriteAt(h << 8 | l, c);
      memory[ix-1] = d;
      memory[ix-2] = e;
      memory[ix-3] = h;
      memory[ix-4] = l;
      this.touch2429(l, h, 1);
    }
    memory[0x4FF3] = c;
    this.width(6);
  } // room4FF4

  /**
   * ★ `$50D7` (room 25): six enemies left and right between x `$24` and
   * `$88` — on the lines of the list `$50C4` and `$70` more, or `$30` more
   * once the room's thing is done (`($51A9)`, the object `$0D`).
   */
  room50D7() {
    var memory = this.memory;
    this.width(8);
    var c = 0x70;
    if (memory[0x51A9] != 0 && (memory[0x29BA] == 0x0D || memory[0x29BB] == 0x0D)) {
      c = 0x30;
    } else if (memory[0x2548] == 0x0D && memory[0x51A9] != 0) {
      c = 0x30;
    }
    var ix = 0x50B2;
    var b, l, h;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      memory.copyWithin(0x50B2, 0x50C4, 0x50C4+0x12);
      for (b = 6; b > 0; b--) {
        l = memory[ix];
        h = (memory[ix+2]+c) & 0xFF;
        ix += 3;
        this.spriteAt(h << 8 | l, memory[0x50D6]);
      }
      this.width(6);
      return;
    }
    var e = (memory[0x50D6]+1) & 0xFF;
    if (e == 0x9B) {
      e = 0x99;
    }
    for (b = 6; b > 0; b--) {
      l = memory[ix];
      var d = memory[ix+1];
      h = (memory[ix+2]+c) & 0xFF;
      ix += 3;
      if (l == 0x24 || l == 0x88) {
        d = (-d) & 0xFF;
        memory[ix-2] = d;
      }
      this.spriteAt(h << 8 | l, memory[0x50D6]);
      memory[ix-3] = (l+d) & 0xFF;
      memory[0x5C23] = (l+d) & 0xFF;
      this.sprite213F(e);
      // ★ the touch is taken at the place the enemy has left
      this.touch2429(l, h, 3);
    }
    memory[0x50D6] = e;
    this.width(6);
  } // room50D7


  // ------------------------------------------------------------- the game

  /**
   * ★ `$33D0`-`$341F`: the start of a game — the variables, the colours,
   * the cleared screen, the state of a new game, room 1 with its panel,
   * the lives and the glass, Wally at (`$22`, `$98`).
   * @param {Object} [test] - ? The tools' start (and `initData.test`):
   *        `pokes` written before the room is built (`$340A`), `late`
   *        before Wally is drawn (`$341C`) — pairs of an address and a
   *        byte.
   */
  game33D0(test) {
    var memory = this.memory;
    test = test || {};
    this.demo = false;
    this.gameOver = false;
    this.escaped = false;
    // `$3584`: the key on the title
    memory[0x34E1] = 0;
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
    (test.pokes || []).forEach(function(pair) {
      memory[pair[0]] = pair[1];
    });
    this.room4457();
    this.panel43EB();
    this.lives30FA();
    this.glass2319();
    this.setWord(0x5873, 0x9822);
    (test.late || []).forEach(function(pair) {
      memory[pair[0]] = pair[1];
    });
    this.wally5815();
  } // game33D0

  /**
   * ★ `$341F`-`$3443`: a pass of the main loop. A lost life and the
   * guard end it early (`GameLogic.RESTART`).
   */
  pass341F() {
    try {
      this.resetBB03();
      this.wally5875();
      this.resetBB03();
      this.steps3108();
      this.life3E50();
      this.object2A77();
      this.seen24D4();
      this.room464E();
      this.wait5FB7();
      this.escape35A6();
      this.food4E3E();
      this.script2BF7();
    } catch (error) {
      if (error !== GameLogic.RESTART) {
        throw error;
      }
    }
  } // pass341F

  /**
   * ★ `$2A77`: the room's object can be taken again (`($51AD)` = 0) once
   * Wally is more than six pixels away from it.
   */
  object2A77() {
    var memory = this.memory;
    if (memory[0x51AD] == 0) {
      return;
    }
    var hl = 0x24FB+3*memory[0x4456];
    if (((memory[hl]-memory[0x5873]-6) & 0xFF) < 0xF4) {
      memory[0x51AD] = 0;
    }
  } // object2A77

  /** ★ `$24D4`: the room and the two objects carried are marked as seen (`$2497`, `$2457`) */
  seen24D4() {
    var memory = this.memory;
    memory[0x2497+memory[0x4456]] = 1;
    memory[0x2457+2*memory[0x29BA]] = 1;
    memory[0x2457+2*memory[0x29BB]] = 1;
  } // seen24D4

  /**
   * ★ `$35A6`: the ESC key (`$42`). ? The original waits for it to come
   * up and starts the program again (`$2023`); here the pass ends with
   * `escaped` — leaving a game is the model's matter.
   */
  escape35A6() {
    if (this.testKeyBB1E(0x42)) {
      this.escaped = true;
      throw GameLogic.RESTART;
    }
  } // escape35A6

  /** ★ `$4E3E`: the food. ? CPC-M4 — nothing in the game without the enemies */
  food4E3E() {
    if (!this.enemies) {
      return;
    }
    throw new Error(GameLogic.NOT_CONVERTED+': the food ($4E3E)');
  } // food4E3E

  // --------------------------------------------------------------- scripts

  /**
   * ★ `$2BF7`: the script of the room `($4456)` — rules of conditions,
   * `$FD`, actions, `$FE`, to `$FF`. A condition that does not hold skips
   * to the byte after the next `$FE` (★ whatever the bytes between are).
   * ★ A script goes on after the room has changed, with the bytes of the
   * room it started in.
   */
  script2BF7() {
    var memory = this.memory;
    var hl = this.word(0x221D+2*memory[0x4456]);
    for (;;) {
      // `$2C06`: a condition
      var a = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (a == 0xFF) {
        return;
      }
      if (a != 0xFD) {
        var result = this.condition(a, hl);
        if (result >= 0) {
          hl = result;
          continue;
        }
        // `$2C1E`: to the next rule
        hl = ~result;
        while (memory[hl] != 0xFE) {
          hl = (hl+1) & 0xFFFF;
        }
        hl = (hl+1) & 0xFFFF;
        continue;
      }
      // `$2C26`: the actions
      for (;;) {
        a = memory[hl];
        hl = (hl+1) & 0xFFFF;
        if (a == 0xFE) {
          break;
        }
        hl = this.action(a, hl);
        if (hl < 0) {
          return;
        }
      }
    }
  } // script2BF7

  /**
   * A condition of a script, out of the table `$2101`.
   * @param {number} a - Which one.
   * @param {number} hl - HL: its parameters.
   * @returns {number} HL after it when it holds; when it does not, the
   *          complement of HL as the routine leaves it.
   */
  condition(a, hl) {
    var memory = this.memory;
    var x = memory[0x5873], y = memory[0x5874];
    switch (this.word(0x2101+2*a)) {
      case 0x2979:
        // Wally near a place: 16 pixels to its left to its place, 2 lines above to 3 under
        if (((memory[hl]-x-9) & 0xFF) < 0xEF) {
          return ~(hl+2);
        }
        if (((memory[hl+1]-y-3) & 0xFF) < 0xFA) {
          return ~(hl+2);
        }
        return hl+2;
      case 0x2996:
        // Wally at a place, unless he has just swapped there (`($51AD)`)
        if (memory[0x51AD] != 0) {
          return ~hl;
        }
        if (((memory[hl]-x-3) & 0xFF) < 0xFA) {
          return ~(hl+2);
        }
        if (((memory[hl+1]-y-3) & 0xFF) < 0xFA) {
          return ~(hl+2);
        }
        return hl+2;
      case 0x29BC:
        // he carries the object
        return memory[hl] == memory[0x29BA] || memory[hl] == memory[0x29BB] ? hl+1 : ~(hl+1);
      case 0x29CD:
        return memory[0x51AE] != 0 ? hl : ~hl;
      case 0x2B52:
        return memory[0x51A7] != 0 ? hl : ~hl;
      case 0x2B73:
        return memory[0x51B1] == memory[hl] ? hl+1 : ~(hl+1);
      case 0x2B61:
        return memory[0x51A7] == 0 ? hl : ~hl;
      case 0x2B5C:
        return memory[0x51A8] == 0 ? hl : ~hl;
      case 0x4023:
        this.guard4023();
        return hl;
      case 0x29D8:
        return memory[0x29D7] != 0 ? hl : ~hl;
      default:
        throw new Error('GameLogic: no condition '+a+' of a script');
    }
  } // condition

  /** the room's object's entry of the table `$24FB` (x, y, the object) with the sprite's place set to it */
  objectPlace() {
    var memory = this.memory;
    var de = 0x24FB+3*memory[0x4456];
    memory[0x5C23] = memory[de];
    memory[0x5C24] = (memory[de+1]+0x10) & 0xFF;
    return de+2;
  } // objectPlace

  /**
   * An action of a script, out of the table `$2115`.
   * @param {number} a - Which one.
   * @param {number} hl - HL: its parameters.
   * @returns {number} HL after it, or −1: the script is over for this pass.
   */
  action(a, hl) {
    var memory = this.memory;
    var de, c;
    switch (this.word(0x2115+2*a)) {
      case 0x29E2:
        // the object carried that is named, for the room's
        memory[0x51AD] = 1;
        var pocket = memory[0x29BA] == memory[hl] ? 0x29BA : 0x29BB;
        de = this.objectPlace();
        c = memory[pocket];
        memory[pocket] = memory[de];
        memory[de] = c;
        this.sprite213F((c+0x50) & 0xFF);
        this.sprite213F((memory[pocket]+0x50) & 0xFF);
        this.panel43EB();
        this.sound20ED(0xA84F);
        return hl+1;
      case 0x2A2E:
        // the room's object into the first pocket, the first into the second, the second into the room
        memory[0x51AD] = 1;
        c = memory[0x29BB];
        de = this.objectPlace();
        memory[0x29BB] = memory[0x29BA];
        memory[0x29BA] = memory[de];
        memory[de] = c;
        this.sprite213F((c+0x50) & 0xFF);
        this.sprite213F((memory[0x29BA]+0x50) & 0xFF);
        this.panel43EB();
        this.sound20ED(0xA84F);
        return hl;
      case 0x2A9B:
        // another room, and Wally's place in it
        memory[0x4456] = memory[hl];
        memory[0x5873] = memory[hl+1];
        memory[0x5874] = memory[hl+2];
        this.enter49AC();
        this.sound20ED(0xA846);
        this.change4978();
        return hl+3;
      case 0x2ABB:
        return this.flag(0x51AA, hl);
      case 0x2AD6:
        return this.flag(0x51A9, hl);
      case 0x2AF1:
        return this.flag(0x51AE, hl);
      case 0x2AEA:
        memory[0x51A9] = 0;
        return hl;
      case 0x2ACF:
        memory[0x51AA] = 0;
        return hl;
      case 0x2B05:
        memory[0x51AE] = 0;
        return hl;
      case 0x2B1D:
        memory[0x51A7] = 4;
        this.lamp(0x884E);
        return hl;
      case 0x2B13:
        memory[0x51A8] = 1;
        this.lamp(0x654A);
        return hl;
      case 0x2B0C:
        memory[0x51A8] = 0;
        return hl;
      case 0x2B6B:
        memory[0x51B1] = memory[hl];
        return hl+1;
      case 0x2B48:
        memory[0x51A7] = (memory[0x51A7]-1) & 0xFF;
        return hl;
      case 0x21EA:
        // four characters 0 of the set `$83D4` along the line `$60`, the one named in another colour
        this.setWord(0x5E79, 0x83D4);
        for (var e = 0x7D; e != 0x05; e -= 0x1E) {
          this.char5E5D(0, 0x88, 0x60, e);
        }
        this.char5E5D(0, 0x20, 0x60, (30*memory[hl]+0x23) & 0xFF);
        return hl+1;
      case 0x46FD:
        // ★ this one returns from the script
        memory[0x4669] = 0xFF;
        return -1;
      case 0x2B80:
        this.lift2B80(false);
        return hl;
      case 0x2B9C:
        this.lift2B80(true);
        return hl;
      case 0x4D38:
      case 0x5616:
      case 0x3DA6:
        return this.actionM4(a, hl);
      default:
        throw new Error('GameLogic: no action '+a+' of a script');
    }
  } // action

  /**
   * ? The ride (18), the game within the game (19), the finale (20):
   * CPC-M4 (gameRules.js) — here the script ends at them.
   * @returns {number} HL after the action, or −1 when the script is over.
   */
  actionM4(a, hl) {
    if (this.onActionM4) {
      this.onActionM4(a);
    }
    return -1;
  } // actionM4

  /** `$2ABB`, `$2AD6`, `$2AF1`: a flag of a vessel set once, and the panel with it */
  flag(address, hl) {
    if (this.memory[address] == 0) {
      this.memory[address] = 1;
      this.panel43EB();
    }
    return hl;
  } // flag

  /** `$2B25`: the shapes `$70` and `$71` at (C, B) in the mask `$A0`, and a sound */
  lamp(bc) {
    var memory = this.memory;
    memory[0x21E9] = 0xA0;
    this.setWord(0x5C23, bc);
    this.sprite213F(0x70);
    this.sprite213F(0x71);
    memory[0x21E9] = 0x82;
    this.sound20ED(0xA810);
  } // lamp

  /**
   * ★ `$4023`: the guard of a way out (the condition 8). With the object
   * `$15` in a pocket, or in another room than `($4018)`, the way is
   * free. Else the guard comes: the next room of the list `($4019)`, the
   * guard's seven shapes at (`$8C`, `$98`) while Wally is pushed back
   * eight pixels at a time, Wally faints; with the glass at `$1A` or more
   * it is a lost life (`$3E5E`), else five lines of milk. The pass is
   * over (`GameLogic.RESTART`).
   */
  guard4023() {
    var memory = this.memory;
    if (memory[0x29BA] == 0x15 || memory[0x29BB] == 0x15 || memory[0x4018] != memory[0x4456]) {
      return;
    }
    var b;
    this.sound20ED(0xA7FE);
    this.width(8);
    memory[0x21E9] = 0x88;
    memory[0x51B0] = 1;
    var hl = this.word(0x4019);
    memory[0x4018] = memory[hl];
    hl = (hl+1) & 0xFFFF;
    if (memory[hl] == 0xFF) {
      hl = 0x401B;
    }
    this.setWord(0x4019, hl);
    this.setWord(0x5C23, 0x988C);
    this.flybackBD19();
    this.sprite213F(0xA5);
    var c = 0xA5;
    for (b = 7; b > 0; b--) {
      hl = this.wally5C26();
      this.setWord(0x5873, (hl & 0xFF00) | ((hl-8) & 0xFF));
      this.wally5815();
      this.width(8);
      this.setWord(0x5C23, 0x988C);
      this.flybackBD19();
      this.sprite213F(c);
      c = (c+1) & 0xFF;
      this.sprite213F(c);
      this.wait5FB7();
      this.wait5FB7();
      this.room464E();
      memory[0x21E9] = 0x88;
    }
    this.faint3FB9();
    this.width(6);
    for (b = 0x28; b > 0; b--) {
      this.wait5FB7();
      this.wait5FB7();
      this.room464E();
    }
    this.width(8);
    memory[0x21E9] = 0x88;
    this.setWord(0x5C23, 0x988C);
    this.flybackBD19();
    this.sprite213F(0xAC);
    hl = this.wally5C26();
    this.width(6);
    memory[0x21E9] = 0x82;
    if (memory[0x51AF] >= 0x1A) {
      this.life3E5E(hl, 0xA8);
      throw GameLogic.RESTART;
    }
    memory[0x51B0] = 0;
    memory[0x51B3] = 0;
    memory[0x51B2] = 0;
    memory[0x51B4] = 0x10;
    this.wally5815();
    this.fill2378(5);
    memory[0x51B0] = 1;
    this.width(6);
    for (b = 0x0A; b > 0; b--) {
      this.wait5FB7();
      this.wait5FB7();
      this.room464E();
    }
    memory[0x51B0] = 0;
    throw GameLogic.RESTART;
  } // guard4023

  // ------------------------------------------------------------------ demo

  /**
   * ★ `$34E5`: the title before the demo, as far as the demo depends on
   * it — the game's sounds off (`($34E1)`), two pens, the screen cleared.
   * The title's picture is the screen composer's (`$3A1A`).
   */
  title34E5() {
    this.memory[0x34E1] = 1;
    this.setInkBC32(1, 0x0F, 0x0F);
    this.setInkBC32(6, 0x02, 0x02);
    this.clear3142();
  } // title34E5

  /**
   * ★ `$3509`-`$353B`: the demo starts — the state of a new game, room 1
   * with its panel, the lives and the glass, Wally at (`$08`, `$48`), the
   * script from `$3609`.
   */
  demo3509() {
    var memory = this.memory;
    this.demo = true;
    this.demoOver = false;
    memory[0x4456] = 1;
    memory[0x5473] = 0;
    this.clear3142();
    this.newGame51BD();
    this.room4457();
    this.panel43EB();
    this.lives30FA();
    this.glass2319();
    this.setWord(0x5873, 0x4808);
    this.wally5815();
    this.setWord(0x34DF, 0x3609);
    this.glass3533();
  } // demo3509

  /** ★ `$3533`: the loop's top — a glass with 31 lines of milk is a life */
  glass3533() {
    if (this.memory[0x51AF] >= 0x1F) {
      this.life3E55();
    }
  } // glass3533

  /**
   * ★ `$353B`: a pass of the demo — a byte of the script in the place of
   * the keys (`$34DA` left, `$34DB` right, `$34DC` the jump), Wally, the
   * room's routine, a frame's wait; `$FD` ends the demo (`demoOver`; the
   * original goes to its title, `$34E5`).
   */
  pass353B() {
    var memory = this.memory;
    memory[0x34DB] = 0;
    memory[0x34DA] = 0;
    memory[0x34DC] = 0;
    var hl = this.word(0x34DF);
    var a = memory[hl];
    hl = (hl+1) & 0xFFFF;
    switch (a) {
      case 0x00:
        this.wait5FB7();
        break;
      case 0x01:
        memory[0x34DA] = 1;
        break;
      case 0x02:
        memory[0x34DB] = 1;
        break;
      case 0x03:
        memory[0x34DC] = 1;
        break;
      case 0xFF:
        // a room, and Wally's place in it
        memory[0x4456] = memory[hl];
        this.setWord(0x5873, this.word(hl+1));
        hl = (hl+3) & 0xFFFF;
        this.setWord(0x34DF, hl);
        this.enter49AC();
        this.change4978();
        break;
      case 0xFE:
      case 0xFC:
        memory[0x34DD] = 1;
        this.lift2B80(a == 0xFC);
        memory[0x34DD] = 0;
        break;
      case 0xFD:
        this.demoOver = true;
        return;
    }
    this.setWord(0x34DF, hl);
    this.wally5875();
    this.room464E();
    this.wait5FB7();
    // `$357E`: the keyboard — a key ends the demo, which is the model's matter
    this.glass3533();
  } // pass353B

} // GameLogic

/** the start of the message of an error for what of the game is not converted yet */
GameLogic.NOT_CONVERTED = 'not converted (CPC-M4, CPC-M5)';
/** what is thrown where the original throws its stack away and goes back to its loop */
GameLogic.RESTART = {restart: true};
/** ★ the keys the original tests, numbers of the firmware: the joystick's fire, cursor up, the space bar (`$5908`) */
GameLogic.KEYS_JUMP = [0x4C, 0x00, 0x2F];
/** ★ cursor right, W, f., the joystick right, P (`$5930`) */
GameLogic.KEYS_RIGHT = [0x01, 0x3B, 0x07, 0x4B, 0x1B];
/** ★ the joystick left, O, Q, cursor left, f0 (`$596F`) */
GameLogic.KEYS_LEFT = [0x4A, 0x22, 0x43, 0x08, 0x0F];

if (typeof self !== 'undefined') { self.GameLogic = GameLogic; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameLogic; }
