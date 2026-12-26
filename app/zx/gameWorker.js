// classic worker script (importScripts): no import, no export — R-001
// begin code

/**
 * The game worker of the ZX version: keeps the game and ticks. A classic
 * script — the tools load it the same way the browser does
 * (tools/runworker.mjs).
 *
 * **The style is the original's code over its memory, video memory
 * included** (the operator, 2026-12-13; ZADANI chap. 10/2): the worker keeps
 * the 64 KB of a ZX Spectrum 48K and the converted routines read and write
 * it at the original's addresses. ★ The original draws straight into the
 * video memory and its movement reads the attributes back (`$C07E`), so the
 * 6912 bytes at `$4000` are part of the game's state, not a picture of it.
 * Every pass sends them out (`frame.screen`).
 *
 * **M4: the whole game.** The original's game is converted (gameRules.js
 * over gameLogic.js over roomRenderer.js; checked against the original pass
 * by pass by tools/matchrules.mjs, with no patch of the original's code)
 * and the worker's memory is filled out of data/zx/rooms.json,
 * sprites.json, panel.json and game.json. A game starts as the original's
 * does (`$B301`) and every tick is a pass of its main loop `$B33F` — Wally,
 * the enemies and the devices of the room, the food, the script of the
 * room — or of the loop `$F491` of the game within the game. The game ends
 * with the original's screens: the text of the end (lost, or won) and the
 * steps with the percentage, a key after each; then the worker says
 * `gameOver` with the result.
 *
 * **The demo.** With `initData.demo` the worker runs the original's demo
 * instead (`$F80E`, GameRules.demoF80E; tools/matchdemo.mjs holds it pass
 * by pass against the original): a pass of its loop `$F834` a tick, Wally
 * walked by the script `$F905` through ten rooms, the controls not read.
 * When the script ends the worker says `demoEnd`.
 *
 * ★ **A blocking sequence** — the wipe of a room, the loss of a life, the
 * guard of an exit, the balloons, the bannister, the alarm clock — is one
 * pass of the original with its delays (`$AC3C`) inside. ? The worker runs
 * the pass at once and shows what the screen was at every delay and at
 * every step of the wipe, one a tick; the controls are not read meanwhile,
 * as they are not in the original. ★ The flight of the rocket and the
 * finale have no such delay: ? there the worker adds up the time the
 * original takes (a line of the rocket's strip `GameRules.SCROLL_STEP_T`,
 * an item of the finale `GameRules.FINALE_ITEM_T`, both measured) and
 * shows a screen whenever a tick's worth has gone.
 *
 * ★ The original runs with the interrupts off and its main loop (`$B33F`)
 * waits for nothing: a pass takes 103 919 T = 29.69 ms on average
 * (tools/tracecadence.py). ? The remake ticks every `passMs` = 40 ms (the operator, 2026-12-14:
 * with the enemies a pass of the original takes 36.5 ms walking and 32.1 ms
 * standing; 30 ms before — the
 * operator, 2026-12-13) by a recursive `setTimeout`, **one pass a call and
 * nothing is caught up** (R-046): a timer that comes late makes that pass
 * longer, it never makes two passes at once. ★ A pass of the game within
 * the game takes 36.3 ms in the original (it has no delay `$AC3C`, its
 * length is the six invaders and its own delay `$F593`); ? the worker ticks
 * every `arcadeMs` = 40 ms there as well (the operator, 2026-12-14: the same
 * everywhere for now, to be revised later).
 *
 * ★ The original's only chance is the register R (`LD A,R` at `$ADA3`,
 * `$B6AF`, `$E853`, `$F41C`). ? The remake has a seeded generator of its
 * own in its place (ZADANI chap. 10/4); `Math.random()` is not used.
 *
 * **M6: the sound.** ★ The original's sound is the beeper in loops inside
 * its passes (`$AFB5`, and `$AFE2` in the game within the game), timed by
 * the program itself. The converted routines make **the original's writes
 * of port `$FE`** in T states (GameLogic.soundAFB5, GameRules.noiseAFE2;
 * tools/matchsound.mjs holds every write against the original) and a frame
 * carries those made since the last screen (`beeper`, `beeperT`), one
 * sound after another, with the place of the frame on the game's clock
 * (`clock`, in ms). ? What is heard is a prepared sound (the operator,
 * 2026-12-26): the frame names the sounds (`sounds`), the audio manager
 * makes a list of pulses of their writes once and keeps it, and the model
 * starts it (audioManager.js frameSound, gameModel.js hearFrame).
 *
 * ★ **The original's sound holds its loop**: the game stands while a
 * sound lasts. ? In the remake a sound that fits into a tick changes
 * nothing — the tick is the original's average pass, sounds included —
 * and **a screen whose sound is longer than a tick stays until the sound
 * ends** (`holdMs`): the guard of an exit, the alarm clock, the exchange of
 * a room last as long as they sound (ZADANI chap. 10).
 *
 * The protocol is in WORKER-PROTOCOL.md.
 */

// the operator, 2026-12-14 (★ the original's pass with the enemies: 36.5 ms
// walking, 32.1 ms standing; 30 ms before)
var PASS_MS = 40;
// ★ a pass of the game within the game: 127 082 T = 36.31 ms on average
// (tools/tracerules.py); ? the operator, 2026-12-14: the same tick everywhere for now
var ARCADE_MS = 40;
// ★ the room of the moon (25) takes two delays `$AC3C` more a pass (`$E6E7`,
// 26 ms each: about 85 ms a pass in the original). A plain pass there is
// three screens — one a delay — and the three take `MOON_MS` together (the
// operator, 2026-12-25: 100 ms; a tick each before, 120 ms)
var MOON_ROOM = 25;
var MOON_SCREENS = 3;
var MOON_MS = 100;
// ★ the Z80 of the ZX Spectrum 48K: 3 500 000 T a second
var T_PER_MS = 3500;
// ★ the video memory of the ZX Spectrum: 6144 bytes of bitmap at `$4000`
// and 768 attributes at `$5800`
var SCREEN = 0x4000;
var ATTRIBUTES = 0x5800;
var SCREEN_LENGTH = 6912;

// ★ 30 rooms (`$8D2E`)
var ROOMS = 30;
// ? `?devRoom=`: the room's variables as the way into a room sets them
// (`$E9F5`, GameLogic.changeE9F5) — the start of a game does not
var ROOM_VARIABLES = [[0xF175, 0], [0xF167, 0], [0xF177, 0], [0xF176, 0], [0xE745, 1],
                      [0xF23C, 0x30], [0xF166, 0x30], [0xE9B5, 0xC8]];

// the data files the memory is filled with; the sound's come first (the
// bytes of the noise the game itself does not use)
var DATA_FILES = ['zx/sound', 'zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game'];
var COLOURS_FILE = 'zx/colours';

var query = (typeof self !== 'undefined' && self.location) ? self.location.search : '';
if (typeof importScripts === 'function') {
  importScripts('roomRenderer.js'+query, 'gameLogic.js'+query, 'gameRules.js'+query);
}

var state = null;
var timer = 0;

function reset() {
  clearTimeout(timer);
  timer = 0;
  state = {
    session: null,
    running: false, paused: false, headless: false,
    passMs: PASS_MS,
    arcadeMs: ARCADE_MS,
    pass: 0,
    // the original's time since the last screen shown, in T (elapse)
    elapsed: 0,
    // the game's clock in ms: where the screen that is being shown starts.
    // It follows the real time (a late timer moves it on), the sound is
    // placed by it
    clock: 0,
    // how long the screen shown last stays, in ms: a tick, or its sound
    holdMs: 0,
    // a test flight that goes faster: where on the game's clock the sound
    // that was sent last is over
    soundEnd: 0,
    // when the last tick came (Date.now()), false before the first one
    lastTime: false,
    // ★ `$B1A3`: all keys were up since the screen of the end came
    keysUp: false,
    // ? `?devImmortal=1`: the glass of milk is full after every pass
    immortal: false,
    // the 64 KB of the machine; the video memory is its `$4000`-`$5AFF`
    memory: new Uint8Array(0x10000),
    // the last write to port `$FE`, bits 0-2
    border: 0,
    // the test flight: {keys: the keys of every pass ('', 'R', 'RJ' …), at,
    // speed}, or null
    flight: null,
    seed: 0,
    // the state of the generator, 32 bits, never nought
    random: 1,
    // the last byte drawn
    randomByte: 0,
    controls: {left: false, right: false, jump: false},
    // a press that also came up before the pass read the controls is kept
    // for that pass
    pressed: {left: false, right: false, jump: false},
    // the original's game over `memory` (GameRules)
    logic: null,
    // the screens of the pass still to be shown, one a tick: {screen,
    // wally, sounds}
    queue: [],
    // the sounds since the last screen: [bc, de, hl] of `$AFB5`,
    // ['noise', pointer] of `$AFE2`
    sounds: [],
    // their writes of port `$FE`: {t, writes: [t, byte, …]} (GameLogic.beeper)
    beeper: null,
  };
} // reset

/**
 * The game's own seeded generator in the place of the register R: a
 * xorshift of 32 bits.
 * @returns {number} A byte.
 */
function randomByte() {
  var x = state.random;
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  x >>>= 0;
  state.random = x;
  state.randomByte = (x >>> 8) & 0xFF;
  return state.randomByte;
} // randomByte

/**
 * The controls as a pass reads them: what is held, and what was pressed
 * since the last pass.
 * @returns {Object} {left, right, jump}
 */
function readControls() {
  var c = state.controls, p = state.pressed;
  var result = {left: c.left || p.left, right: c.right || p.right, jump: c.jump || p.jump};
  p.left = false;
  p.right = false;
  p.jump = false;
  return result;
} // readControls

/**
 * The screen as it is now, to be shown in a tick of its own: the video
 * memory, Wally as he is drawn in it, the sounds since the last one.
 *
 * ★ The original XORs Wally into the picture and makes the cells under him
 * yellow (`$AEF8`). ? The display may show him as a layer of his own
 * instead (ZADANI chap. 10/3), so the frame says where he is, which two
 * sprites he is made of and what the attributes under him were — and
 * which other sprites of the layer are in it, and their colours.
 */
function snapshot() {
  var beeper = state.beeper;
  state.queue.push({screen: state.memory.slice(SCREEN, SCREEN+SCREEN_LENGTH),
                    wally: state.logic.wallyShown(), sprites: state.logic.layeredShown(),
                    spriteParts: state.logic.layeredParts(),
                    // ★ room 29: the line the bars of the magnetic lock reach (`($F166)`)
                    lock: state.memory[0xE538] === 29 ? state.memory[0xF166] : null,
                    sounds: state.sounds,
                    beeper: beeper.writes, beeperT: beeper.t});
  state.sounds = [];
  beeper.writes = [];
  beeper.t = 0;
  state.elapsed = 0;
} // snapshot

/**
 * Time of the original that goes by without a delay `$AC3C`: a screen is
 * shown whenever a tick's worth of it has gone.
 * @param {number} t - T-states.
 */
function elapse(t) {
  state.elapsed += t;
  if (state.elapsed >= state.passMs*T_PER_MS) {
    snapshot();
  }
} // elapse

/**
 * Is the screen that was queued last the screen as it is now?
 * @returns {boolean}
 */
function shownLast() {
  var last = state.queue[state.queue.length-1].screen;
  var memory = state.memory;
  for (var i = 0; i < SCREEN_LENGTH; i++) {
    if (last[i] !== memory[SCREEN+i]) {
      return false;
    }
  }
  return true;
} // shownLast

/**
 * The frame the model draws.
 * @param {Object} shot - A screen of the queue.
 * @returns {Object} The 'frame' message.
 */
function frame(shot) {
  var memory = state.memory;
  return {
    id: 'frame',
    session: state.session,
    pass: state.pass,
    border: state.border,
    controls: {left: state.controls.left, right: state.controls.right, jump: state.controls.jump},
    seed: state.seed,
    random: state.randomByte,
    passMs: state.passMs,
    // where on the game's clock the screen starts and how long it stays, in ms
    clock: state.clock,
    holdMs: state.holdMs,
    // ★ the loop `$F491` runs; the screens of the end: null, 'text', 'stats'
    arcade: state.logic.arcade,
    end: state.logic.end,
    // ★ the original's demo runs (`$F834`)
    demo: state.logic.demo,
    // the passes of the test flight played so far, or null
    flight: state.flight ? state.flight.at : null,
    // ★ `($E538)`, `($AB55)`, `($F16A)`, the steps `$84EF` (BCD)
    room: memory[0xE538],
    lives: memory[0xAB55],
    energy: 32-memory[0xF16A],
    steps: memory.slice(0x84EF, 0x84F3),
    wally: shot.wally,
    // the sprites shown as a layer — the enemies and devices, Wally lying
    // and coming back — 36 bytes each (GameLogic.layeredShown), or null
    sprites: shot.sprites,
    // ? the colours point by point of the sprites of that layer that have
    // them (the lying Wally): {x, y, pen, sprite}, or null
    spriteParts: shot.spriteParts,
    // ★ room 29: the bars of the magnetic lock are in the picture from the
    // line `$30` down to this one, not included (GameRules.lockE746); or null
    lock: shot.lock,
    sounds: shot.sounds,
    // the writes of port `$FE` those sounds are, `[t, byte, …]` in T from
    // the screen's start, and how long they take
    beeper: shot.beeper,
    beeperT: shot.beeperT,
    screen: shot.screen
  };
} // frame

function post(shot) {
  // ★ the sound holds the loop: ? a screen stays a tick, or as long as its
  // sound when that is longer
  var tick = state.logic.arcade && state.queue.length === 0 && !state.logic.end ? state.arcadeMs : state.passMs;
  if (shot.tick) {
    // a plain pass of the room of the moon
    tick = shot.tick;
  }
  state.holdMs = Math.max(tick, shot.beeperT/T_PER_MS);
  if (state.flight && state.flight.speed > 1 && state.flight.at < state.flight.keys.length) {
    // ? a test flight that goes faster: the sound does not hold the loop —
    // it sounds at its own speed while the game goes on, and a sound that
    // would start before it is over is left out (the sound is placed by the
    // game's clock, and that keeps the real time)
    if (shot.beeperT > 0) {
      if (state.clock < state.soundEnd) {
        shot.sounds = [];
        shot.beeper = [];
        shot.beeperT = 0;
      } else {
        state.soundEnd = state.clock+shot.beeperT/T_PER_MS;
      }
    }
    state.holdMs = tick/state.flight.speed;
  }
  var message = frame(shot);
  if (!state.logic.demo) {
    var now = standing();
    message.percent = now.percent;
    message.paces = now.steps;
  }
  postMessage(message, [message.screen.buffer]);
} // post

/**
 * One tick: the next screen of a pass under way, or a pass of the loop that
 * runs (`$B33F`, `$F491`), or — on a screen of the end — the wait for a
 * key.
 */
function pass() {
  state.pass++;
  state.clock += state.holdMs;
  var controls = readControls();
  var logic = state.logic;
  var memory = state.memory;
  if (state.queue.length === 0) {
    if (logic.end) {
      // ★ `$B1A3`: all keys up, then any key. ? The remake's three controls
      // are its keys
      var any = controls.left || controls.right || controls.jump;
      if (!state.keysUp) {
        state.keysUp = !any;
      } else if (any) {
        state.keysUp = false;
        logic.endKey();
      }
      if (state.queue.length === 0) {
        snapshot();
      }
    } else {
      var flight = state.flight;
      if (flight && flight.at < flight.keys.length) {
        // ★ the test flight: the keys of this pass of the solved game
        var keys = flight.keys[flight.at++];
        controls = {left: keys.indexOf('L') >= 0, right: keys.indexOf('R') >= 0, jump: keys.indexOf('J') >= 0};
      }
      logic.controls = controls;
      state.elapsed = 0;
      logic.pass();
      if (state.immortal && !logic.end && (memory[0xF16A] !== 0 || memory[0xF16B] !== 0)) {
        memory[0xF16A] = 0;
        memory[0xF16B] = 0;
        logic.glass83C2();
      }
      // ★ a pass with no delay at its end (`JP $B33F` after a life is
      // lost, every pass of the game within the game)
      if (state.queue.length === 0 || !shownLast()) {
        snapshot();
      }
      if (memory[0xE538] === MOON_ROOM && state.queue.length === MOON_SCREENS && !logic.arcade && !logic.end) {
        // the moon: the pass's three screens share its time
        state.queue.forEach(function(shot) {
          shot.tick = MOON_MS/MOON_SCREENS;
        });
      }
    }
  }
  announceResult();
  post(state.queue.shift());
  if (logic.demoOver && state.queue.length === 0) {
    // ★ the demo's script is over: the original goes to its title (`$B2C5`)
    state.running = false;
    postMessage({id: 'demoEnd', session: state.session});
    return;
  }
  if (logic.gameOver && state.queue.length === 0) {
    // ★ the original goes to its title (`$B2C5`)
    state.running = false;
    var result = logic.result || {percent: 0, steps: 0};
    postMessage({id: 'gameOver', session: state.session, won: logic.won,
                 percent: result.percent, steps: result.steps});
  }
} // pass

/**
 * How the game stands now: the percentage and the steps the original's
 * screen of the end would show. ★ The percentage is the original's own
 * routine run ahead of its time; what it changes in the memory is put back.
 * Every frame of the game carries it, so that EXIT GAME of the pause can
 * store a game left unfinished (operator 2026-12-26).
 */
function standing() {
  var logic = state.logic;
  var memory = state.memory;
  var steps = 0;
  var address;
  for (address = 0x84F2; address >= 0x84EF; address--) {
    steps = steps*100+(memory[address] >> 4)*10+(memory[address] & 0x0F);
  }
  // ★ `$84F4` counts the marks of the objects down while it reads them
  var marks = [];
  for (address = 0x8491; address < 0x84D1; address++) {
    marks.push(memory[address]);
  }
  var a = GameRules.addDaa(logic.percent84F4(), memory[0x84F3]);
  for (address = 0x8491; address < 0x84D1; address++) {
    memory[address] = marks[address-0x8491];
  }
  return {percent: a === 0x99 ? 100 : (a >> 4)*10+(a & 0x0F), steps: steps};
} // standing

/**
 * The game has just found its end — no life left, or Wally awake: `result`
 * with what the original's screen of the steps and the percentage will
 * show two keys later, at once and once. The model stores it in the hall
 * of fame (operator 2026-12-26). ? The percentage is the original's own
 * routine run ahead of its time; what it changes in the memory is put back.
 */
function announceResult() {
  var logic = state.logic;
  if (!logic.end || logic.demo || state.resultSession === state.session) {
    return;
  }
  state.resultSession = state.session;
  var now = standing();
  postMessage({id: 'result', session: state.session, won: logic.won, percent: now.percent, steps: now.steps});
} // announceResult

function schedule() {
  if (!state.running || state.paused || state.headless) {
    return;
  }
  // one pass a call, nothing is caught up (R-046): a late timer makes the
  // screen stay longer and the game's clock goes on by as much, so that the
  // sound placed by the clock keeps up with the real time. A blocking
  // sequence of the game within the game is counted in the delays of the
  // main loop (post)
  var length = state.holdMs;
  timer = setTimeout(function() {
    if (state.running && !state.paused) {
      var now = Date.now();
      if (state.lastTime !== false) {
        state.clock += Math.max(0, now-state.lastTime-length);
      }
      state.lastTime = now;
      pass();
      schedule();
    }
  }, length);
} // schedule

/**
 * A new game.
 * @param {Object} initData - `init.initData` (WORKER-PROTOCOL.md).
 */
function newGame(initData) {
  state.seed = (initData.seed || 0) & 0xFFFF;
  // the seed spread over the 32 bits of the generator's state
  state.random = (Math.imul(state.seed+1, 0x9E3779B1) >>> 0) || 1;
  if (initData.passMs !== undefined) {
    if (!(initData.passMs > 0)) {
      throw new Error('passMs has to be a positive number');
    }
    state.passMs = initData.passMs;
  }
  if (initData.arcadeMs !== undefined) {
    if (!(initData.arcadeMs > 0)) {
      throw new Error('arcadeMs has to be a positive number');
    }
    state.arcadeMs = initData.arcadeMs;
  }
  // the test flight (testFlightPage.php, tools/mkflight.mjs), or null: the
  // keys as runs `[passes, keys, …]`, the bytes of the register R
  var flight = initData.flight || null;
  if (flight) {
    var spread = [];
    for (var r = 0; r < flight.keys.length; r += 2) {
      for (var n = flight.keys[r]; n > 0; n--) {
        spread.push(flight.keys[r+1]);
      }
    }
    state.flight = {keys: spread, at: 0, speed: Math.max(1, flight.speed || 1)};
  }
  state.immortal = !!initData.immortal && !flight;
  // ★ the game's border is black (`$B2FC`)
  state.border = 0;
  var data = initData.data || {};
  var logic = new GameRules(state.memory);
  // ? the colours of the sprites point by point (the sprite editor's file)
  if (data[COLOURS_FILE]) {
    logic.loadColours(data[COLOURS_FILE]);
  }
  DATA_FILES.forEach(function(key) {
    var file = data[key];
    if (!file || !file.segments) {
      throw new Error('the data file '+key+' is missing');
    }
    if (file.filler) {
      // ? the remake's own bytes where the noise reads the program's
      // instructions (the data carry none of the program)
      GameRules.fillNoise(state.memory, file.filler);
    }
    logic.load(file.segments);
    // the state the original keeps in the operands of its instructions,
    // and the state it reads and never writes
    logic.preset(file.operands);
    logic.preset(file.state);
  });
  state.logic = logic;
  // ★ the register R (`$ADA3`, `$E853`, `$F41C`, `$B6AF`); ? the game's own
  // generator. The tools hand
  // over the bytes the original drew (`test.random`), used up first
  var test = initData.test || {};
  // — and a test flight those of its game
  var fed = (flight ? flight.random : test.random || []).slice();
  logic.random = function() {
    return fed.length ? fed.shift() : randomByte();
  };
  logic.onDelay = snapshot;
  logic.onWipeStep = snapshot;
  logic.onSound = function(bc, de, hl) {
    state.sounds.push([bc, de, hl]);
  };
  // ★ `$AFE2`, and where its pointer `($AFE0)` stood
  logic.onNoise = function(pointer) {
    state.sounds.push(['noise', pointer]);
  };
  // the writes of port `$FE` the two make
  state.beeper = {t: 0, writes: []};
  logic.beeper = state.beeper;
  logic.onKeyWait = snapshot;
  logic.onScrollStep = function() {
    elapse(GameRules.SCROLL_STEP_T);
  };
  logic.onFinaleItem = function() {
    elapse(GameRules.FINALE_ITEM_T);
  };
  // ? `?devRoom=`: the game starts in another room (the tools; R-058)
  var room;
  if (flight) {
    // ★ the solved game starts where the original does
    room = flight.room;
  } else if (initData.room !== undefined && initData.room !== null) {
    room = Number(initData.room);
    if (!(room >= 0 && room < ROOMS) || room !== Math.floor(room)) {
      throw new Error('room has to be 0 to '+(ROOMS-1));
    }
  }
  // the tools start a game as their records of the original do: Wally's
  // place, and bytes written before the room is built
  // ? `?devPoke=`: the same for the developer (R-058)
  var prepare = function() {
    (flight ? [] : (initData.pokes || []).concat(test.pokes || [])).forEach(function(pair) {
      state.memory[pair[0] & 0xFFFF] = pair[1] & 0xFF;
    });
  };
  if (initData.demo && !flight) {
    // ★ the original's demo (`$F80E`) over the memory as the tape left it:
    // every tick a pass of its loop `$F834`, a byte of its script
    logic.demoF80E();
  } else if (!flight && test.x !== undefined && test.x !== null) {
    logic.startB301(room, test.x, test.y, prepare);
  } else if (room === undefined) {
    logic.startB301(undefined, undefined, undefined, prepare);
  } else {
    // ★ where Wally comes back in that room after a life is lost
    // (`$C058`, `$C032`): a place he can stand at
    // ★ the start of a game leaves the room's variables as they are — the
    // original sets them on the way into a room (`$E9F5`) and never starts
    // in a room that needs them. Left at zero, the bars of the lock of
    // room 29 would go from the top of the screen, not from the line `$30`
    logic.startB301(room, state.memory[0xC058+room], state.memory[0xC032+room], function() {
      ROOM_VARIABLES.forEach(function(pair) {
        state.memory[pair[0]] = pair[1];
      });
      // ★ and the room's colour: the wipe on the way in gives it to the
      // attributes of rows 5-23 (`$E21B`, the table `$E1F5`) — the start
      // of a game leaves them the `$46` of the cleared screen, right only
      // for the rooms that are yellow (room 3 is white, room 28 cyan)
      state.memory.fill(state.memory[0xE1F5+room], 0x58A0, 0x58A0+0x260);
      prepare();
    });
  }
  snapshot();
} // newGame

onmessage = function(event) {
  var message = event.data;
  switch (message.id) {

    case 'init':
      reset();
      var initData = message.initData || {};
      state.session = message.session === undefined ? null : message.session;
      state.headless = !!initData.headless;
      try {
        newGame(initData);
      } catch (error) {
        postMessage({id: 'error', session: state.session, message: 'gameWorker: '+error.message});
        return;
      }
      state.running = true;
      // the frame of the start: pass 0
      post(state.queue.shift());
      schedule();
      break;

    case 'controls':
      if (!state.running) {
        break;
      }
      Object.keys(state.controls).forEach(function(key) {
        if (key in message) {
          var value = !!message[key];
          if (value && !state.controls[key] && key in state.pressed) {
            state.pressed[key] = true;
          }
          state.controls[key] = value;
        }
      });
      break;

    case 'pause':
      if (state.running && !state.paused) {
        state.paused = true;
        clearTimeout(timer);
        timer = 0;
      }
      break;

    case 'continue':
      if (state.running && state.paused) {
        state.paused = false;
        // the time of the pause is not the timer's lateness
        state.lastTime = false;
        schedule();
      }
      break;

    case 'tick':
      if (state.running && state.headless) {
        pass();
      }
      break;

    case 'reset':
      reset();
      break;
  }
}; // onmessage

reset();
