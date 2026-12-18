// classic script (importScripts): no import, no export — R-001
// begin code

/**
 * The whole game of the Amstrad CPC original over the original's memory:
 * **CPC-M4** — what gameLogic.js (the game without the enemies and the
 * rooms of the demo) leaves out. tools/cpc/matchrules.mjs holds every pass
 * against the original running by itself, with no patch of its code.
 *
 * - the routines of the other rooms out of the table `$452C`: the balloon
 *   of room 0 (`$48EF`), the balloon with the lift of room 9 (`$49D5`),
 *   the drop of room 15 (`$4BFB`), the belt of room 16 (`$4703`, `$4A64`),
 *   the piston of rooms 26 and 27 (`$4DA4`), the drops and the flame of
 *   room 28 (`$4737`, `$47D4`), the lock of room 29 (`$466A`) and the
 *   invaders of the game within the game (`$4632`)
 * - the food (`$4E3E`) and the glass going down (`$23F5`)
 * - the ride down the bannister (action 18, `$4D38`)
 * - ★ the game within the game (action 19, `$5616`) with **a loop of its
 *   own** (`$55B6`, `pass55B6`): Wally, his steps, six steps of the
 *   invaders, the explosions, the way out, the bullet, the bombs, the
 *   glass — and the jump key fires (`$5ADD`)
 * - the finale (action 20, `$3DA6`): fifty times two tones, the picture
 *   and a text running in seven lines (`$5FC7`)
 * - the end of a game: the two screens of the original (`$3380` lost,
 *   `$3399` won, then `$33B0` with the steps and the per cent), each
 *   waiting for a key (`end`, `endKey()`)
 *
 * ★ Where the original jumps into the other loop (`JP $55B6`, `JP $341F`
 * with the stack thrown away) the conversion sets `arcade` and throws
 * `GameLogic.RESTART`; `pass()` runs a pass of the loop the game is in.
 *
 * ★ The finale does not wait for the frame: its delay loops (`$3D9D`
 * between the tones, the seven loops of a step of the running text) are
 * handed out as `onDelay(us)` with the time measured on the original
 * (`BEEP_US`, `TICK_US`; tools/cpc/matchrules.mjs holds them against
 * build/cpc/rules/index.json).
 *
 * ★ The original has no score: its last screen says how many steps Wally
 * has walked and how many per cent of the adventure he has solved
 * (`percent`, `steps` once the screen is drawn).
 */
class GameRules extends GameLogic {

  /**
   * @param {Uint8Array} memory - The 64 KB of the machine.
   */
  constructor(memory) {
    super(memory);
    // the delay loops of the finale: microseconds of the original
    this.onDelay = null;
    // the loop the game is in: `$55B6` (true) or `$341F`
    this.arcade = false;
    // a screen of the end waits for a key: 'text', then 'stats'
    this.end = null;
    // the finale has been seen; what the last screen says
    this.won = false;
    this.percent = 0;
    this.steps = 0;
  } // constructor

  /** ★ `$33D0`: a new game */
  game33D0(test) {
    this.arcade = false;
    this.end = null;
    this.won = false;
    this.percent = 0;
    this.steps = 0;
    super.game33D0(test);
  } // game33D0

  /** a pass of the loop the game is in; nothing while a screen of the end waits */
  pass() {
    if (this.end || this.gameOver) {
      return;
    }
    if (this.arcade) {
      this.pass55B6();
    } else {
      this.pass341F();
    }
  } // pass

  /** a delay loop of the original */
  delay(us) {
    if (this.onDelay) {
      this.onDelay(us);
    }
  } // delay

  /** `SOUND QUEUE` (`$BCAA`) called straight, whatever `($34E1)` */
  soundBCAA(hl) {
    this.calls.push([0xBCAA, hl]);
    if (this.onSound) {
      this.onSound(hl);
    }
  } // soundBCAA

  // -------------------------------------------------- the routines of the rooms

  /** ★ `$464E`: the routine of the room `($4456)` — the rooms gameLogic.js has not */
  room464E() {
    var memory = this.memory;
    if (!this.enemies) {
      return;
    }
    var room = memory[0x4456];
    var routines = GameRules.ROOMS[this.word(0x452C+2*room)];
    if (!routines) {
      super.room464E();
      return;
    }
    if (room < 0x1D) {
      memory[0x21E9] = 0x82;
    }
    for (var i = 0; i < routines.length; i++) {
      this[routines[i]]();
    }
  } // room464E

  /**
   * ★ `$48EF` (room 0): after `$78` passes a strip of the screen — the
   * balloon with Wally's room in it, 56 lines from line `$68` — flies to
   * the right, four pixels a frame; Wally wakes up in room 28 with a life
   * less (`$3ECD`).
   */
  room48EF() {
    var memory = this.memory;
    if (memory[0x4821] != 0) {
      memory[0x4821] = (memory[0x4821]-1) & 0xFF;
      this.wait5FB7();
      return;
    }
    this.print5F55(0x48BB, 0, 0x68, 0x04);
    var strip = (a) => {
      this.flybackBD19();
      for (var line = 0; line < 0x38; line++) {
        var hl = (this.word(0xA3A5+2*line)+a) & 0xFFFF;
        // `LDDR` of 18 bytes two bytes to the right
        memory.copyWithin(hl-15, hl-17, hl+1);
      }
    };
    var a;
    for (a = 0x11; a != 0x4F; a += 2) {
      strip(a);
    }
    for (a = 8; a > 0; a--) {
      strip(0x4D);
    }
    memory[0x4456] = 0x1C;
    memory[0x51AC] = 0;
    memory[0x51B0] = 1;
    memory[0x4821] = 0x78;
    this.clear41CF();
    this.room4457();
    this.life3ECD();
    throw GameLogic.RESTART;
  } // room48EF

  /**
   * ★ `$49D5` (room 9): a balloon in two shapes at x `$18`; with the
   * object `$11` Wally under it is carried eighty lines up, once
   * (`($51BB)`).
   */
  room49D5() {
    var memory = this.memory;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      this.spriteAt(0x8018, 0x73);
      memory[0x5C24] = 0x90;
      this.sprite213F(0x74);
      return;
    }
    if (((0x18-memory[0x5873]-1) & 0xFF) < 0xFE || memory[0x5874] != 0x98) {
      return;
    }
    if (memory[0x29BA] != 0x11 && memory[0x29BB] != 0x11) {
      return;
    }
    if (memory[0x51BB] != 0) {
      return;
    }
    for (var c = 0x80; c > 0x30; c--) {
      this.setWord(0x5C23, c << 8 | 0x18);
      this.flybackBD19();
      this.sprite213F(0x73);
      memory[0x5C24] = c-1;
      this.sprite213F(0x73);
      memory[0x5C24] = c+0x10;
      this.sprite213F(0x74);
      memory[0x5C24] = c+0x0F;
      this.sprite213F(0x74);
      var hl = this.wally5C26();
      this.setWord(0x5873, (hl-0x0100) & 0xFFFF);
      this.wally5815();
      this.wait5FB7();
    }
    memory[0x51BB] = 1;
  } // room49D5

  /**
   * ★ `$4BFB` (room 15): a drop in pen 1 falls at x `$36` from line `$58`
   * to line `$80`; the object `$0F` keeps Wally dry.
   */
  room4BFB() {
    var memory = this.memory;
    this.setInkBC32(1, 0x02, 0x02);
    memory[0x21E9] = 0x80;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      memory[0x4BFA] = 0x58;
      this.spriteAt(0x5836, 0xC7);
      memory[0x21E9] = 0x82;
      return;
    }
    var h = memory[0x4BFA];
    this.setWord(0x5C23, h << 8 | 0x36);
    this.flybackBD19();
    this.sprite213F(0xC7);
    var a = (h+2) & 0xFF;
    if (a >= 0x80) {
      a = 0x58;
    }
    memory[0x4BFA] = a;
    memory[0x5C24] = a;
    this.sprite213F(0xC7);
    memory[0x21E9] = 0x82;
    if (memory[0x29BA] == 0x0F || memory[0x29BB] == 0x0F) {
      return;
    }
    this.touch2429(0x36, h, 0x14);
  } // room4BFB

  /**
   * ★ `$4703` (room 16): the belt carries Wally two pixels a pass to the
   * right, unless he has the object `$12` or is above line `$91`.
   */
  room4703() {
    var memory = this.memory;
    if (memory[0x51B0] != 0 || memory[0x29BA] == 0x12 || memory[0x29BB] == 0x12 || memory[0x5874] < 0x91) {
      return;
    }
    var hl = this.wally5C26();
    var l = ((hl & 0xFF)+2) & 0xFF;
    if (l >= 0xE8) {
      l = 0xE8;
    }
    this.setWord(0x5873, (hl & 0xFF00) | l);
    this.wally5815();
  } // room4703

  /** ★ `$4A64` (room 16): the belt itself — the lines `$B8` and `$B9` turned a pixel to the right */
  room4A64() {
    var memory = this.memory;
    if (memory[0x29BA] == 0x12 || memory[0x29BB] == 0x12 || memory[0x51B0] != 0) {
      return;
    }
    for (var ix = 0xA445; ix <= 0xA447; ix += 2) {
      var hl = (this.word(ix)+0x4F) & 0xFFFF;
      var d = (memory[hl] & 0x55) << 1;
      for (var b = 0x50; ; ) {
        memory[hl] >>= 1;
        hl = (hl-1) & 0xFFFF;
        if (--b == 0) {
          break;
        }
        var a = (memory[hl] & 0x55) << 1;
        memory[(hl+1) & 0xFFFF] = (memory[(hl+1) & 0xFFFF] & 0x55) | a;
      }
      hl = (hl+1) & 0xFFFF;
      memory[hl] = (memory[hl] & 0x55) | d;
    }
  } // room4A64

  /**
   * ★ `$4DA4` (rooms 26 and 27): a piston at x `$4B` — `$3C` passes of
   * waiting, then down two lines a pass from line `$40` to line `$80`,
   * where it stays.
   */
  room4DA4() {
    var memory = this.memory;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      memory[0x4DA3] = 0x3C;
      memory[0x4DA2] = 0x40;
      this.spriteAt(0x304B, 0x7F);
      memory[0x5C24] = 0x40;
      this.sprite213F(0x80);
      return;
    }
    if (memory[0x4DA3] != 0) {
      memory[0x4DA3] = (memory[0x4DA3]-1) & 0xFF;
      this.wait5FB7();
      return;
    }
    var h = memory[0x4DA2];
    if (h == 0x80) {
      this.touch2429(0x4B, h, 0x10);
      this.wait5FB7();
      return;
    }
    this.setWord(0x5C23, h << 8 | 0x4B);
    this.flybackBD19();
    this.sprite213F(0x80);
    h = (h+2) & 0xFF;
    memory[0x5C24] = h;
    this.sprite213F(0x80);
    memory[0x4DA2] = h;
    this.touch2429(0x4B, h, 0x10);
  } // room4DA4

  /**
   * ★ `$4737` (room 28): three drops out of the list `$472E` (x, y, speed)
   * fall to line `$90` and start again from line `$60` at a speed of 1 or
   * 2 — ★ a bit of the register R; and the flame is drawn for the first
   * time.
   */
  room4737() {
    var memory = this.memory;
    var ix = 0x472E, b;
    if (memory[0x51AC] == 0) {
      memory[0x51AC] = 1;
      for (b = 3; b > 0; b--) {
        this.setWord(0x5C23, this.word(ix));
        ix += 3;
        this.flybackBD19();
        this.sprite213F(0x72);
      }
      this.setInkBC32(6, 0x06, 0x0F);
      this.width(8);
      memory[0x21E9] = 0x28;
      this.spriteAt(0x9076, memory[0x47D3]);
      this.width(6);
      memory[0x21E9] = 0x82;
      return;
    }
    for (b = 3; b > 0; b--) {
      var l = memory[ix], h = memory[ix+1], c = memory[ix+2];
      this.touch2429(l, h, 2);
      ix += 3;
      this.setWord(0x5C23, h << 8 | l);
      this.sprite213F(0x72);
      var a = (h+c) & 0xFF;
      if (a >= 0x90) {
        c = (this.random() & 1)+1;
        a = 0x60;
      }
      memory[ix-2] = a;
      memory[ix-1] = c;
      memory[0x5C24] = a;
      this.sprite213F(0x72);
    }
  } // room4737

  /** ★ `$47D4` (room 28): the flame in pen 6, five shapes — unless Wally has the object `$0A` */
  room47D4() {
    var memory = this.memory;
    if (memory[0x29BA] == 0x0A || memory[0x29BB] == 0x0A) {
      return;
    }
    this.width(8);
    this.setInkBC32(6, 0x06, 0x0F);
    memory[0x21E9] = 0x28;
    var a = memory[0x47D3];
    this.spriteAt(0x9076, a);
    a = (a+1) & 0xFF;
    if (a == 0x86) {
      a = 0x81;
    }
    memory[0x47D3] = a;
    this.sprite213F(a);
    memory[0x21E9] = 0x82;
    this.width(6);
    this.touch2429(0x76, 0x90, 0x10);
  } // room47D4

  /**
   * ★ `$466A` (room 29, five times a pass): the bars of the lock — a line
   * XORed in four places and `($51AB)` moved by `($4669)`: down to line
   * `$B7` at first, back up once the magnet has set `($4669)` to `$FF`
   * (action 13); at line `$32` the message is printed, once (`($30C7)`).
   */
  room466A() {
    var memory = this.memory;
    var a = memory[0x51AB];
    if (memory[0x4669] == 1) {
      if (a == 0xB7) {
        return;
      }
    } else if (a == 0x32) {
      if (memory[0x30C7] != 0) {
        return;
      }
      memory[0x30C7] = 1;
      memory[0x21E9] = 0x82;
      this.width(8);
      this.setWord(0x5C23, this.word(0x51FF));
      this.sprite213F(memory[0x5202]);
      this.wally5C26();
      this.print5F55(0x961C, 0, 0xB8, 0x50);
      this.wally5815();
      this.setWord(0x5C23, this.word(0x51FF));
      this.sprite213F(memory[0x5202]);
      this.width(6);
      return;
    } else {
      a = (a-1) & 0xFF;
    }
    var hl = (this.word(0xA2D5+2*a)+0x2C) & 0xFFFF;
    memory[hl] ^= 0xC3;
    memory[(hl+4) & 0xFFFF] ^= 0xC3;
    memory[(hl+15) & 0xFFFF] ^= 0xC3;
    memory[(hl+19) & 0xFFFF] ^= 0xC3;
    memory[0x51AB] = (memory[0x51AB]+memory[0x4669]) & 0xFF;
  } // room466A

  // ------------------------------------------------------------------ food

  /**
   * ★ `$23F5`: the glass goes down by B lines — empty when there are not
   * that many; else B + 1 lines of the empty glass are drawn from the new
   * level down. ★ Drawing counts the level up again and, at 32, says the
   * glass is full (`($51B0)`): food with 31 lines of milk costs a life.
   */
  energy23F5(b) {
    var memory = this.memory;
    var level = memory[0x51AF]-b;
    memory[0x51AF] = level & 0xFF;
    if (level < 0) {
      this.glass2319();
      memory[0x51AF] = 0;
      return;
    }
    for (var n = b+1; n > 0; n--) {
      var line = memory[0x51AF];
      this.glassLine(0x2259+3*line, this.word(0xA2D5+2*line));
      memory[0x51AF] = (line+1) & 0xFF;
      if (memory[0x51AF] == 0x20) {
        memory[0x51B0] = 1;
        break;
      }
    }
    memory[0x51AF] = level;
  } // energy23F5

  /**
   * ★ `$4E3E`: the food — the piece the pointer `($4E3C)` is at, or the
   * one `$16` bytes on (★ the list goes round, so that is the piece four
   * on), in this room with Wally on it on line `$98`: it is eaten (XORed
   * away), the pointer moves on and the glass goes down ten lines.
   */
  food4E3E() {
    var memory = this.memory;
    if (!this.enemies || memory[0x51B0] != 0) {
      return;
    }
    var hl = this.word(0x4E3C);
    var room = memory[0x4456];
    if (memory[hl] != room) {
      hl = (hl+0x16) & 0xFFFF;
      if (memory[hl] != room) {
        return;
      }
    }
    if (((memory[0x5873]-memory[hl+1]-1) & 0xFF) < 0xFE || memory[0x5874] != 0x98) {
      return;
    }
    this.spriteAt(0xA800 | memory[hl+1], memory[hl+2]);
    hl = (this.word(0x4E3C)+3) & 0xFFFF;
    if (memory[hl] == 0xFF) {
      hl = 0x4E11;
    }
    this.setWord(0x4E3C, hl);
    this.energy23F5(0x0A);
    this.sound20ED(0xA819);
  } // food4E3E

  // ---------------------------------------------------------------- actions

  /** the actions 18 to 20 of a script */
  actionM4(a, hl) {
    switch (this.word(0x2115+2*a)) {
      case 0x4D38:
        this.ride4D38();
        return hl;
      case 0x5616:
        this.arcade5616();
        break;
      case 0x3DA6:
        this.finale3DA6();
        break;
    }
    throw new Error('GameRules: no action '+a+' of a script');
  } // actionM4

  /**
   * ★ `$4D38` (action 18): the ride down the bannister — Wally up to line
   * `$70`, to the right to x `$5C`, then room 13 from its top left corner
   * 76 pixels down the diagonal; `($29D7)` says he has come this way.
   */
  ride4D38() {
    var memory = this.memory;
    var hl;
    for (;;) {
      hl = this.wally5C26();
      memory[0x51B4] = 0x10;
      hl = (hl-0x0200) & 0xFFFF;
      this.setWord(0x5873, hl);
      if ((hl >> 8) == 0x70) {
        break;
      }
      this.wally5815();
      this.wait5FB7();
    }
    for (;;) {
      hl = (hl & 0xFF00) | ((hl+1) & 0xFF);
      this.setWord(0x5873, hl);
      if ((hl & 0xFF) >= 0x5C) {
        break;
      }
      this.wally5815();
      this.wait5FB7();
      hl = this.wally5C26();
    }
    this.setWord(0x5873, 0x301A);
    memory[0x4456] = 0x0D;
    this.enter49AC();
    memory[0x51B4] = 0x4E;
    this.change4978();
    memory[0x29D7] = 1;
    for (var b = 0x4C; b > 0; b--) {
      hl = this.wally5C26();
      this.setWord(0x5873, ((hl+0x0100) & 0xFF00) | ((hl+1) & 0xFF));
      this.wally5815();
    }
    this.wally5C26();
    memory[0x51B4] = 0x10;
    this.wally5815();
  } // ride4D38

  // ------------------------------------------------- the game within the game

  /** ★ `$53B8`: the twelve invaders in four columns, x from `$0A` every `$18`; twelve to shoot */
  columns53B8() {
    var memory = this.memory;
    for (var n = 0; n < 12; n++) {
      memory[0x5381+2*n] = 0x0A+0x18*((n/3) | 0);
    }
    memory[0x539B] = 0;
    memory[0x539A] = 1;
    memory[0x5615] = 0x0C;
  } // columns53B8

  /** ★ `$539C`: … in three rows, the lines `$38`, `$58` and `$78` */
  rows539C() {
    var memory = this.memory;
    for (var n = 0; n < 12; n++) {
      memory[0x5382+2*n] = 0x38+0x20*(n%3);
    }
    this.width(8);
  } // rows539C

  /** which shape an invader is drawn in: the next one once its step of this round is done */
  invaderShape(entry, d) {
    return this.memory[entry < ((this.word(0x5471)+d) & 0xFFFF) ? 0x546E : 0x546D];
  } // invaderShape

  /**
   * ★ `$53DC`: the screen of a wave — the room `$1D` + the wave, its
   * frame and text, Wally, pen 6 in the wave's colour, the invaders that
   * live; no explosion, no bomb.
   */
  wave53DC() {
    var memory = this.memory;
    this.width(8);
    memory[0x4456] = ((((this.word(0x5564)-0x554D) & 0xFF) >> 1)+0x1D) & 0xFF;
    this.clear41CF();
    this.frame2C5C();
    this.print5F55(0x9E0F, 0, 0x78, 0x00);
    this.wally5815();
    var c = memory[this.word(0x53DA)];
    this.setInkBC32(6, c, c);
    memory[0x21E9] = 0x28;
    this.setInkBC32(1, 0x0F, 0x1A);
    var hl;
    for (hl = 0x5381; hl < 0x5399; hl += 2) {
      if (memory[hl] != 0xFE) {
        this.setWord(0x5C23, this.word(hl));
        this.sprite213F(this.invaderShape(hl+2, 1));
      }
    }
    for (hl = 0x56FE; memory[hl] != 0xFE; hl += 3) {
      memory[hl] = 0xFF;
    }
    for (hl = 0x578C; hl < 0x5795; hl += 3) {
      memory[hl] = 0xFF;
    }
    this.width(6);
  } // wave53DC

  /**
   * ★ `$5474`: a step of one invader — the next one alive of the list
   * `$5381`; at the list's end the shapes move on and, when one has come
   * to a side (`($539B)`), all go two lines down and turn. An invader
   * down at line `$A0` fills the glass; ★ a byte of the register R under
   * 8 lets it drop a bomb when one of the three is free.
   */
  invader5474() {
    var memory = this.memory;
    this.width(8);
    var hl = this.word(0x5471);
    while (memory[hl] == 0xFE) {
      hl = (hl+2) & 0xFFFF;
    }
    var a;
    if (memory[hl] == 0xFF) {
      this.setWord(0x5471, 0x5381);
      a = memory[0x546E];
      memory[0x546D] = a;
      a = (a+1) & 0xFF;
      if (a == memory[0x5470]) {
        a = memory[0x546F];
      }
      memory[0x546E] = a;
      a = (memory[0x539B]*2) & 0xFF;
      memory[0x5473] = a;
      if (a != 0) {
        memory[0x539B] = 0;
        memory[0x539A] = (-memory[0x539A]) & 0xFF;
      }
      return;
    }
    var c = memory[hl], b = memory[hl+1];
    this.setWord(0x5471, hl+2);
    this.setWord(0x5C23, b << 8 | c);
    c = (c+memory[0x539A]) & 0xFF;
    memory[hl] = c;
    if (c == 0x88 || c == 0x08) {
      memory[0x539B] = 1;
    }
    b = (b+memory[0x5473]) & 0xFF;
    if (b >= 0xA0) {
      memory[0x51B0] = 1;
    }
    memory[hl+1] = b;
    this.sprite213F(memory[0x546D]);
    this.setWord(0x5C23, b << 8 | c);
    this.sprite213F(memory[0x546E]);
    memory[0x21E9] = 0x82;
    this.touch2429(c, b, 2);
    memory[0x21E9] = 0x28;
    if (this.random() >= 8) {
      return;
    }
    for (hl = 0x578C; hl < 0x5795; hl += 3) {
      if (memory[hl] == 0xFF) {
        memory[hl] = c;
        memory[hl+1] = b;
        a = (memory[0x554C]+1) & 0xFF;
        if (a == 0xC7) {
          a = 0xC0;
        }
        memory[0x554C] = a;
        memory[hl+2] = a;
        this.sprite213F(a);
        break;
      }
    }
    this.width(6);
  } // invader5474

  /** ★ `$5711`: the explosions — six of them at most, each through the shapes to `$A4` */
  explosions5711() {
    var memory = this.memory;
    for (var ix = 0x56FE; ; ix += 3) {
      memory[0x21E9] = 0x28;
      if (memory[ix] == 0xFE) {
        return;
      }
      if (memory[ix] == 0xFF) {
        continue;
      }
      memory[0x21E9] = 0x80;
      var a = memory[ix+2];
      this.setWord(0x5C23, memory[ix+1] << 8 | memory[ix]);
      this.sprite213F(a);
      a = (a+1) & 0xFF;
      if (a == 0xA5) {
        memory[ix] = 0xFF;
      } else {
        memory[ix+2] = a;
        this.sprite213F(a);
      }
    }
  } // explosions5711

  /** ★ `$5751`: an explosion starts at (L, H) when one of the six is free; its sound either way */
  explode5751(hl) {
    var memory = this.memory;
    for (var at = 0x56FE; memory[at] != 0xFE; at += 3) {
      if (memory[at] == 0xFF) {
        this.setWord(at, hl);
        memory[0x21E9] = 0x80;
        memory[at+2] = 0x9F;
        this.setWord(0x5C23, hl);
        this.sprite213F(0x9F);
        break;
      }
    }
    this.sound20ED(0xA7FE);
    memory[0x21E9] = 0x28;
  } // explode5751

  /** ★ `$55E5`: the way out — Wally at the left wall goes back to room 21 and the main loop */
  exit55E5() {
    var memory = this.memory;
    if (((memory[0x5873]-9) & 0xFF) < 0xFE) {
      return;
    }
    memory[0x21E9] = 0x82;
    this.width(6);
    memory[0x4456] = 0x15;
    this.setWord(0x5873, 0x9882);
    this.change4978();
    memory[0x51B7] = 0;
    this.arcade = false;
    throw GameLogic.RESTART;
  } // exit55E5

  /**
   * ★ `$5566`: the next wave — its colour and its shapes out of the list
   * `($5564)`; after the seventh the list starts again and Wally gets a
   * life, up to three.
   */
  nextWave5566() {
    var memory = this.memory;
    this.setWord(0x53DA, this.word(0x53DA)+1);
    var hl = this.word(0x5564);
    if (memory[hl] == 0xFF) {
      this.setWord(0x53DA, 0x555C);
      if (memory[0x30C8] != 3) {
        memory[0x30C8] = (memory[0x30C8]+1) & 0xFF;
        memory[0x21E9] = 0x82;
        this.life30CC(memory[0x30C8]);
        memory[0x21E9] = 0x28;
      }
      hl = 0x554D;
    }
    var a = memory[hl];
    memory[0x546D] = a;
    memory[0x546F] = a;
    memory[0x546E] = (a+1) & 0xFF;
    memory[0x5470] = memory[hl+1];
    this.setWord(0x5564, hl+2);
    this.columns53B8();
    this.rows539C();
    this.wave53DC();
  } // nextWave5566

  /**
   * ★ `$563A`: Wally's bullet `($5638)` — four lines up a pass until line
   * `$30`; an invader within fourteen pixels to its left and sixteen
   * lines above it is shot, and the twelfth one shot is the end of the
   * wave (the loop starts again).
   */
  bullet563A() {
    var memory = this.memory;
    memory[0x21E9] = 0x28;
    var de = this.word(0x5638);
    if ((de & 0xFF) == 0xFF) {
      return;
    }
    for (var hl = 0x5381; hl < 0x5399; hl += 2) {
      if (memory[hl] == 0xFE) {
        continue;
      }
      if ((((de & 0xFF)-memory[hl]-0x0E) & 0xFF) < 0xE4 || (((de >> 8)-memory[hl+1]-0x10) & 0xFF) < 0xE4) {
        continue;
      }
      this.setWord(0x5C23, de);
      memory[0x21E9] = 0x20;
      memory[0x5638] = 0xFF;
      this.sprite213F(0xBF);
      var place = this.word(hl);
      memory[hl] = 0xFE;
      this.setWord(0x5C23, place);
      var shape = this.invaderShape(hl, -1);
      this.width(8);
      memory[0x21E9] = 0x28;
      this.sprite213F(shape);
      this.width(6);
      this.explode5751(place);
      memory[0x5615] = (memory[0x5615]-1) & 0xFF;
      if (memory[0x5615] != 0) {
        return;
      }
      this.nextWave5566();
      memory[0x21E9] = 0x28;
      throw GameLogic.RESTART;
    }
    memory[0x21E9] = 0x20;
    this.setWord(0x5C23, de);
    this.sprite213F(0xBF);
    var a = ((de >> 8)-4) & 0xFF;
    if (a < 0x30) {
      memory[0x5638] = 0xFF;
    } else {
      memory[0x5639] = a;
      memory[0x5C24] = a;
      this.sprite213F(0xBF);
    }
    memory[0x21E9] = 0x28;
  } // bullet563A

  /** ★ `$5795`: the three bombs — two lines down a pass to line `$A8`, where they explode */
  bombs5795() {
    var memory = this.memory;
    for (var ix = 0x578C; ix < 0x5795; ix += 3) {
      if (memory[ix] == 0xFF) {
        continue;
      }
      var l = memory[ix], h = memory[ix+1], c = memory[ix+2];
      this.setWord(0x5C23, h << 8 | l);
      this.sprite213F(c);
      h = (h+2) & 0xFF;
      if (h >= 0xA8) {
        memory[ix] = 0xFF;
        this.explode5751(((h-2) & 0xFF) << 8 | l);
        continue;
      }
      memory[ix+1] = h;
      this.setWord(0x5C23, h << 8 | l);
      this.sprite213F(c);
      memory[0x21E9] = 0x82;
      this.touch2429(l, h, 2);
      memory[0x21E9] = 0x28;
    }
  } // bombs5795

  /** ★ `$5ADD`: the jump key in the game within the game — a bullet from above Wally's head when none flies */
  fire5ADD() {
    var memory = this.memory;
    if (memory[0x5638] == 0xFF) {
      var hl = (this.word(0x5873)-0x0A00) & 0xFFFF;
      memory[0x21E9] = 0x20;
      this.setWord(0x5638, hl);
      this.setWord(0x5C23, hl);
      this.sprite213F(0xBF);
      memory[0x21E9] = 0x28;
      this.sound20ED(0xA7F5);
    }
    this.keys591F();
  } // fire5ADD

  /** ★ `$5616` (action 19): into the game within the game — Wally at (`$0A`, `$98`), the wave, the other loop */
  arcade5616() {
    var memory = this.memory;
    this.setWord(0x5873, 0x980A);
    this.enter49AC();
    this.columns53B8();
    this.rows539C();
    this.wave53DC();
    memory[0x51B7] = 1;
    memory[0x5638] = 0xFF;
    this.arcade = true;
    throw GameLogic.RESTART;
  } // arcade5616

  /** ★ `$3FAB`: after a lost life in the game within the game — the invaders back up, the wave's screen again */
  arcade3FAB() {
    this.memory[0x21E9] = 0x28;
    this.rows539C();
    this.wave53DC();
    this.arcade = true;
  } // arcade3FAB

  /** the routine of the rooms `$1E` up (`$4632`): what the invaders do while Wally lies */
  room4632() {
    for (var n = 0; n < 6; n++) {
      this.invader5474();
    }
    this.explosions5711();
    this.bullet563A();
    this.bombs5795();
  } // room4632

  /**
   * ★ `$55B6`-`$55E3`: a pass of the loop of the game within the game.
   * The way out, the end of a wave and a lost life end it early
   * (`GameLogic.RESTART`).
   */
  pass55B6() {
    try {
      this.resetBB03();
      this.wally5875();
      this.resetBB03();
      this.steps3108();
      for (var n = 0; n < 6; n++) {
        this.invader5474();
      }
      this.explosions5711();
      this.exit55E5();
      this.bullet563A();
      this.bombs5795();
      this.life3E50();
    } catch (error) {
      if (error !== GameLogic.RESTART) {
        throw error;
      }
    }
  } // pass55B6

  // ---------------------------------------------------------------- finale

  /**
   * ★ `$5FC7`: a step of the text that runs in seven lines (the list
   * `$60B2`: where a line's records start, where it is, where they end,
   * its colour) — two records `character, x, y` a line and a delay loop;
   * a line that has come to its end starts again in a colour out of
   * `$609F`, ★ picked by the register R. `$FE`, `$FD` and `$FC` are two
   * or three characters (`$FC`: blanks, and a sound).
   */
  ticker5FC7() {
    var memory = this.memory;
    var ix = 0x60B2;
    var restart = () => {
      memory[ix+6] = memory[0x609F+(this.random() & 0x0F)];
      memory[ix+2] = memory[ix];
      memory[ix+3] = memory[ix+1];
      return this.word(ix);
    };
    var record = (hl, c) => {
      var a = memory[hl];
      var e = memory[(hl+1) & 0xFFFF], d = memory[(hl+2) & 0xFFFF];
      var more = (code) => {
        this.char5E5D(code, c, d, e);
        e = (e+8) & 0xFF;
      };
      if (a == 0xFE) {
        more(0x0E);
        a = 0x0F;
      } else if (a == 0xFD) {
        more(0x0B);
        more(0x0C);
        a = 0x0D;
      } else if (a == 0xFC) {
        this.sound20ED(0xA7FE);
        more(0);
        more(0);
        a = 0;
      }
      this.char5E5D(a, c, d, e);
    };
    for (var b = 7; b > 0; b--) {
      var hl = (this.word(ix+2)+6) & 0xFFFF;
      if (hl == this.word(ix+4)) {
        hl = restart();
      } else {
        this.setWord(ix+2, hl);
      }
      for (;;) {
        if (memory[hl] == 0xFF) {
          hl = restart();
          continue;
        }
        record(hl, memory[ix+6]);
        hl = (hl+3) & 0xFFFF;
        if (memory[hl] == 0xFF) {
          hl = restart();
          continue;
        }
        record(hl, memory[ix+6]);
        break;
      }
      ix += 7;
    }
  } // ticker5FC7

  /**
   * ★ `$3DA6` (action 20): the finale — Wally taken off, the bonus of the
   * per cent (`($24B9)`), fifty times two tones with a delay loop after
   * each, the room cleared, the picture, 184 steps of the running text;
   * then the screen of a game won (`$3399`).
   */
  finale3DA6() {
    var memory = this.memory;
    var b;
    this.wally5C26();
    memory[0x24B9] = 1;
    for (b = 0x32; b > 0; b--) {
      this.setWord(0xA85B, 0x0019);
      this.soundBCAA(0xA858);
      this.delay(GameRules.BEEP_US);
      this.setWord(0xA85B, 0x003C);
      this.soundBCAA(0xA858);
      this.delay(GameRules.BEEP_US);
    }
    this.clear41CF();
    this.print5F55(0x3DEA, 0, 0xB8, 0x40);
    for (b = 0xB8; b > 0; b--) {
      this.ticker5FC7();
      this.delay(GameRules.TICK_US);
    }
    this.won = true;
    this.screen3380(0x3156);
    throw GameLogic.RESTART;
  } // finale3DA6

  // ----------------------------------------------------- the end of a game

  /**
   * ★ `$5D51`: a character 8 x 16 of the set `$83DC` — every line of the
   * glyph on two lines of the screen.
   */
  char5D51(a, c, d, e) {
    var memory = this.memory;
    memory[0x5F45] = c;
    memory[0x5F46] = c >> 1;
    var glyph = (a*8+0x83DC) & 0xFFFF;
    var ix = (2*d+0xA2D5) & 0xFFFF;
    for (var row = 0; row < 8; row++) {
      for (var n = 0; n < 2; n++) {
        this.line(this.word(ix)+(e >> 1), memory[(glyph+row) & 0xFFFF], (e & 1) != 0);
        ix = (ix+2) & 0xFFFF;
      }
    }
  } // char5D51

  /**
   * ★ `$41A0`: prints a tall string — `$F9 pen colour` sets a pen, `$FE c`
   * the colour, `$FC dx dy` moves by pixels, `$FF` ends; any other code
   * is a character.
   */
  print41A0(hl, c, d, e) {
    var memory = this.memory;
    for (;;) {
      var code = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (code == 0xF9) {
        this.setInkBC32(memory[hl], memory[(hl+1) & 0xFFFF], memory[(hl+1) & 0xFFFF]);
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
   * ★ `$3380` (the text `$31E4`: the lives are gone) and `$3399` (`$3156`:
   * the finale): the first screen of the end; the original waits for a
   * key here (`$328A`).
   */
  screen3380(text) {
    this.clear3142();
    this.setInkBC32(5, 0x12, 0x12);
    this.print41A0(text, 0, 0x00, 0x00);
    this.end = 'text';
  } // screen3380

  /** ★ `$3380`: the end of a game with no life left */
  over3380() {
    this.screen3380(0x31E4);
  } // over3380

  /**
   * ★ `$24BA`: the per cent in BCD — the value of every object seen and
   * one for every room seen. ★ It counts the marks of the objects down as
   * it reads them.
   */
  percent24BA() {
    var memory = this.memory;
    var a = 0, hl = 0x2457, b;
    for (b = 0x20; b > 0; b--) {
      memory[hl] = (memory[hl]-1) & 0xFF;
      if (memory[hl] == 0) {
        a = GameRules.addDaa(a, memory[hl+1]);
      }
      hl += 2;
    }
    for (b = 0x1E; b > 0; b--) {
      a = GameRules.addDaa(a, memory[hl]);
      hl++;
    }
    return a;
  } // percent24BA

  /** ADD and DAA of the Z80 */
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

  /**
   * ★ `$32E0`: the numbers of the last screen — the eight digits of the
   * steps (`$24B5`-`$24B8`, BCD) without the leading zeros, ★ a zero
   * after the first digit printed as `1` (the flag `($32DF)` is what gets
   * printed); the per cent with the finale's bonus `($24B9)`, `99` shown
   * as `100`.
   */
  stats32E0() {
    var memory = this.memory;
    this.setInkBC32(1, 0x18, 0x18);
    var e = 0x09;
    var digit = (a) => {
      if (a == 0) {
        a = memory[0x32DF];
      }
      if (a != 0) {
        this.char5D51((a+0x30) & 0xFF, 0x80, 0x2A, e);
        memory[0x32DF] = 1;
      }
      e = (e+8) & 0xFF;
    };
    for (var hl = 0x24B8; hl >= 0x24B5; hl--) {
      digit(memory[hl] >> 4);
      digit(memory[hl] & 0x0F);
    }
    memory[0x32DF] = 0;
    var a = GameRules.addDaa(this.percent24BA(), memory[0x24B9]);
    if (a == 0x99) {
      this.char5D51(0x31, 0x20, 0x73, 0x35);
      this.char5D51(0x30, 0x20, 0x73, 0x3D);
      this.char5D51(0x30, 0x20, 0x73, 0x45);
      this.percent = 100;
    } else {
      memory[0x24B9] = a;
      this.char5D51((a >> 4)+0x30, 0x20, 0x73, 0x3D);
      this.char5D51((a & 0x0F)+0x30, 0x20, 0x73, 0x45);
      this.percent = 10*(a >> 4)+(a & 0x0F);
    }
  } // stats32E0

  /** ★ `$33B0`: the last screen — `WALLY HAS WALKED … PACES AND HAS SOLVED … % OF THE ADVENTURE` */
  stats33B0() {
    var memory = this.memory;
    this.steps = 0;
    for (var hl = 0x24B8; hl >= 0x24B5; hl--) {
      this.steps = 100*this.steps+10*(memory[hl] >> 4)+(memory[hl] & 0x0F);
    }
    this.clear3142();
    this.setInkBC32(5, 0x12, 0x12);
    this.print41A0(0x3296, 0, 0x02, 0x08);
    this.stats32E0();
    this.end = 'stats';
  } // stats33B0

  /**
   * A key on a screen of the end (`$328A`): the first screen gives way to
   * the last one, the last one to the title — the game is over
   * (`gameOver`; the title is the model's).
   */
  endKey() {
    if (this.end == 'text') {
      this.stats33B0();
    } else if (this.end == 'stats') {
      this.end = null;
      this.gameOver = true;
    }
  } // endKey

} // GameRules

/** the routines of the rooms gameLogic.js has not: the address in the table `$452C` → what it calls */
GameRules.ROOMS = {
  0x4578: ['room48EF'],
  0x4580: ['room4AB8', 'food4E8D', 'room52AA'],
  0x458E: ['room4F4E'],
  0x4592: ['room5203'],
  0x459E: ['room4F4E'],
  0x45A2: ['food4E8D', 'room49D5', 'room52AA'],
  0x45AC: ['room5203'],
  0x45BB: ['room52AA'],
  0x45BF: ['room4AB8'],
  0x45C3: ['food4E8D', 'room4BFB'],
  0x45CA: ['room4703', 'room4A64', 'room52AA'],
  0x45D4: ['food4E8D', 'room4AB8'],
  0x45F2: ['room4FF4', 'food4E8D'],
  0x460A: ['food4E8D', 'room4DA4'],
  0x4611: ['room4DA4', 'room52AA'],
  0x4618: ['room4737', 'room47D4'],
  0x461F: ['room5203', 'room466A', 'room466A', 'room466A', 'room466A', 'room466A'],
  0x4632: ['room4632']
};
/** ★ the delay loop between the tones of the finale (`$3D9D`), microseconds measured on the original */
GameRules.BEEP_US = 27484;
/** ★ a step of the finale's running text (`$5FC7`, seven delay loops in it), microseconds measured on the original */
GameRules.TICK_US = 91202;

if (typeof self !== 'undefined') { self.GameRules = GameRules; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameRules; }
