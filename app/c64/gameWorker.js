// classic worker script (importScripts): no import, no export — R-001
// begin code

/**
 * The game worker of the Commodore 64 version: keeps the game and ticks. A
 * classic script — the tools load it the same way the browser does
 * (tools/c64/runworker.mjs).
 *
 * **The style is the original's code over its memory, the screen included**
 * (the operator, 2026-12-13; ZADANI chap. 10/2): the worker keeps the 64 KB
 * of a Commodore 64 and the converted routines read and write it at the
 * original's addresses. ★ The original draws the rooms and the panel into a
 * hires bitmap in bank 3 of the VIC-II (the bitmap at `$E000`, its colours
 * at `$CC00`) and its movement reads the colours back (`$4512`); Wally, the
 * object of a room and the enemies are hardware sprites with their shapes
 * in the blocks at `$C000`. So the 16 KB of the bank and the registers of
 * the VIC-II are part of the game's state, not a picture of it. Every
 * screen sends them out (`frame.bank`, `frame.vic`).
 *
 * **C64-M4: the whole game.** The original's game is converted
 * (gameRules.js over gameLogic.js over roomRenderer.js; checked against
 * whole games of the original pass by pass by tools/c64/matchrules.mjs)
 * and the worker's memory is filled out of data/c64/rooms.json,
 * sprites.json, panel.json and game.json. A game starts as the original's
 * does (`$0A02` once, `$4AD8`, `$4B09`) and every tick is a pass of the
 * loop that runs: the main loop `$4B3E` — Wally, the steps, the glass of
 * milk, the loss of a life, the food, the enemies and the devices of the
 * room, its script — or the loop of the game within the game `$8CCE`.
 *
 * ★ **A blocking sequence** — the loss of a life, the guard of an exit,
 * the ride on the bannister — is one pass of the original with its delays
 * (`$4260`) inside. ? The worker runs the pass at once and shows what the
 * screen was at every delay, one a tick; the controls are not read
 * meanwhile, as they are not in the original. ★ The flight of the rocket
 * and the finale have no delay: the worker adds up the time the original
 * takes (GameRules.SCROLL_STEP_CYCLES, FINALE_STEP_CYCLES) and shows a
 * screen whenever a tick's worth of it has gone; a step longer than a tick
 * stays as long as it takes in the original (`holdMs`).
 *
 * ★ **The end of a game** is two screens of the original — the text (lost
 * or won), then the steps and the percentage — and each waits for all
 * keys up and a key (`$51D0`). ? The remake's three controls are its keys.
 * After them the original goes to its title; the worker sends `gameOver`
 * with the result. ★ The original has no score.
 *
 * **The demo.** With `initData.demo` the worker runs the original's demo
 * instead (`$50B3`, GameRules.demo50B3; tools/c64/matchdemo.mjs holds it
 * pass by pass): every tick a pass of its loop `$50E4`, a byte of its
 * script, no controls; `passMs` is the model's (the demo's loop has a
 * longer delay, `$4274`). When the script ends the worker says `demoEnd`.
 *
 * ★ The original's main loop (`$4B3E`) waits for nothing: with Wally
 * standing a pass takes 36 495 cycles = 37.04 ms on average in VICE, about
 * 39 ms when he walks (tools/c64/tracecadence.py). ? The remake ticks every
 * `passMs` = 40 ms (25 passes a second, as the ZX version; the game within
 * the game too) by a recursive `setTimeout`, **one pass a call and
 * nothing is caught up** (R-046): a timer that comes late makes that pass
 * longer, it never makes two passes at once.
 *
 * ★ The original's only chance is the line of the raster (`$422D`:
 * `$D012` EOR `$15`, called from `$47AA` and `$8C4E`). ? The remake has a
 * seeded generator of its own in the raster's place (ZADANI chap. 10/4);
 * `Math.random()` is not used.
 *
 * ★ The original's sound is the SID, written by the main loop: an effect
 * is six or seven writes of one voice, and the chip plays it on by itself —
 * **the sound does not hold the loop** (on the ZX it does). The writes of a
 * screen go out with it (`frame.sid`, C64-M6) as `[cycle, register, byte]`:
 * the cycles between the writes of an effect are the original's
 * (tools/c64/matchsound.mjs), ? and the effects of a screen start at the
 * screen's start, one after another — where in its pass the original makes
 * them the conversion does not count. `frame.clock` is the screen's place
 * on the game's clock, in ms: the model hands the writes to svision's SID
 * by it (audioManager.js hearFrame).
 *
 * The protocol is in WORKER-PROTOCOL.md.
 */

// the operator, 2026-12-14: 25 passes a second, the same as the ZX version
// (★ the original's average pass is 37.04 ms standing, about 39 ms
// walking; 38 ms before)
var PASS_MS = 40;
// ★ a pass of the game within the game `$8CCE`, which has no delay:
// 21 877 cycles = 22.20 ms on average (tools/c64/tracerules.py); ? the
// same tick everywhere, as in the ZX version (22 ms before)
var ARCADE_MS = 40;
// ★ the 6510 of a PAL Commodore 64: 985 248 cycles a second
var CYCLES_PER_MS = 0.985248*1000;
// ★ the room of the moon (25) takes two delays `$4260` more a pass (`$7F73`,
// 23.3 ms each: about 84 ms a pass in the original). A plain pass there is
// three screens — one a delay — and the three take `MOON_MS` together (the
// operator, 2026-12-25: 100 ms as the ZX version; a tick each before, 120 ms)
var MOON_ROOM = 25;
var MOON_SCREENS = 3;
var MOON_MS = 100;
// ★ the bank of the VIC-II: `$C000`-`$FFFF`
var BANK = 0xC000;
var BANK_LENGTH = 0x4000;

// ★ 30 rooms (`$1EBE`)
var ROOMS = 30;

// the data files the memory is filled with
var DATA_FILES = ['c64/rooms', 'c64/sprites', 'c64/panel', 'c64/game'];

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
    // the original's time since the last screen shown, in cycles (elapse)
    elapsed: 0,
    // how long the screen shown last stays, in ms: a tick, or the time the
    // original takes to get to the next one when that is longer
    holdMs: 0,
    // the game's clock in ms: where the screen that is being shown starts.
    // It follows the real time (a late timer moves it on), the sound is
    // placed by it
    clock: 0,
    // when the last tick came (Date.now()), false before the first one
    lastTime: false,
    // ★ `$51D0`: all keys were up since the screen of the end came
    keysUp: false,
    // ? `?devImmortal=1`: the glass of milk is as at the start after every pass
    immortal: false,
    // the 64 KB of the machine
    memory: new Uint8Array(0x10000),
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
    // the screens of the pass still to be shown, one a tick: {bank, vic, sid, ms}
    // (sid: [cycle, register, byte] from the screen's start)
    queue: []
  };
} // reset

/**
 * The game's own seeded generator in the place of the raster line: a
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
 * The screen as it is now, to be shown in a tick of its own: the bank of
 * the VIC-II, its registers and the writes to the SID since the last one.
 */
function snapshot() {
  shoot(0);
} // snapshot

/**
 * @param {number} ms - The original's time the screen took to come where
 * there was no delay (elapse), in ms; nought: a tick.
 */
function shoot(ms) {
  var logic = state.logic;
  // ★ the conversion gives every write the cycles since the write before
  // it in the same effect (0 for an effect's first one)
  var sid = [];
  var cycle = 0;
  for (var i = 0; i < logic.sid.length; i++) {
    var write = logic.sid[i];
    cycle += write[2];
    sid.push([cycle, write[0], write[1]]);
  }
  state.queue.push({bank: state.memory.slice(BANK, BANK+BANK_LENGTH), vic: logic.vic.slice(),
                    sid: sid, ms: ms});
  logic.sid = [];
  state.elapsed = 0;
} // shoot

/**
 * Time of the original that goes by without a delay `$4260`: a screen is
 * shown whenever a tick's worth of it has gone.
 * @param {number} cycles - Cycles of the 6510.
 */
function elapse(cycles) {
  state.elapsed += cycles;
  if (state.elapsed >= state.passMs*CYCLES_PER_MS) {
    shoot(state.elapsed/CYCLES_PER_MS);
  }
} // elapse

/**
 * Is the screen that was queued last the screen as it is now?
 * @returns {boolean}
 */
function shownLast() {
  var last = state.queue[state.queue.length-1];
  var memory = state.memory, vic = state.logic.vic;
  var bank = last.bank, shown = last.vic;
  var from = BANK, length = BANK_LENGTH;
  var i;
  for (i = 0; i < vic.length; i++) {
    if (shown[i] !== vic[i]) {
      return false;
    }
  }
  for (i = 0; i < length; i++) {
    if (bank[i] !== memory[from+i]) {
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
    // ★ `$D020`
    border: shot.vic[0x20] & 0x0F,
    controls: {left: state.controls.left, right: state.controls.right, jump: state.controls.jump},
    seed: state.seed,
    random: state.randomByte,
    passMs: state.passMs,
    // where on the game's clock the screen starts and how long it stays, in ms
    clock: state.clock,
    holdMs: state.holdMs,
    // ★ the loop `$8CCE` runs; the screens of the end: null, 'text', 'stats'
    arcade: state.logic.arcade,
    end: state.logic.end,
    // ★ the original's demo runs (`$50E4`)
    demo: state.logic.demo,
    // the passes of the test flight played so far, or null
    flight: state.flight ? state.flight.at : null,
    // ★ `$1C`, `$34`, the glass `$8A78` (it fills as the energy goes), the
    // steps `$4C48` (BCD)
    room: memory[0x1C],
    lives: memory[0x34],
    energy: 32-memory[0x8A78],
    steps: memory.slice(0x4C48, 0x4C4C),
    // the writes to the SID since the last screen: [cycle, register, byte]
    sid: shot.sid,
    bank: shot.bank,
    vic: shot.vic
  };
} // frame

function post(shot) {
  // ★ the game within the game has no delay and its pass is shorter; a
  // step of a sequence with no delay stays as long as the original takes
  var logic = state.logic;
  var tick = logic.arcade && state.queue.length === 0 && !logic.end ? state.arcadeMs : state.passMs;
  if (shot.tick) {
    // a plain pass of the room of the moon
    tick = shot.tick;
  }
  state.holdMs = Math.max(tick, shot.ms);
  if (state.flight && state.flight.speed > 1 && state.flight.at < state.flight.keys.length) {
    // a test flight that goes faster: ★ the sound does not hold the loop,
    // the chip plays the effects at their own speed while the game goes on
    state.holdMs /= state.flight.speed;
  }
  var message = frame(shot);
  if (!logic.demo) {
    var now = standing();
    message.percent = now.percent;
    message.paces = now.steps;
  }
  postMessage(message, [message.bank.buffer, message.vic.buffer]);
} // post

/**
 * One tick: the next screen of a pass under way, or a pass of the loop that
 * runs (`$4B3E`, `$8CCE`), or — on a screen of the end — the wait for a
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
      // ★ `$51D0`: all keys up, then a key. ? The remake's three controls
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
      if (state.immortal && !logic.end && memory[0x8A78] !== 0) {
        memory[0x8A78] = 0x00;
        memory[0x8A79] = 0x00;
        logic.glassEmpty192C();
      }
      // ★ a pass with no delay at its end (`JMP $4B3E` after a life is
      // lost and after the guard of an exit, every pass of the game within
      // the game)
      if (state.queue.length === 0 || !shownLast()) {
        snapshot();
      }
      if (memory[0x1C] === MOON_ROOM && state.queue.length === MOON_SCREENS && !logic.arcade && !logic.end) {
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
    // ★ the demo's script is over: the original goes to its title (`$5076`)
    state.running = false;
    postMessage({id: 'demoEnd', session: state.session});
    return;
  }
  if (logic.gameOver && state.queue.length === 0) {
    // ★ the original goes to its title (`$4AD5`)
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
  for (var x = 3; x >= 0; x--) {
    var value = memory[0x4C48+x];
    steps = steps*100+(value >> 4)*10+(value & 0x0F);
  }
  // ★ `$4BC4` leaves its sum in `$3A`
  var sum = memory[0x3A];
  var a = (logic.percent4BC4()+memory[0x4C4C]) & 0xFF;
  memory[0x3A] = sum;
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
  // sound placed by the clock keeps up with the real time
  var length = state.holdMs || state.passMs;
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
  // the test flight (testFlightPage.php, tools/c64/mkflight.mjs), or null:
  // the keys as runs `[passes, keys, …]`, the bytes the original read from
  // the raster line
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
  var data = initData.data || {};
  var logic = new GameRules(state.memory);
  DATA_FILES.forEach(function(key) {
    var file = data[key];
    if (!file || !file.segments) {
      throw new Error('the data file '+key+' is missing');
    }
    logic.load(file.segments);
    // the state the original keeps in the operands of its instructions,
    // and what the machine has in its zero page when the program starts
    logic.preset(file.operands);
    logic.preset(file.state);
  });
  state.logic = logic;
  // ★ the raster line (`$422D`); ? the game's own generator. The tools hand
  // over the bytes the original read (`test.random`), used up first
  var test = initData.test || {};
  // — and a test flight those of its game
  var fed = (flight ? flight.random : test.random || []).slice();
  logic.random = function() {
    return fed.length ? fed.shift() : randomByte();
  };
  logic.onDelay = snapshot;
  logic.onKeyWait = snapshot;
  logic.onScrollStep = function() {
    elapse(GameRules.SCROLL_STEP_CYCLES);
  };
  logic.onFinaleStep = function() {
    elapse(GameRules.FINALE_STEP_CYCLES);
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
  // place, and bytes written before he comes into the room
  // ? `?devPoke=`: the same for the developer (R-058)
  var prepare = function() {
    (flight ? [] : (initData.pokes || []).concat(test.pokes || [])).forEach(function(pair) {
      state.memory[pair[0] & 0xFFFF] = pair[1] & 0xFF;
    });
  };
  // ★ once after the program is loaded, before the menu, after it
  logic.init0A02();
  if (initData.demo && !flight) {
    // ★ the original's demo (`$50B3`) over the memory as the tape left it
    // (the title before it does not come to `$4AD8`): every tick a pass of
    // its loop `$50E4`, a byte of its script. ? The bitmap is empty where
    // the original has its title picture left — in cells that stay black
    // on black until something is drawn into them
    logic.demo50B3();
    return;
  }
  logic.game4AD8();
  if (flight) {
    // as a record of the original from its start: the game's own place
    logic.start4B09(room, undefined, undefined, prepare);
  } else if (initData.test) {
    // a record of the original: its room, Wally where the record has him
    // (the game's own place where it names none)
    var given = test.x !== undefined && test.x !== null;
    logic.start4B09(room, given ? test.x : undefined, given ? test.y : undefined, prepare);
  } else if (room === undefined) {
    logic.start4B09(undefined, undefined, undefined, prepare);
  } else {
    // ★ where Wally comes back in that room after a life is lost
    // (`$4370`, `$434A`): a place he can stand at
    logic.start4B09(room, state.memory[0x4370+room], state.memory[0x434A+room], prepare);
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
