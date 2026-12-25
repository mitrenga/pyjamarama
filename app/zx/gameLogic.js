// classic script (importScripts): no import, no export — R-001
// needs RoomRenderer (roomRenderer.js) loaded before it
// begin code

/**
 * The original's game over the original's memory: the main loop `$B33F` —
 * Wally, the steps, the loss of a life, the scripts of the rooms.
 *
 * **The style is the original's code over its memory, video memory
 * included** (the operator, 2026-12-13; ZADANI chap. 10/2). Every method is
 * one routine of the original, named by its address; the variables are the
 * original's bytes at the original's addresses, and ★ the movement reads
 * the attributes of the video memory (`$C07E`), which the screen routines
 * of {@link RoomRenderer} write.
 *
 * **M3: the game without the enemies.** A pass of the main loop here is
 *
 * | `$AB7C` | Wally: the floor under him, the controls, walking, a jump, a fall |
 * | `$AEB7` | the counter of steps |
 * | `$BDA0` | the loss of a life |
 * | `$8A88` | the next exchange of objects is unlocked when Wally walks away |
 * | `$850E` | the room visited and the objects carried are noted |
 * | `$8C08` | the script of the room: conditions and actions |
 * | `$AC3C` | the delay |
 *
 * The rest of the game is {@link GameRules} (gameRules.js), a class over
 * this one: the routine of the room `$E735` (the enemies and the devices),
 * the food `$EE7A`, the actions 16-20 of the scripts (the rocket, the
 * bannister, the game within the game, the finale) and the screens of the
 * end of a game `$B293`. They are empty here, which is the original with a
 * `RET` at `$E735` and at `$EE7A` — what tools/matchphysics.mjs measures.
 * BREAK (`$B1B6`) is the remake's pause panel.
 *
 * What the original does with the machine is handed out:
 *
 * - **the controls** — `controls` {left, right, jump} in the place of the
 *   keyboard and the Kempston port
 * - **chance** — `random()` gives the byte the original takes from the
 *   register R (`$ADA3`); ? the remake's own seeded generator (ZADANI chap.
 *   10/4), the tools feed it the original's bytes
 * - **time** — `onDelay()` is called where the original calls its delay
 *   `$AC3C`; a blocking sequence calls it many times in one pass
 * - **sound** — `onSound(bc, de, hl)` where the original calls `$AFB5`,
 *   and `beeper`: when it is there (`{t, writes}`), the converted sound
 *   routines put **every write of port `$FE`** into it — `writes` gets
 *   `t, byte` a write and `t` runs on by the T states of the routine's
 *   instructions (M6; tools/matchsound.mjs holds each write and the length
 *   of each call against the original)
 *
 * tools/matchphysics.mjs holds every pass against the original run in a
 * simulator: the whole video memory, every variable, and the delays, the
 * sounds and the bytes of chance in their order.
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
    this.onSound = null;
    // where the writes of port `$FE` go: {t, writes}, or null
    this.beeper = null;
    // Wally as he is drawn right now ({x, y, top, bottom} — the two sprites
    // and where), or null when he is rubbed out: for the display, which
    // shows him as a layer of his own (ZADANI chap. 10/3)
    this.shown = null;
    // ? the cells printed over him since he was drawn (the balloon of
    // room 0, GameRules.balloonE9B6), or null
    this.covered = null;
    // ★ `$BE35`: the last life is gone (`JP $B293`)
    this.gameOver = false;
    // the sprites the display shows as a layer of their own, as they are in
    // the picture right now: place and sprite -> the colour (layerAAF2)
    this.layered = new Map();
    // the colours of the sprites rubbed out since, for the ones drawn next:
    // [{x, y, colour}]
    this.released = [];
  } // constructor

  // ------------------------------------------------------------ the layer

  /**
   * ? A sprite the display shows as a layer of its own (ZADANI chap. 10/3):
   * `$AAF2` as for anything else, and the game remembers that it is in the
   * picture — a sprite XORed in at a place is there, XORed in again it is
   * gone — and in which colour it is to be shown.
   *
   * ★ The original gives these sprites no colour; they take the ink of the
   * cells they cross, cell by cell. Here a sprite has one colour as a
   * whole: the colour given, or — for the enemies — **the colour of the
   * cells it is in right now** (the operator, 2026-12-14): the attribute
   * most of the cells under it have ({@link GameLogic#colourAt}), looked up
   * again for every frame ({@link GameLogic#layeredShown}). It changes as
   * the sprite moves, and never within the sprite.
   * @param {number} sprite - A.
   * @param {number|null} colour - An attribute, or null for the colour of
   *        the cells the sprite is in.
   */
  layerAAF2(sprite, colour) {
    var x = this.memory[0xAAEB], y = this.word(0xAAEC);
    var key = x+y*0x100+sprite*0x1000000;
    if (this.layered.has(key)) {
      this.layered.delete(key);
    } else {
      // null: the colour of the cells it is in, looked up for every frame
      this.layered.set(key, colour);
    }
    this.spriteAAF2(sprite);
  } // layerAAF2

  /**
   * The colour a sprite 16 x 16 has at a place: the attribute most of the
   * cells under it have — its ink and BRIGHT. Under Wally the cells count as
   * they were before he made them yellow (`$AE2B`).
   * @param {number} x
   * @param {number} y - The line on the screen.
   * @returns {number} An attribute.
   */
  colourAt(x, y) {
    var memory = this.memory;
    var shown = this.shown;
    var counts = {};
    var best = 0x46, most = 0;
    for (var row = y >> 3; row <= (y+15) >> 3 && row < 24; row++) {
      for (var col = x >> 3; col <= (x+15) >> 3 && col < 32; col++) {
        var attribute = memory[0x5800+row*32+col];
        if (shown) {
          var r = row-(shown.y >> 3), c = col-(shown.x >> 3);
          if (r >= 0 && r < ((shown.y & 7) !== 0 ? 5 : 4) && c >= 0 && c < 3) {
            attribute = memory[0xAE2B+r*3+c];
          }
        }
        // the ink and BRIGHT of the cell, as the original shows it
        attribute &= 0x47;
        counts[attribute] = (counts[attribute] || 0)+1;
        if (counts[attribute] > most) {
          most = counts[attribute];
          best = attribute;
        }
      }
    }
    return best;
  } // colourAt

  /**
   * The sprites of the layer as they are in the video memory right now:
   * 36 bytes a sprite — x, the line (a word), the colour (bit 7: taken
   * from the cells it is in; bit 5: shown with a silhouette, bit 4: none
   * of it under the sprite) and the 32
   * bytes of the sprite (`$91EB`).
   * @returns {Uint8Array|null} Null when there are none.
   */
  layeredShown() {
    if (this.layered.size === 0) {
      return null;
    }
    var memory = this.memory;
    var result = new Uint8Array(this.layered.size*36);
    var at = 0;
    var logic = this;
    // ? the enemies and the devices first, Wally's own figures (lying,
    // rising, coming back — a colour given) after them: he is in front,
    // whichever the room's routine drew last (the fire of room 28 goes on
    // burning while he lies and rises)
    var order = [];
    this.layered.forEach(function(colour, key) {
      if (colour === null) {
        order.push(key);
      }
    });
    this.layered.forEach(function(colour, key) {
      if (colour !== null) {
        order.push(key);
      }
    });
    order.forEach(function(key) {
      var colour = logic.layered.get(key);
      var sprite = Math.floor(key/0x1000000);
      result[at] = key & 0xFF;
      result[at+1] = (key >> 8) & 0xFF;
      result[at+2] = (key >> 16) & 0xFF;
      // ★ bit 7 marks a colour taken from the cells: the display may then
      // colour the sprite cell by cell instead (ScreenLayout.SINGLE_COLOUR_ROOMS)
      if (colour === null) {
        // ? its own colour, always the same (GameLogic.SPRITE_COLOURS); a
        // sprite the table does not know has the colour of its cells
        colour = GameLogic.ownColour(memory[0xE538], sprite);
        if (colour === undefined) {
          colour = logic.colourAt(key & 0xFF, (key >> 8) & 0xFFFF) | 0x80;
        }
      }
      // ? bit 5: the sprite has a silhouette (GameLogic.SILHOUETTES)
      if (GameLogic.silhouette(memory[0xE538], sprite)) {
        colour |= 0x20;
        // ? bit 4: none of it under the sprite's lowest line
        if (GameLogic.STANDING.indexOf(sprite.toString(16).toUpperCase()) >= 0) {
          colour |= 0x10;
        }
      }
      result[at+3] = colour;
      result.set(memory.subarray(0x91EB+sprite*32, 0x91EB+sprite*32+32), at+4);
      at += 36;
    });
    return result;
  } // layeredShown

  /** `$AFA0`: nothing is left in a cleared picture */
  clearAFA0() {
    this.layered.clear();
    this.released.length = 0;
    super.clearAFA0();
  } // clearAFA0

  /** `$E21B`: what is wiped out with the room is the room's from then on */
  wipeE21B() {
    this.layered.clear();
    this.released.length = 0;
    super.wipeE21B();
  } // wipeE21B

  /** `$E539`: a room built anew has none of them yet */
  roomE539() {
    this.layered.clear();
    this.released.length = 0;
    super.roomE539();
  } // roomE539

  // ------------------------------------------------------------ the machine

  /** ★ `$AC3C`: the delay, 91 000 T */
  delayAC3C() {
    if (this.onDelay) {
      this.onDelay();
    }
  } // delayAC3C

  /**
   * ★ `$AFB5`: a sound effect of three parts — C pulses whose half-wave is
   * B less H after each, D pulses of the half-wave as it is, E pulses of B
   * more L after each (the bytes wrap, and a count of nought is 256).
   * ★ The routine is a loop the program times itself, with the interrupts
   * off: the game stands for as long as the sound lasts.
   * @param {number} bc - B the half-wave it starts at, C the length of the first part.
   * @param {number} de - D the length of the second part, E of the third.
   * @param {number} hl - H the step of the first part, L of the third.
   */
  soundAFB5(bc, de, hl) {
    if (this.onSound) {
      this.onSound(bc, de, hl);
    }
    var run = this.beeper;
    if (!run) {
      return;
    }
    var b = bc >> 8, c = bc & 0xFF, d = de >> 8, e = de & 0xFF, h = hl >> 8, l = hl & 0xFF;
    do {
      // DI / LD A,B / SUB H / LD B,A / CALL $AFCF
      b = (b-h) & 0xFF;
      run.t += 33;
      this.pulseAFCF(run, b);
      // DEC C / JR NZ
      c = (c-1) & 0xFF;
      run.t += c ? 16 : 11;
    } while (c);
    do {
      run.t += 17;
      this.pulseAFCF(run, b);
      d = (d-1) & 0xFF;
      run.t += d ? 16 : 11;
    } while (d);
    do {
      // LD A,B / ADD A,L / LD B,A / CALL $AFCF
      b = (b+l) & 0xFF;
      run.t += 29;
      this.pulseAFCF(run, b);
      e = (e-1) & 0xFF;
      run.t += e ? 16 : 11;
    } while (e);
    run.t += 10;
  } // soundAFB5

  /**
   * ★ `$AFCF`: one pulse — `$10` and `$00` to port `$FE`, a `DJNZ` over B
   * after each. The time of a write is the T state its `OUT` starts at.
   * @param {Object} run - `{t, writes}`.
   * @param {number} b - The half-wave; 0 is 256.
   */
  pulseAFCF(run, b) {
    var wait = ((b || 256)-1)*13+8;
    run.t += 7;
    run.writes.push(run.t, 0x10);
    // OUT / PUSH BC / DJNZ / POP BC / LD A,$00
    run.t += 39+wait;
    run.writes.push(run.t, 0x00);
    // OUT / PUSH BC / DJNZ / POP BC / RET
    run.t += 42+wait;
  } // pulseAFCF

  /**
   * `$E735`: the routine of the room (`$E616`) — the enemies and the
   * devices of the rooms. Empty here, {@link GameRules} has it.
   */
  roomRoutineE735() {
  } // roomRoutineE735

  /**
   * `$EE7A`: the food. Empty here, {@link GameRules} has it.
   */
  foodEE7A() {
  } // foodEE7A

  /**
   * An action 16-20 of a script (16 and 17 the rocket, 18 the bannister,
   * 19 the game within the game, 20 the finale). Empty here,
   * {@link GameRules} has them.
   * @param {number} action - Its number.
   */
  actionM4(action) {
  } // actionM4

  /**
   * `$AD57`: the jump key in the game within the game. {@link GameRules}.
   */
  fireAD57() {
    throw new Error('GameLogic: $AD57 belongs to the game within the game (GameRules)');
  } // fireAD57

  /**
   * `$BEC3`: back into the game within the game after a life is lost.
   * {@link GameRules}.
   */
  arcadeBEC3() {
    throw new Error('GameLogic: $BEC3 belongs to the game within the game (GameRules)');
  } // arcadeBEC3

  /**
   * ★ `$B293`: no life is left. {@link GameRules} has the original's
   * screens of the end; here the game is just over.
   */
  endB293() {
    this.gameOver = true;
  } // endB293

  // ------------------------------------------------------------ Wally

  /**
   * ★ `$C07E`: the attribute of the cell at a point.
   * @param {number} x - L.
   * @param {number} y - H.
   * @returns {number}
   */
  attributeC07E(x, y) {
    return this.memory[0x5800+(y >> 3)*32+(x >> 3)];
  } // attributeC07E

  /**
   * ★ `$AE3B`: rubs Wally out — the attributes under him come back from
   * `$AE2B` (three columns by four rows, five when he is not on a row of
   * cells) and his two sprites are XORed away. The head is another sprite
   * while `($F173)` is set (he blinks); `($F174)` becomes `($F173)`.
   */
  eraseAE3B() {
    var memory = this.memory;
    var x = memory[0xAB7A], y = memory[0xAB7B];
    memory[0xAE3A] = x & 7;
    var rows = (y & 7) !== 0 ? 5 : 4;
    var cell = 0x5800+(y >> 3)*32+(x >> 3);
    var saved = 0xAE2B;
    for (var row = 0; row < rows; row++) {
      for (var i = 0; i < 3; i++) {
        memory[(cell+i) & 0xFFFF] = memory[saved++];
      }
      cell += 0x20;
    }
    this.figure(x, y);
    memory[0xF173] = memory[0xF174];
    this.shown = null;
  } // eraseAE3B

  /**
   * ★ The two sprites of Wally (`$AE7F`, `$AEFA`): the head `($F16F)` — or,
   * while `($F173)` is set, the head with the eyes shut, `$3E` higher for a
   * frame under `$10` and `$2F` higher for any other — and under it the
   * sprite `($F16F)` + 1.
   * @returns {Object} {top, bottom} - The sprites drawn.
   */
  figure(x, y) {
    var memory = this.memory;
    this.setWord(0xAAEB, x | (y << 8));
    var frame = memory[0xF16F];
    var top = frame;
    if (memory[0xF173] !== 0) {
      top = (frame+(frame < 0x10 ? 0x3E : 0x2F)) & 0xFF;
    }
    this.spriteAAF2(top);
    memory[0xAAEC] = (y+0x10) & 0xFF;
    var bottom = (frame+1) & 0xFF;
    this.spriteAAF2(bottom);
    return {top: top, bottom: bottom};
  } // figure

  /**
   * ★ `$AEF8`: draws Wally — his two sprites XORed in, and the attributes
   * under him kept at `$AE2B` and made `$46` (bright yellow): two columns,
   * and the third when he is not on a column of cells.
   */
  drawAEF8() {
    var memory = this.memory;
    var x = memory[0xAB7A], y = memory[0xAB7B];
    var sprites = this.figure(x, y);
    memory[0xAE3A] = x & 7;
    memory[0xAEF7] = y & 7;
    var rows = (y & 7) !== 0 ? 5 : 4;
    var cell = 0x5800+(y >> 3)*32+(x >> 3);
    var saved = 0xAE2B;
    for (var row = 0; row < rows; row++) {
      memory[saved++] = memory[cell & 0xFFFF];
      memory[cell & 0xFFFF] = 0x46;
      memory[saved++] = memory[(cell+1) & 0xFFFF];
      memory[(cell+1) & 0xFFFF] = 0x46;
      memory[saved++] = memory[(cell+2) & 0xFFFF];
      if (memory[0xAE3A] !== 0) {
        memory[(cell+2) & 0xFFFF] = 0x46;
      }
      cell += 0x20;
    }
    this.shown = {x: x, y: y, top: sprites.top, bottom: sprites.bottom};
  } // drawAEF8

  /**
   * ? The colours of the sprites point by point (`data/zx/colours.json`,
   * GameLogic.COLOUR_PENS): Wally's figures — his two sprites, one under
   * the other, 16 x 32 — by GameLogic.WALLY_FIGURES. Kept as masks: for
   * every figure and every attribute 64 bytes, as his two sprites are.
   * @param {Object} file - The file: {colors, sprites}.
   */
  loadColours(file) {
    var clips = file.sprites.wally.clips;
    var result = {};
    Object.keys(GameLogic.WALLY_FIGURES).forEach(function(name) {
      var figures = GameLogic.WALLY_FIGURES[name];
      var frames = clips[name] ? clips[name].sprites : [];
      for (var f = 0; f < figures.length && f < frames.length; f++) {
        var pens = {};
        for (var y = 0; y < frames[f].length; y++) {
          var row = frames[f][y];
          for (var x = 0; x < row.length; x++) {
            var pen = GameLogic.COLOUR_PENS[row[x]];
            if (pen !== undefined) {
              if (!pens[pen]) {
                pens[pen] = new Uint8Array(64);
              }
              pens[pen][y*2+(x >> 3)] |= 0x80 >> (x & 7);
            }
          }
        }
        result[figures[f][0]+','+figures[f][1]] = Object.keys(pens).map(function(pen) {
          return {pen: Number(pen), mask: pens[pen]};
        });
      }
    });
    this.wallyColours = result;
    // ? and the lying Wally (GameLogic.LYING_FIGURES): two sprites side by
    // side, 32 x 16 — for every sprite and every attribute 32 bytes
    var lying = {};
    var sprite = file.sprites.wallyLying;
    Object.keys(GameLogic.LYING_FIGURES).forEach(function(name) {
      var figures = GameLogic.LYING_FIGURES[name];
      var frames = sprite && sprite.clips[name] ? sprite.clips[name].sprites : [];
      for (var f = 0; f < figures.length && f < frames.length; f++) {
        var pens = [{}, {}];
        for (var y = 0; y < frames[f].length; y++) {
          var row = frames[f][y];
          for (var x = 0; x < row.length; x++) {
            var pen = GameLogic.COLOUR_PENS[row[x]];
            if (pen !== undefined) {
              var half = pens[x >> 4];
              if (!half[pen]) {
                half[pen] = new Uint8Array(32);
              }
              half[pen][y*2+((x & 15) >> 3)] |= 0x80 >> (x & 7);
            }
          }
        }
        pens.forEach(function(half, n) {
          lying[figures[f][n]] = Object.keys(half).map(function(pen) {
            return {pen: Number(pen), mask: half[pen]};
          });
        });
      }
    });
    this.lyingColours = lying;
  } // loadColours

  /**
   * ? The colours point by point of the sprites of the layer that have
   * them (the lying Wally — loadColours): for every such sprite in the
   * picture and every colour the points of the sprite that have it.
   * @returns {Object[]|null} {x, y, pen, sprite} — 32 bytes, as the sprite
   *          is; null when there are none.
   */
  layeredParts() {
    var colours = this.lyingColours;
    if (!colours || this.layered.size === 0) {
      return null;
    }
    var memory = this.memory;
    var result = [];
    this.layered.forEach(function(colour, key) {
      var sprite = Math.floor(key/0x1000000);
      // Wally's own figures only: a colour given (GameLogic#lying)
      if (colour === null || !colours[sprite]) {
        return;
      }
      colours[sprite].forEach(function(part) {
        var own = new Uint8Array(32);
        for (var i = 0; i < 32; i++) {
          own[i] = memory[0x91EB+sprite*32+i] & part.mask[i];
        }
        result.push({x: key & 0xFF, y: (key >> 8) & 0xFFFF, pen: part.pen, sprite: own});
      });
    });
    return result.length > 0 ? result : null;
  } // layeredParts

  /**
   * Wally as he is in the video memory right now, for a display that shows
   * him as a layer of his own (ZADANI chap. 10/3): where he is, the 64
   * bytes of his two sprites (`$91EB`) and the 15 attributes the original
   * keeps from under him (`$AE2B`).
   * @returns {Object|null} {x, y, sprites, attributes, parts, hidden}, or null
   *          when he is not drawn; `hidden` (when there is any) the cells
   *          something was printed over him in.
   */
  wallyShown() {
    var shown = this.shown;
    if (!shown) {
      return null;
    }
    var memory = this.memory;
    var sprites = new Uint8Array(64);
    sprites.set(memory.subarray(0x91EB+shown.top*32, 0x91EB+shown.top*32+32), 0);
    sprites.set(memory.subarray(0x91EB+shown.bottom*32, 0x91EB+shown.bottom*32+32), 32);
    var wally = {x: shown.x, y: shown.y, sprites: sprites, attributes: memory.slice(0xAE2B, 0xAE2B+15)};
    // ? his colours point by point (the operator, 2026-12-25; loadColours):
    // for every colour the points of his two sprites that have it
    var colours = (this.wallyColours || {})[shown.top+','+shown.bottom] || [];
    wally.parts = colours.map(function(colour) {
      var own = new Uint8Array(64);
      for (var i = 0; i < 64; i++) {
        own[i] = sprites[i] & colour.mask[i];
      }
      return {pen: colour.pen, sprites: own};
    });
    // ? the cells printed over him since (the balloon of room 0): he is
    // not in them any more — row * 32 + column
    if (this.covered && this.covered.size > 0) {
      wally.hidden = Array.from(this.covered);
    }
    return wally;
  } // wallyShown

  /**
   * ★ `$EA22`: Wally stands still — facing right (frame `$10`) in the left
   * half of the room, left in the right half.
   */
  standEA22() {
    var memory = this.memory;
    memory[0xF16F] = 0;
    memory[0xF173] = 0;
    memory[0xF174] = 0;
    memory[0xF170] = 0;
    memory[0xF16D] = 0;
    memory[0xF16E] = 0;
    memory[0xAC49] = 0xFF;
    if (memory[0xAB7A] < 0x78) {
      memory[0xF16F] = 0x10;
      memory[0xAC49] = 0x01;
    }
  } // standEA22

  /**
   * ★ `$AB7C`: Wally's pass. The attribute under his feet (read back from
   * the video memory, or out of the saved ones when he is between two rows)
   * says whether he stands: `$45` and `$42` are a floor. A jump under way
   * goes on, a fall goes on; on a floor the controls are read.
   */
  wallyAB7C() {
    var memory = this.memory;
    if (memory[0xAEF7] === 0) {
      memory[0xAB79] = this.attributeC07E((memory[0xAB7A]+0x08) & 0xFF, (memory[0xAB7B]+0x20) & 0xFF);
      memory[0xAB78] = memory[0xAE35];
    } else {
      memory[0xAB78] = memory[0xAE38];
      memory[0xAB79] = memory[0xAE38];
    }
    if (memory[0xF172] === 0 && memory[0xF16E] !== 0) {
      this.jumpAC8E();
      return;
    }
    if (memory[0xF170] !== 0) {
      this.fallAC4A();
      return;
    }
    if (memory[0xAB79] !== 0x45 && memory[0xAB79] !== 0x42) {
      memory[0xF170] = 1;
      this.fallAC4A();
      return;
    }
    if (this.controls.jump) {
      this.jumpAC71();
      return;
    }
    this.walkABEA();
  } // wallyAB7C

  /**
   * ★ `$ABEA`: right or left. `($F16D)` is the direction, 1 or `$FF`, and
   * `($AC49)` remembers the last one for a jump on the spot.
   */
  walkABEA() {
    var memory = this.memory;
    memory[0xF16D] = 0;
    if (this.controls.right) {
      memory[0xF16D] = 0x01;
      memory[0xAC49] = 0x01;
      this.stepADBE();
    } else if (this.controls.left) {
      memory[0xF16D] = 0xFF;
      memory[0xAC49] = 0xFF;
      this.stepADBE();
    }
  } // walkABEA

  /**
   * ★ `$AC4A`: a fall — 4 points a pass until a floor is under his feet on
   * a row of cells.
   */
  fallAC4A() {
    var memory = this.memory;
    var floor = memory[0xAB79];
    if ((floor === 0x42 || floor === 0x45) && (memory[0xAB7B] & 7) === 0) {
      memory[0xF170] = 0;
      return;
    }
    this.eraseAE3B();
    memory[0xAB7B] = (memory[0xAB7B]+4) & 0xFF;
    this.drawAEF8();
  } // fallAC4A

  /**
   * ★ `$AC71`: a jump begins — in the direction walked, or the last one.
   */
  jumpAC71() {
    var memory = this.memory;
    if (memory[0xF172] !== 0) {
      // ★ `$AD57`: the game within the game — the key fires, Wally walks
      this.fireAD57();
      this.walkABEA();
      return;
    }
    this.energyFC62();
    var direction = memory[0xF16D];
    if (direction === 0) {
      direction = memory[0xAC49];
      memory[0xF16D] = direction;
    }
    memory[0xF16E] = direction;
    memory[0xF171] = 0;
    this.jumpAC8E();
  } // jumpAC71

  /**
   * ★ `$AC8E`: a pass of a jump — twelve of them out of the table `$AF7B`
   * (dx, dy, frame): six up by 4, six down by 4, 2 points to the side each.
   * On the way down a floor under his feet stops the fall but not the
   * count. x stays within 8 and `$E8`.
   */
  jumpAC8E() {
    var memory = this.memory;
    var right = memory[0xF16D] === 0x01;
    memory[0xF174] = 0;
    var entry = 0xAF7B+((memory[0xF171]*3) & 0xFF);
    var dx = memory[entry], dy = memory[entry+1], frame = memory[entry+2];
    var floor = memory[0xAB79];
    if ((((dy-1) & 0x80) === 0) && (floor === 0x42 || floor === 0x45) && (memory[0xAB7B] & 7) === 0) {
      this.eraseAE3B();
    } else {
      this.eraseAE3B();
      var x;
      if (right) {
        x = (memory[0xAB7A]+dx) & 0xFF;
        if (x >= 0xE8) {
          x = 0xE8;
        }
      } else {
        x = (memory[0xAB7A]-dx) & 0xFF;
        if (x < 0x08) {
          x = 0x08;
        }
      }
      memory[0xAB7B] = (memory[0xAB7B]+dy) & 0xFF;
      memory[0xAB7A] = x;
    }
    memory[0xF16F] = (frame+(right ? 0x30 : 0x20)) & 0xFF;
    this.drawAEF8();
    memory[0xF171] = (memory[0xF171]+1) & 0xFF;
    if (memory[0xF171] === 0x0C) {
      memory[0xF16D] = 0;
      memory[0xF16E] = 0;
      this.stepAED0();
    }
  } // jumpAC8E

  /**
   * ★ `$AD81`: Wally blinks. On the frames he stands in (0, `$10`) the eyes
   * shut when the counter `($AD80)` has run out; on the frames `$0C` and
   * `$1C` they open and the counter takes a byte of chance, 0-31.
   * @param {number} frame - A.
   */
  blinkAD81(frame) {
    var memory = this.memory;
    if (memory[0xAD80] !== 0) {
      memory[0xAD80]--;
      return;
    }
    if (frame === 0x00 || frame === 0x10) {
      memory[0xF174] = 1;
    } else if (frame === 0x0C || frame === 0x1C) {
      memory[0xF174] = 0;
      // ★ `LD A,R` / `AND $1F`
      memory[0xAD80] = this.random() & 0x1F;
    }
  } // blinkAD81

  /**
   * ★ `$ADBE`: a step — 2 points, the frame 2 further (0-`$0E` to the left,
   * `$10`-`$1E` to the right).
   */
  stepADBE() {
    var memory = this.memory;
    this.energyFC62();
    var frame = memory[0xF16F];
    this.blinkAD81(frame);
    var x;
    if (memory[0xF16D] === 0x01) {
      if (frame >= 0x10) {
        frame = (frame+2) & 0xFF;
        if (frame >= 0x20) {
          memory[0xF174] = 0;
          frame = 0x10;
        }
      } else {
        memory[0xF174] = 0;
        frame = 0x10;
      }
      this.eraseAE3B();
      memory[0xF16F] = frame;
      x = (memory[0xAB7A]+2) & 0xFF;
      if (x >= 0xE8) {
        x = 0xE8;
      }
    } else {
      frame = (frame+2) & 0xFF;
      if (frame >= 0x10) {
        memory[0xF174] = 0;
        frame = 0;
      }
      this.eraseAE3B();
      memory[0xF16F] = frame;
      x = (memory[0xAB7A]-2) & 0xFF;
      if (x < 0x08) {
        x = 0x08;
      }
    }
    memory[0xAB7A] = x;
    this.drawAEF8();
  } // stepADBE

  // ------------------------------------------------------------ steps, energy

  /**
   * ★ `$AEB7`: a step is counted when Wally's frame comes to 0, 8, `$10` or
   * `$18` — once.
   */
  stepsAEB7() {
    var memory = this.memory;
    if ((memory[0xF16F] & 0xE7) !== 0) {
      memory[0xAEB6] = 0;
      return;
    }
    if (memory[0xAEB6] !== 0) {
      return;
    }
    memory[0xAEB6] = 1;
    this.stepAED0();
  } // stepsAEB7

  /**
   * ★ `$AED0`: the sound of a step, and the counter of steps `$84EF` (eight
   * digits BCD) one up.
   */
  stepAED0() {
    var memory = this.memory;
    this.soundAFB5(0x0701, 0x0F01, 0x0404);
    var carry = 1;
    for (var i = 0; i < 4; i++) {
      // ADD / ADC and DAA
      var value = memory[0x84EF+i];
      var low = (value & 0x0F)+carry;
      var high = value >> 4;
      if (low > 9) {
        low -= 10;
        high++;
      }
      carry = 0;
      if (high > 9) {
        high -= 10;
        carry = 1;
      }
      memory[0x84EF+i] = (high << 4) | low;
    }
  } // stepAED0

  /**
   * ★ `$FC62`: every step and every jump takes one off the counter
   * `($FC60)`; at nought it is 300 again and a unit of energy is lost. Not
   * in the original's demo (`($8210)`).
   */
  energyFC62() {
    var memory = this.memory;
    if (memory[0x8210] !== 0) {
      return;
    }
    var left = (this.word(0xFC60)-1) & 0xFFFF;
    this.setWord(0xFC60, left);
    if (left === 0) {
      this.setWord(0xFC60, 0x012C);
      this.energyLoss83E7(1);
    }
  } // energyFC62

  /**
   * ★ `$83E7`: energy is lost — the glass of milk empties by a line a unit
   * (`($F16A)`, 0-32: the line of the panel takes its three bytes of the
   * empty glass `$8362`). At 32 a life is lost (`($F16B)`).
   * @param {number} units - B.
   * @returns {number} B as the routine leaves it: nought, or what was left
   *          when the glass ran out.
   */
  energyLoss83E7(units) {
    var memory = this.memory;
    this.soundAFB5(0xFF0A, 0x0114, 0x3CC4);
    var level = memory[0xF16A];
    var line = 0x906B+((level*2) & 0xFF);
    var glass = 0x8362+((level*3) & 0xFF);
    do {
      var address = (this.word(line)+0x0B) & 0xFFFF;
      line += 2;
      for (var i = 0; i < 3; i++) {
        memory[(address+i) & 0xFFFF] = memory[glass++];
      }
      memory[0xF16A] = (memory[0xF16A]+1) & 0xFF;
      if (memory[0xF16A] === 0x20) {
        memory[0xF16B] = 1;
        return units;
      }
      units = (units-1) & 0xFF;
    } while (units !== 0);
    return 0;
  } // energyLoss83E7

  // ------------------------------------------------------------ the loss of a life

  /**
   * ★ `$BF41`: six delays, the room going on.
   */
  waitBF41() {
    for (var i = 0; i < 6; i++) {
      this.delayAC3C();
      this.roomRoutineE735();
    }
  } // waitBF41

  /**
   * ★ `$BEF3`: Wally falls to the bottom of the room (`$C032`), 3 points a
   * delay, and lies down — sprites `$9B`, then `$9D`.
   * @returns {number} D: the line he lies on, the bottom + 16.
   */
  dropBEF3() {
    var memory = this.memory;
    var bottom = memory[0xC032+memory[0xE538]];
    for (;;) {
      this.roomRoutineE735();
      this.delayAC3C();
      this.eraseAE3B();
      memory[0xF173] = 0;
      memory[0xF174] = 0;
      var y = (memory[0xAB7B]+3) & 0xFF;
      if (y >= bottom) {
        break;
      }
      memory[0xAB7B] = y;
      this.drawAEF8();
    }
    memory[0xAB7B] = bottom;
    memory[0xF16F] = 0x9B;
    this.drawAEF8();
    this.waitBF41();
    this.eraseAE3B();
    memory[0xF16F] = 0x9D;
    this.drawAEF8();
    return (bottom+0x10) & 0xFF;
  } // dropBEF3

  /**
   * The lying Wally: sprites `$4D` and `$4E` side by side, XORed. ? For the
   * display he is of the layer and keeps Wally's yellow as he rises (the
   * operator, 2026-12-14) — ★ the original leaves him the colours of the
   * cells he crosses.
   */
  lying(x, y) {
    this.setWord(0xAAEB, x | (y << 8));
    this.layerAAF2(0x4D, 0x46);
    this.memory[0xAAEB] = (x+0x10) & 0xFF;
    this.layerAAF2(0x4E, 0x46);
  } // lying

  /**
   * A figure of two sprites the same, one over the other, XORed: Wally
   * coming back. ? Of the layer, in his yellow, as the lying one.
   */
  pair(x, y, sprite) {
    this.setWord(0xAAEB, x | (y << 8));
    this.layerAAF2(sprite, 0x46);
    this.memory[0xAAEC] = (y+0x10) & 0xFF;
    this.layerAAF2(sprite, 0x46);
  } // pair

  /**
   * ★ `$BDA0`: a life is lost when `($F16B)` is set — Wally falls to the
   * bottom of the room and lies, then `$BDAE`.
   * @returns {boolean} True when the pass ends here (`JP $B33F`, or the
   *          end of the game).
   */
  lifeBDA0() {
    if (this.memory[0xF16B] === 0) {
      return false;
    }
    var line = this.dropBEF3();
    this.waitBF41();
    this.eraseAE3B();
    this.lostBDAE(line);
    return true;
  } // lifeBDA0

  /**
   * ★ `$BDAE`: Wally lies for 40 delays and rises out of the picture, 2
   * points a delay; the glass is full again and a life is gone from the
   * panel (`$BE14`). With no life left the game ends (`$B293`); otherwise
   * Wally comes back at the room's place (`$C032`, `$C058`) in five frames
   * `$9F`-`$A4` and the main loop starts again.
   * @param {number} y - D: the line he lies on.
   */
  lostBDAE(y) {
    var memory = this.memory;
    var x = memory[0xAB7A];
    x = x < 0x08 ? 0 : x-0x08;
    if (x >= 0xE0) {
      x = 0xE0;
    }
    this.lying(x, y);
    var i;
    for (i = 0; i < 0x28; i++) {
      this.delayAC3C();
      this.roomRoutineE735();
    }
    for (;;) {
      this.roomRoutineE735();
      this.delayAC3C();
      this.lying(x, y);
      y = (y-2) & 0xFF;
      if (y < 0x30) {
        break;
      }
      this.lying(x, y);
    }
    this.returnBE14();
  } // lostBDAE

  /**
   * ★ `$BE14`: the glass is full again and a life is gone from the panel;
   * with no life left the game ends (`$B293`), otherwise Wally comes back
   * at the room's place in five frames. The room of the balloon comes here
   * straight (`$E9F2`).
   */
  returnBE14() {
    var memory = this.memory;
    var x, y, i;
    memory[0xF16A] = 0;
    this.glass83C2();
    memory[0xAB55] = (memory[0xAB55]-1) & 0xFF;
    memory[0xAAEB] = (memory[0xAB55] << 4) & 0xFF;
    memory[0xAAEC] = 0x10;
    this.spriteAAF2(0x4C);
    if (memory[0xAB55] === 0) {
      // ★ `JP Z,$B293`
      this.endB293();
      return;
    }
    var room = memory[0xE538];
    y = memory[0xC032+room];
    x = memory[0xC058+room];
    this.pair(x, y, 0x9F);
    this.delayAC3C();
    var sprite = 0x9F;
    for (i = 0; i < 5; i++) {
      this.pair(x, y, sprite);
      sprite++;
      this.pair(x, y, sprite);
      this.roomRoutineE735();
      this.delayAC3C();
      this.roomRoutineE735();
      this.delayAC3C();
    }
    this.setWord(0xAB7A, x | (y << 8));
    this.pair(x, y, sprite);
    memory[0xF16B] = 0;
    this.standEA22();
    this.drawAEF8();
    if (memory[0xE538] >= 0x1E) {
      // ★ `$BEC3`: back into the game within the game
      this.arcadeBEC3();
    }
  } // returnBE14

  // ------------------------------------------------------------ the rules of a pass

  /**
   * ★ `$8A88`: after an exchange of objects (`($F168)`) the next one waits
   * until Wally has walked away from the room's object.
   */
  unlock8A88() {
    var memory = this.memory;
    if (memory[0xF168] === 0) {
      return;
    }
    var object = 0x8535+((memory[0xE538]*3) & 0xFF);
    if (((memory[object]-memory[0xAB7A]-0x06) & 0xFF) < 0xF4) {
      memory[0xF168] = 0;
    }
  } // unlock8A88

  /**
   * ★ `$850E`: notes the room as visited (`$84D1`) and the two objects
   * carried as collected (`$8491`, two bytes an object) — the percentage at
   * the end of a game.
   */
  visited850E() {
    var memory = this.memory;
    memory[0x84D1+memory[0xE538]] = 1;
    memory[0x8491+((memory[0x89D0]*2) & 0xFF)] = 1;
    memory[0x8491+((memory[0x89D1]*2) & 0xFF)] = 1;
  } // visited850E

  /**
   * ★ `$E9F5`: the change of a room — the room's variables are reset, the
   * old room is wiped (`$E21B`), the new one built (`$E539`), Wally drawn
   * and the panel's objects printed.
   */
  changeE9F5() {
    var memory = this.memory;
    memory[0xF175] = 0;
    memory[0xF167] = 0;
    memory[0xF177] = 0;
    memory[0xF176] = 0;
    memory[0xE745] = 1;
    memory[0xF23C] = 0x30;
    memory[0xF166] = 0x30;
    memory[0xE9B5] = 0xC8;
    // the wipe takes the picture with Wally in it; he is drawn again below
    this.shown = null;
    this.wipeE21B();
    this.roomE539();
    this.drawAEF8();
    this.objectsE4DF();
  } // changeE9F5

  /** ★ `$8A32`: the sound of an exchange */
  sound8A32() {
    this.soundAFB5(0xFF0A, 0x0114, 0x1401);
  } // sound8A32

  /**
   * ★ The tail of the actions 0 and 1 (`$8A0C`, `$8A5B`): the room's object
   * is XORed away and the one put down XORed in, the panel printed anew.
   * @param {number} entry - The room's object in `$8535`.
   * @param {number} down - The object put down.
   * @param {number} taken - The object taken.
   */
  exchanged(entry, down, taken) {
    var memory = this.memory;
    memory[0xAAEB] = memory[entry];
    memory[0xAAEC] = (memory[entry+1]+0x10) & 0xFF;
    memory[entry+2] = down;
    this.spriteAAF2((down+0x50) & 0xFF);
    this.spriteAAF2((taken+0x50) & 0xFF);
    this.objectsE4DF();
    this.sound8A32();
  } // exchanged

  /**
   * ★ `$BF5D`, the condition 8: the guard of an exit. It holds with the
   * towel (object `$15`) in a pocket, and in any room but `($BF52)`. In
   * that room without the towel Wally is thrown back: seven steps of 2
   * points with the sprites `$A5`-`$AC` at the door, a fall to the bottom
   * of the room, 40 delays — and five units of energy, or the life when the
   * glass is nearly empty. The guard moves to the next room of the ring
   * `$BF55`.
   * @returns {boolean} True when the condition holds; false when the pass
   *          ends here (`JP $B33F`).
   */
  guardBF5D() {
    var memory = this.memory;
    if (memory[0x89D0] === 0x15 || memory[0x89D1] === 0x15 || memory[0xBF52] !== memory[0xE538]) {
      return true;
    }
    this.soundAFB5(0x0000, 0x0101, 0xE600);
    memory[0xF16B] = 1;
    var ring = this.word(0xBF53);
    memory[0xBF52] = memory[ring];
    ring = (ring+1) & 0xFFFF;
    if (memory[ring] === 0xFF) {
      ring = 0xBF55;
    }
    this.setWord(0xBF53, ring);
    this.setWord(0xAAEB, 0x98E8);
    this.spriteAAF2(0xA5);
    var sprite = 0xA5;
    var i;
    for (i = 0; i < 7; i++) {
      this.eraseAE3B();
      memory[0xAB7A] = (memory[0xAB7A]-2) & 0xFF;
      this.drawAEF8();
      this.setWord(0xAAEB, 0x98E8);
      this.spriteAAF2(sprite);
      sprite = (sprite+1) & 0xFF;
      this.spriteAAF2(sprite);
      this.delayAC3C();
      this.roomRoutineE735();
    }
    this.dropBEF3();
    for (i = 0; i < 0x28; i++) {
      this.delayAC3C();
      this.roomRoutineE735();
    }
    this.setWord(0xAAEB, 0x98E8);
    this.spriteAAF2(0xAC);
    this.eraseAE3B();
    if (memory[0xF16A] >= 0x1A) {
      this.lostBDAE(0xA8);
      return false;
    }
    memory[0xF16B] = 0;
    memory[0xF16E] = 0;
    memory[0xF16D] = 0;
    memory[0xF16F] = 0x10;
    this.drawAEF8();
    this.energyLoss83E7(5);
    memory[0xF16B] = 1;
    for (i = 0; i < 0x0A; i++) {
      this.delayAC3C();
      this.roomRoutineE735();
    }
    memory[0xF16B] = 0;
    return false;
  } // guardBF5D

  /**
   * ★ `$8C08`: the script of the room `($E538)` (`$82C6`) — rules
   * `conditions $FD actions $FE`, the end `$FF`. A condition that fails
   * skips to after the next `$FE`. The routines take their parameters out
   * of the script.
   * @returns {boolean} True when the pass ends here (the guard, `$BF5D`).
   */
  script8C08() {
    var memory = this.memory;
    var hl = this.word(0x82C6+((memory[0xE538]*2) & 0xFF));
    var value, holds;
    for (;;) {
      // `$8C17`: a condition, or `$FD` and the actions
      var code = memory[hl];
      hl = (hl+1) & 0xFFFF;
      if (code === 0xFF) {
        return false;
      }
      if (code !== 0xFD) {
        holds = false;
        switch (code) {
          case 0:
            // ★ `$898F`: Wally near a point
            if (((memory[hl]-memory[0xAB7A]-0x09) & 0xFF) < 0xEF) {
              hl = (hl+2) & 0xFFFF;
            } else {
              holds = ((memory[(hl+1) & 0xFFFF]-memory[0xAB7B]-0x03) & 0xFF) >= 0xFA;
              hl = (hl+2) & 0xFFFF;
            }
            break;
          case 1:
            // ★ `$89AC`: Wally at a point, and no exchange just made
            if (memory[0xF168] === 0) {
              if (((memory[hl]-memory[0xAB7A]-0x03) & 0xFF) < 0xFA) {
                hl = (hl+2) & 0xFFFF;
              } else {
                holds = ((memory[(hl+1) & 0xFFFF]-memory[0xAB7B]-0x03) & 0xFF) >= 0xFA;
                hl = (hl+2) & 0xFFFF;
              }
            }
            break;
          case 2:
            // ★ `$89D2`: an object is carried
            value = memory[hl];
            hl = (hl+1) & 0xFFFF;
            holds = value === memory[0x89D0] || value === memory[0x89D1];
            break;
          case 3:
            holds = memory[0xF169] !== 0;
            break;
          case 4:
            holds = memory[0xF162] !== 0;
            break;
          case 5:
            value = memory[hl];
            hl = (hl+1) & 0xFFFF;
            holds = memory[0xF16C] === value;
            break;
          case 6:
            holds = memory[0xF162] === 0;
            break;
          case 7:
            holds = memory[0xF163] === 0;
            break;
          case 8:
            if (!this.guardBF5D()) {
              return true;
            }
            holds = true;
            break;
          default:
            throw new Error('GameLogic: no condition '+code+' of a script');
        }
        if (holds) {
          continue;
        }
        // `$8C2F`: to after the next `$FE`
        do {
          value = memory[hl];
          hl = (hl+1) & 0xFFFF;
        } while (value !== 0xFE);
        continue;
      }
      // `$8C37`: the actions up to `$FE`
      for (;;) {
        code = memory[hl];
        hl = (hl+1) & 0xFFFF;
        if (code === 0xFE) {
          break;
        }
        hl = this.action(code, hl);
      }
    }
  } // script8C08

  /**
   * An action of a script (`$8223`).
   * @param {number} code - Its number.
   * @param {number} hl - The script after it.
   * @returns {number} The script after its parameters.
   */
  action(code, hl) {
    var memory = this.memory;
    var entry = 0x8535+((memory[0xE538]*3) & 0xFF);
    var value;
    switch (code) {
      case 0:
        // ★ `$89ED`: the object named, carried, for the room's
        memory[0xF168] = 1;
        var pocket = memory[hl] === memory[0x89D0] ? 0x89D0 : 0x89D1;
        hl = (hl+1) & 0xFFFF;
        value = memory[pocket];
        memory[pocket] = memory[entry+2];
        this.exchanged(entry, value, memory[pocket]);
        break;
      case 1:
        // ★ `$8A3F`: the room's object into the first pocket, the first
        // into the second, the second into the room
        memory[0xF168] = 1;
        value = memory[0x89D1];
        memory[0x89D1] = memory[0x89D0];
        memory[0x89D0] = memory[entry+2];
        this.exchanged(entry, value, memory[0x89D0]);
        break;
      case 2:
        // ★ `$8AAC`: into another room
        memory[0xE538] = memory[hl];
        memory[0xAB7A] = memory[(hl+1) & 0xFFFF];
        memory[0xAB7B] = memory[(hl+2) & 0xFFFF];
        hl = (hl+3) & 0xFFFF;
        this.standEA22();
        this.soundAFB5(0xC828, 0x0128, 0x02FD);
        this.changeE9F5();
        break;
      case 3:
        this.setFlag(0xF165);
        break;
      case 4:
        this.setFlag(0xF164);
        break;
      case 5:
        memory[0xF164] = 0;
        break;
      case 6:
        memory[0xF165] = 0;
        break;
      case 7:
        this.setFlag(0xF169);
        break;
      case 8:
        memory[0xF169] = 0;
        break;
      case 9:
        // ★ `$8B35`
        memory[0xF162] = 4;
        this.marked(0x8878);
        break;
      case 10:
        memory[0xF16C] = memory[hl];
        hl = (hl+1) & 0xFFFF;
        break;
      case 11:
        memory[0xF162] = (memory[0xF162]-1) & 0xFF;
        break;
      case 12:
        // ★ `$824D`: four cells of the row 12 red, one of them white
        value = memory[hl];
        hl = (hl+1) & 0xFFFF;
        for (var i = 0; i < 4; i++) {
          memory[0x5988+i*6] = 0x42;
        }
        memory[0x5988+((value*6) & 0xFF)] = 0x47;
        break;
      case 13:
        this.magnetE799();
        break;
      case 14:
        // ★ `$8B2A`
        memory[0xF163] = 1;
        this.marked(0x6078);
        break;
      case 15:
        memory[0xF163] = 0;
        break;
      case 16:
      case 17:
      case 18:
      case 19:
      case 20:
        hl = this.actionM4(code, hl) || hl;
        break;
      default:
        throw new Error('GameLogic: no action '+code+' of a script');
    }
    return hl;
  } // action

  /**
   * ★ `$8AD2`, `$8AED`, `$8B08`: a flag of a vessel is set and the panel
   * printed anew (`FULL`) — once.
   */
  setFlag(address) {
    if (this.memory[address] === 0) {
      this.memory[address] = 1;
      this.objectsE4DF();
    }
  } // setFlag

  /** ★ `$8B3E`: sprites `$70` and `$71` XORed at a place, and a sound */
  marked(place) {
    this.setWord(0xAAEB, place);
    this.spriteAAF2(0x70);
    this.spriteAAF2(0x71);
    this.soundAFB5(0x320A, 0x050A, 0x1414);
  } // marked

  /**
   * ★ `$E799`, the action 13: `($E745)` = `$FF` and eighteen attributes
   * `$45` — steps a floor up from row 20, column 13 and down again.
   */
  magnetE799() {
    var memory = this.memory;
    memory[0xE745] = 0xFF;
    var cell = 0x5A8D;
    var i;
    for (i = 0; i < 5; i++) {
      memory[cell] = 0x45;
      memory[cell+1] = 0x45;
      // INC HL, SBC HL,DE ($20), INC HL
      cell = i < 4 ? cell+1-0x20+1 : cell+1;
    }
    for (i = 0; i < 4; i++) {
      cell += 0x21;
      memory[cell] = 0x45;
      memory[cell+1] = 0x45;
      cell++;
    }
  } // magnetE799

  // ------------------------------------------------------------ the main loop

  /**
   * ★ The end of the start of a game, `$B336`-`$B33C`: Wally at x `$58`,
   * y `$98`.
   * @param {number} [room] - ? Another room to start in (`?devRoom=`, the tools).
   * @param {number} [x] - ? Another place of Wally (the tools).
   * @param {number} [y]
   * @param {Function} [prepare] - ? Called before the room is built, as the
   *        tools write to the original's data at `$B321`.
   */
  startB301(room, x, y, prepare) {
    var memory = this.memory;
    this.gameOver = false;
    this.shown = null;
    memory[0xE538] = 1;
    this.setWord(0xF458, 0xF44B);
    this.setWord(0xF38D, 0x7A75);
    this.setWord(0xF38B, 0x7675);
    memory[0xF391] = 0;
    this.clearAFA0();
    this.initF178();
    if (room !== undefined && room !== null) {
      memory[0xE538] = room;
    }
    if (prepare) {
      prepare(this);
    }
    this.roomE539();
    this.printE18F(0x826C, 0, 1);
    this.objectsE4DF();
    this.livesAB6A();
    this.glass83C2();
    this.setWord(0xAB7A, 0x9858);
    if (x !== undefined && x !== null) {
      memory[0xAB7A] = x;
      memory[0xAB7B] = y;
    }
    this.drawAEF8();
  } // startB301

  /**
   * ★ `$B33F`: a pass of the main loop. A pass that the loss of a life or
   * the guard of an exit ends starts the loop again without the last delay
   * (`JP $B33F`).
   */
  passB33F() {
    this.wallyAB7C();
    this.stepsAEB7();
    if (this.lifeBDA0()) {
      return;
    }
    this.unlock8A88();
    this.visited850E();
    this.roomRoutineE735();
    this.foodEE7A();
    if (this.script8C08()) {
      return;
    }
    this.delayAC3C();
  } // passB33F

} // GameLogic

/**
 * ? Wally's colours point by point (COLOURS: NO CLASH; the operator,
 * 2026-12-25) are data: `data/zx/colours.json`, in the format of svision's
 * sprite editor (`/spriteEditor`) — his figures as rows of characters of
 * its palette. Here the characters of that palette and the attribute each
 * of them is: the ink and BRIGHT. tools/mkcolours.mjs holds the palette
 * and the shape of the figures.
 */
GameLogic.COLOUR_PENS = {
  'k': 0x00, 'b': 0x01, 'r': 0x02, 'm': 0x03, 'g': 0x04, 'c': 0x05, 'y': 0x06, 'w': 0x07,
  'B': 0x41, 'R': 0x42, 'M': 0x43, 'G': 0x44, 'C': 0x45, 'Y': 0x46, 'W': 0x47
};

/**
 * ★ Wally's figures: the two sprites of the set `$91EB` he is drawn with
 * (GameLogic#figure), the upper and the lower — the clips of the file of
 * his colours and the figures in them. Walking is the frames 0 to `$0E`
 * (left) and `$10` to `$1E` (right), the jump `$20` higher; a head with the
 * eyes shut comes over the same lower sprite. They are the pairs the
 * original draws in its records (tools/mkcolours.mjs --seen).
 */
GameLogic.WALLY_FIGURES = {
  left: [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15]],
  right: [[16, 17], [18, 19], [20, 21], [22, 23], [24, 25], [26, 27], [28, 29], [30, 31]],
  jumpLeft: [[32, 33], [34, 35], [36, 37], [38, 39], [40, 41], [42, 43], [44, 45], [46, 47]],
  jumpRight: [[48, 49], [50, 51], [52, 53], [54, 55], [56, 57], [58, 59], [60, 61], [62, 63]],
  eyesShutLeft: [[64, 3], [66, 5], [68, 7], [70, 9], [72, 11], [74, 13]],
  eyesShutRight: [[65, 19], [67, 21], [69, 23], [71, 25], [73, 27], [75, 29]],
  other: [[155, 156], [157, 158]]
};

/**
 * ★ The lying Wally (GameLogic#lying — after a life is lost, and rising out
 * of the picture): the two sprites of the set `$91EB` side by side, 32 x 16,
 * the left one and the right one — the sprite `wallyLying` of the file of
 * the colours, its clips and the figures in them. He lies one way only.
 */
GameLogic.LYING_FIGURES = {
  lying: [[0x4D, 0x4E]]
};

/**
 * ? The own colours of the enemies and the devices of the rooms for
 * COLOURS: NO CLASH (the operator, 2026-12-19): the sprite's number in hex
 * -> the attribute, ink and BRIGHT. ★ The original gives them no colour:
 * they take the ink of the cells they cross. The table is the remake's:
 * tools/spritecolours.mjs fills it with the colour each sprite is in most
 * often in the original's pictures, and it may be changed by hand.
 *
 * The keys, the first one found counts (the room in decimal, as the
 * readout in the border shows it): `'room:SPRITE'`, `'SPRITE'` — so a
 * sprite may have another colour in one room: `'25:7B': 0x44`.
 */
GameLogic.SPRITE_COLOURS = {
  '72': 0x05, '73': 0x46, '74': 0x46, '75': 0x44, '76': 0x44, '77': 0x44, '78': 0x44, '79': 0x44,
  '7A': 0x46, '7B': 0x47, '7C': 0x47, '7D': 0x47, '7E': 0x47, '7F': 0x46, '80': 0x46, '81': 0x05,
  '82': 0x05, '83': 0x05, '84': 0x05, '85': 0x05, '8D': 0x46, '8E': 0x46, '8F': 0x46, '90': 0x46,
  '91': 0x46, '92': 0x46, '93': 0x46, '94': 0x46, '95': 0x46, '96': 0x46, '97': 0x46, '98': 0x46,
  '99': 0x46, '9A': 0x46, 'AD': 0x46, 'AE': 0x46, 'AF': 0x46, 'B0': 0x46, 'B1': 0x46, 'B2': 0x46,
  'B3': 0x46, 'B4': 0x46, 'B5': 0x46, 'B6': 0x46, 'B7': 0x46, 'B8': 0x46, 'B9': 0x46, 'BA': 0x46,
  'BB': 0x46, 'BC': 0x46, 'BD': 0x46, 'BE': 0x46, 'C7': 0x46,
  '7:8D': 0x47, '7:8E': 0x47, '7:8F': 0x47,
  '19:90': 0x43, '19:91': 0x43, '19:92': 0x43,
  '22:BB': 0x47, '22:BC': 0x47, '22:BD': 0x47, '22:BE': 0x47,
  '23:BB': 0x44, '23:BC': 0x44, '23:BD': 0x44, '23:BE': 0x44,
  '24:AD': 0x43, '24:AE': 0x43, '24:AF': 0x43, '24:B0': 0x43, '24:B1': 0x43, '24:B2': 0x43,
  '25:99': 0x47, '25:9A': 0x47,
  '27:7F': 0x47, '27:80': 0x47
};
/**
 * ? The own colour of a sprite ({@link GameLogic.SPRITE_COLOURS}).
 * @param {number} room - `($E538)`.
 * @param {number} sprite
 * @returns {number|undefined} The attribute, or undefined when it has none.
 */
GameLogic.ownColour = function(room, sprite) {
  var table = GameLogic.SPRITE_COLOURS;
  var name = sprite.toString(16).toUpperCase();
  var own = table[room+':'+name];
  return own !== undefined ? own : table[name];
};

/**
 * ? The sprites shown with a silhouette with COLOURS: NO CLASH (the
 * operator, 2026-12-20): black behind them and a point round them
 * (GameAreaEntity.silhouette). ★ The original has no masks. The keys as
 * those of GameLogic.SPRITE_COLOURS: 'room:SPRITE' (the room in decimal,
 * the sprite in hex) or 'SPRITE'. ★ The axe turning across the rooms 5,
 * 10, 18, 21 and 29, the sprites `$B3`–`$BA`; the lying Wally rising after a
 * life is lost, `$4D` and `$4E`; the ghosts `$BB`–`$BE` of rooms 22 and 23; the arrows `$90`–`$92` of rooms 4, 8 and 19; the ghosts `$93`–`$98` going up and
 * down in rooms 2, 11, 12, 14 and 17; the chickens `$7B`–`$7E` of room 3; the falling drops `$72` of room 28 (not its
 * fire: Wally lies and rises in front of it anyway).
 */
GameLogic.SILHOUETTES = ['B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'BA', '4D', '4E', '72',
                         'BB', 'BC', 'BD', 'BE', '90', '91', '92',
                         '93', '94', '95', '96', '97', '98', '7B', '7C', '7D', '7E'];
/**
 * ? The sprites of GameLogic.SILHOUETTES whose silhouette has no points
 * under their lowest line — they stand on something it would blacken
 * (Wally himself likewise). None for now.
 */
GameLogic.STANDING = [];
GameLogic.silhouette = function(room, sprite) {
  var name = sprite.toString(16).toUpperCase();
  return GameLogic.SILHOUETTES.indexOf(room+':'+name) >= 0 || GameLogic.SILHOUETTES.indexOf(name) >= 0;
};

if (typeof self !== 'undefined') { self.GameLogic = GameLogic; }
if (typeof module !== 'undefined' && module.exports) { module.exports = GameLogic; }
