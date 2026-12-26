// classic worker script (importScripts): no import, no export — R-001
// begin code

/**
 * The game worker of the Amstrad CPC version: keeps the game and ticks. A
 * classic script — the tools load it the same way the browser does
 * (tools/cpc/runworker.mjs).
 *
 * **The style is the original's code over its memory, the screen included**
 * (the operator, 2026-12-13; ZADANI chap. 10/2): the worker keeps the 64 KB
 * of a CPC 464 and the converted routines read and write it at the
 * original's addresses. ★ The original draws everything — the rooms, the
 * panel, Wally and the enemies — into the video memory at `$C000` in mode 0
 * and XORs its sprites there, so the 16 KB of the video memory are part of
 * the game's state, not a picture of it. Every pass sends them out
 * (`frame.video`) with what the firmware was told about the picture: the
 * mode, the sixteen pens and the border.
 *
 * **CPC-M4: the whole game.** The original's main loop (`$341F`) and the
 * loop of its game within the game (`$55B6`) are converted over its
 * memory (gameRules.js on gameLogic.js on roomRenderer.js, held pass by
 * pass against the original by tools/cpc/matchrules.mjs): Wally walks,
 * jumps and falls — ★ he feels the floor in the video memory —, the
 * steps, the glass that fills with time and with every touch, the loss of
 * a life, the scripts of the rooms, the enemies and the devices of every
 * room, the food, the ride down the bannister, the game within the game,
 * the finale. The memory is filled out of data/cpc/rooms.json,
 * sprites.json, panel.json and game.json; a game starts as the original's
 * does (`$2000` once, then `$33D0`).
 *
 * ★ **The end is the original's**: when the lives are gone, or after the
 * finale, the original's two screens — the text, then the steps and the
 * per cent — each waiting for the keys to come up and for a key
 * (`frame.end` = `'text'` / `'stats'`; ? the remake's three controls are
 * its keys). After the second the worker says `gameOver` with `won`,
 * `percent` and `steps`.
 *
 * ★ The original's loops wait for the frame flyback of the firmware
 * (`MC WAIT FLYBACK`, `$5FB7`, and again before it draws Wally): a pass
 * of the main loop is 3 frames = 59.9 ms at its median (2 and 3 without
 * the enemies), a pass of the game within the game 5 frames = 99.8 ms
 * (tools/cpc/tracerules.py). ? The remake ticks every `passMs` = 60 ms,
 * in the game within the game every `arcadeMs` = 60 ms as well (the
 * operator, 2026-12-25), by a recursive
 * `setTimeout`, **one pass a call and nothing is caught up** (R-046): a
 * timer that comes late makes that pass longer, it never makes two passes
 * at once.
 *
 * ★ The keyboard is the firmware's (`KM TEST KEY`): the worker answers
 * for the keys of a control with the control's state. ★ The original's
 * only chance is the register R (`LD A,R` at `$4767`, `$5510`, `$5B36`,
 * `$603D`: Wally's blinking, the drops of room 28, the bombs of the
 * invaders, the colours of the finale's text). ? The remake has a seeded
 * generator of its own in its place (ZADANI chap. 10/4); `Math.random()`
 * is not used.
 *
 * **The demo** (`initData.demo`; the operator, 2026-12-14): the original's
 * demo `$3509` by the original's code over its memory (gameLogic.js,
 * checked pass by pass by tools/cpc/matchdemo.mjs) — the game's own
 * routines of Wally and of thirteen rooms under a script in the place of
 * the keyboard. A pass a tick of `passMs` (the model gives
 * `ScreenLayout.PASS_MS`, the game's tick). When the script is over
 * the worker says `demoEnd` and stops.
 *
 * ★ **A blocking sequence.** The original waits for the frame flyback
 * inside its passes; what takes many frames there — a lost life (430 of
 * them), the guard of a way out, the strip scrolled up line by line — is
 * shown **a screen a wait**, in the game and in the demo alike: the pass
 * is done at once and its screens go out one by one, a frame of the
 * machine each (`DEMO_FRAME_MS`), a line of the strip `DEMO_SCROLL_MS`;
 * the controls are not read meanwhile, as in the original. ★ The finale
 * does not wait for the frame but in delay loops: a screen a loop, held
 * for the time measured on the original (`GameRules.BEEP_US`, `TICK_US`).
 *
 * ★ **The sound** (CPC-M6). The original does not touch the chip: it gives
 * the firmware a block of nine bytes (`SOUND QUEUE`; twelve blocks at
 * `$A7F5`–`$A860` — the program uses eleven of them —, each flushes its
 * channel) and the firmware's sound
 * manager plays it from its interrupt — nothing waits for a sound, the loop
 * goes on. The worker says which blocks a screen has made (`frame.sounds`:
 * `[address, [nine bytes]]` in their order) and the main thread's model of
 * the firmware turns them into the chip's writes (audioManager.js; svision
 * `CPCSoundManager`, held against the original by tools/cpc/matchsound.mjs).
 * `frame.clock` is the screen's place on the game's own clock — the sum of
 * the times the screens before it stayed — so sounds of screens that come
 * close together (the finale's tones, 27 ms apart) keep their distance.
 * The demo makes no sound of its own (`($34E1)`).
 *
 * The protocol is in WORKER-PROTOCOL.md.
 */
// ★ a frame of the machine, in ms: a screen of a pass that waits for many
var DEMO_FRAME_MS = 20;
// a pass with more waits for the frame than this is shown a screen a wait
var DEMO_PASS_WAITS = 8;
// ★ a line of the lift's scroll, in ms: 136 lines in 3.5 s of the original
var DEMO_SCROLL_MS = 26;
// ★ the room of the moon (25, `($4456)`) waits for the frame three times
// more a pass: 8 and 9 frames, 160 to 180 ms in the original. A plain pass
// there — one screen — stays `MOON_MS` (the operator, 2026-12-25: 150 ms;
// a tick as everywhere before)
var MOON_ROOM = 25;
var MOON_MS = 150;

// ? a proposal, the operator has not confirmed it (★ the original's pass
// is 3 frames = 59.9 ms standing, mostly 4 frames walking)
var PASS_MS = 60;
// the game within the game ticks as the game does (the operator,
// 2026-12-25; ★ the original's pass is 5 frames = 99.8 ms, 100 ms before)
var ARCADE_MS = 60;
// ★ the video memory: `$C000`-`$FFFF`
var VIDEO = 0xC000;
var VIDEO_LENGTH = 0x4000;

// ★ 30 rooms (`$2D4A`)
var ROOMS = 30;
// ? `?devRoom=`: the room's variables as the way into a room sets them
// (`$4978`, RoomRenderer.change4978) — the start of a game does not
var ROOM_VARIABLES = [[0x30C7, 0], [0x51BA, 0], [0x51AC, 0], [0x51BC, 0], [0x51BB, 0], [0x51B3, 0],
                      [0x4669, 1], [0x5291, 0x30], [0x51AB, 0x31], [0x4821, 0x78]];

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
    // ? `?devImmortal=1`: the glass is emptied after every pass
    immortal: false,
    // a screen of the end: the keys have come up since it was drawn
    keysUp: false,
    pass: 0,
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
    // a press that also came up before the pass is kept for it
    pressed: {left: false, right: false, jump: false},
    // the original's game over `memory` (GameRules on GameLogic on RoomRenderer)
    renderer: null,
    // the demo runs; the screens of a pass that have not gone out yet
    demo: false,
    queue: [],
    // the game's own clock: how long the screens sent so far have stayed, ms
    clock: 0,
    // ★ the blocks given to `SOUND QUEUE` in the pass, in their order:
    // `[address, [nine bytes]]` (the main thread's firmware plays them)
    sounds: []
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
 * ★ `KM TEST KEY` for a pass: the keys of a control (GameLogic.KEYS_*)
 * are down when the control is; ? ESC (`$42`) never — leaving a game is
 * the model's matter.
 * @param {Object} controls - {left, right, jump}
 * @returns {Function} key → boolean
 */
function keyboard(controls) {
  return function(key) {
    if (GameLogic.KEYS_JUMP.indexOf(key) >= 0) {
      return controls.jump;
    }
    if (GameLogic.KEYS_RIGHT.indexOf(key) >= 0) {
      return controls.right;
    }
    if (GameLogic.KEYS_LEFT.indexOf(key) >= 0) {
      return controls.left;
    }
    return false;
  };
} // keyboard

/**
 * The frame the model draws.
 * @returns {Object} The 'frame' message.
 */
function frame() {
  return {
    id: 'frame',
    demo: state.demo,
    session: state.session,
    pass: state.pass,
    border: state.renderer.border,
    controls: {left: state.controls.left, right: state.controls.right, jump: state.controls.jump},
    seed: state.seed,
    random: state.randomByte,
    passMs: state.passMs,
    // ★ `$4456`
    room: state.memory[0x4456],
    // ★ `$5873`: Wally's x and y; `$30C8`: the lives
    wally: [state.memory[0x5873], state.memory[0x5874]],
    lives: state.memory[0x30C8],
    // the loop of the game within the game runs; a screen of the end waits for a key
    arcade: !!state.renderer.arcade,
    end: state.renderer.end || null,
    // the passes of the test flight played so far, or null
    flight: state.flight ? state.flight.at : null,
    sounds: state.sounds,
    // how many of the pass's sounds had been made when this screen was taken
    soundCount: state.sounds.length,
    video: state.memory.slice(VIDEO, VIDEO+VIDEO_LENGTH),
    mode: state.renderer.mode,
    inks: state.renderer.inks.slice(),
    // ★ the second colour of every pen and the two periods of the flashing, frames
    inks2: state.renderer.inks2.slice(),
    flashing: state.renderer.flashing.slice()
  };
} // frame

function post() {
  var message = frame();
  delete message.soundCount;
  message.clock = state.clock;
  if (!state.demo) {
    var now = standing();
    message.percent = now.percent;
    message.paces = now.steps;
  }
  postMessage(message, [message.video.buffer]);
} // post

/**
 * A screen of a pass kept for later: what the model would get now.
 * @param {number} ms - How long it stays.
 */
function keep(ms) {
  var message = frame();
  message.holdMs = ms;
  state.queue.push(message);
} // keep

/**
 * ★ One pass of the loop that runs (`$341F`, `$55B6`), or of the demo's
 * (`$353B`), or — on a screen of the end — the wait for a key. Its
 * screens are in `queue`: one for a pass of the usual kind, a screen a
 * wait for the frame when the pass waits for many, a screen a delay loop.
 */
function runPass() {
  var logic = state.renderer;
  state.pass++;
  logic.calls.length = 0;
  state.sounds = [];
  var screens = [];
  logic.onFlyback = function() {
    screens.push(frame());
  };
  logic.onScroll = function() {
    keep(DEMO_SCROLL_MS);
  };
  logic.onDelay = function(us) {
    keep(us/1000);
  };
  var tick = state.passMs;
  if (state.demo) {
    logic.pass353B();
  } else if (logic.end) {
    // ★ `$328A`: all keys up, then any key. ? The remake's three controls
    // are its keys
    var controls = readControls();
    var any = controls.left || controls.right || controls.jump;
    if (!state.keysUp) {
      state.keysUp = !any;
    } else if (any) {
      state.keysUp = false;
      logic.endKey();
    }
  } else {
    var held = readControls();
    var flight = state.flight;
    if (flight && flight.at < flight.keys.length) {
      // ★ the test flight: the keys of this pass of its game
      var keys = flight.keys[flight.at++];
      held = {left: keys.indexOf('L') >= 0, right: keys.indexOf('R') >= 0, jump: keys.indexOf('J') >= 0};
    }
    logic.onKey = keyboard(held);
    if (logic.arcade) {
      tick = state.arcadeMs;
    }
    logic.pass();
    if (state.immortal && !logic.end) {
      state.memory[0x51B0] = 0;
      if (state.memory[0x51AF] !== 0) {
        state.memory[0x51AF] = 0;
        var mask = state.memory[0x21E9];
        logic.glass2319();
        state.memory[0x21E9] = mask;
      }
    }
  }
  logic.onFlyback = null;
  logic.onScroll = null;
  logic.onDelay = null;
  announceResult();
  if (screens.length > DEMO_PASS_WAITS) {
    screens.forEach(function(message) {
      message.holdMs = DEMO_FRAME_MS;
      state.queue.push(message);
    });
  }
  if (!state.queue.length && state.memory[0x4456] === MOON_ROOM && !logic.arcade && !logic.end) {
    // the moon: a plain pass takes longer
    tick = MOON_MS;
  }
  if (!logic.demoOver) {
    keep(state.queue.length ? DEMO_FRAME_MS : tick);
  }
  // ★ every screen of the pass carries the sounds made since the screen
  // before it: a pass that takes long (the finale, a lost life) sounds as
  // it goes, not all at once
  var all = state.sounds;
  var from = 0;
  state.queue.forEach(function(message) {
    var to = Math.max(from, message.soundCount);
    message.sounds = all.slice(from, to);
    from = to;
    delete message.soundCount;
  });
  if (state.queue.length && from < all.length) {
    var last = state.queue[state.queue.length-1];
    last.sounds = last.sounds.concat(all.slice(from));
  }
} // runPass

/** the steps of the game, out of the BCD digits at `$24B5` */
function steps() {
  var result = 0;
  for (var address = 0x24B8; address >= 0x24B5; address--) {
    var value = state.memory[address];
    result = result*100+(value >> 4)*10+(value & 0x0F);
  }
  return result;
} // steps

/**
 * How the game stands now: the percentage and the steps the original's
 * screen of the end would show. ★ The percentage is the original's own
 * routine run ahead of its time; what it changes in the memory is put back.
 * Every frame of the game carries it, so that EXIT GAME of the pause can
 * store a game left unfinished (operator 2026-12-26).
 */
function standing() {
  var logic = state.renderer;
  var memory = state.memory;
  // ★ `$24BA` counts the marks of the objects down while it reads them
  var marks = [];
  var address;
  for (address = 0x2457; address < 0x2497; address++) {
    marks.push(memory[address]);
  }
  var a = GameRules.addDaa(logic.percent24BA(), memory[0x24B9]);
  for (address = 0x2457; address < 0x2497; address++) {
    memory[address] = marks[address-0x2457];
  }
  return {percent: a === 0x99 ? 100 : (a >> 4)*10+(a & 0x0F), steps: steps()};
} // standing

/**
 * The game has just found its end — no life left, or Wally awake: `result`
 * with what the original's screen of the steps and the percentage will
 * show two keys later, at once and once. The model stores it in the hall
 * of fame (operator 2026-12-26). ? The percentage is the original's own
 * routine run ahead of its time; what it changes in the memory is put back.
 */
function announceResult() {
  var logic = state.renderer;
  if (!logic.end || state.demo || state.resultSession === state.session) {
    return;
  }
  state.resultSession = state.session;
  var now = standing();
  postMessage({id: 'result', session: state.session, won: !!logic.won, percent: now.percent, steps: now.steps});
} // announceResult

/**
 * The next screen out; when the demo's script is over, `demoEnd`, when the
 * original's screens of the end are over, `gameOver`.
 * @returns {number} How long the screen stays, in ms; 0 at the end.
 */
function step() {
  if (!state.queue.length) {
    runPass();
  }
  var hold = 0;
  if (state.queue.length) {
    var message = state.queue.shift();
    // how many screens of the pass are still to come
    message.queued = state.queue.length;
    if (state.flight && state.flight.speed > 1 && state.flight.at < state.flight.keys.length) {
      // a test flight that goes faster: ★ the sound does not hold the
      // loop, the firmware plays the sounds at their own speed while the
      // game goes on
      message.holdMs /= state.flight.speed;
    }
    // ★ where the screen is on the game's clock: its sounds are placed by it
    message.clock = state.clock;
    state.clock += message.holdMs;
    if (!state.demo) {
      var now = standing();
      message.percent = now.percent;
      message.paces = now.steps;
    }
    postMessage(message, [message.video.buffer]);
    hold = message.holdMs;
  }
  if (!state.queue.length) {
    if (state.renderer.demoOver) {
      state.running = false;
      postMessage({id: 'demoEnd', session: state.session});
      return 0;
    }
    if (state.renderer.gameOver) {
      // ★ the original goes to its title (`$34E2`)
      state.running = false;
      var logic = state.renderer;
      postMessage({id: 'gameOver', session: state.session, won: !!logic.won,
                   percent: logic.percent || 0, steps: logic.steps === undefined ? steps() : logic.steps});
      return 0;
    }
  }
  return hold;
} // step

/** one screen: a pass of the main loop, or the next screen of a pass that waits for many */
function pass() {
  return step();
} // pass

function schedule() {
  if (!state.running || state.paused || state.headless) {
    return;
  }
  // one pass a call, nothing is caught up (R-046); the screen that goes
  // out says how long it stays
  timer = setTimeout(function() {
    if (state.running && !state.paused) {
      state.wait = step();
      schedule();
    }
  }, state.wait);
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
  var data = initData.data || {};
  state.demo = !!initData.demo;
  state.wait = state.passMs;
  if (initData.arcadeMs !== undefined) {
    if (!(initData.arcadeMs > 0)) {
      throw new Error('arcadeMs has to be a positive number');
    }
    state.arcadeMs = initData.arcadeMs;
  }
  // the test flight (testFlightPage.php, tools/cpc/mkflight.mjs), or null:
  // the keys as runs `[passes, keys, …]`, the bytes of the register R
  var flight = initData.flight || null;
  if (flight) {
    var spread = [];
    for (var r = 0; r < flight.keys.length; r += 2) {
      for (var n = flight.keys[r]; n > 0; n--) {
        spread.push(flight.keys[r+1]);
      }
    }
    state.flight = {keys: spread, at: 0, speed: Math.max(1, flight.speed || 1)};
    state.demo = false;
  }
  state.immortal = !!initData.immortal && !flight;
  var renderer = new GameRules(state.memory);
  ['cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game'].forEach(function(key) {
    var file = data[key];
    if (!file || !file.segments) {
      throw new Error('the data file '+key+' is missing');
    }
    renderer.load(file.segments);
    // the state the original keeps in the operands of its instructions
    renderer.preset(file.operands);
  });
  state.renderer = renderer;
  var test = initData.test || {};
  // ? `?devRoom=`: the game starts in another room (the tools; R-058)
  // ? `?devPoke=`: bytes written into the original's data before the room is built
  // ★ a test flight is a game from the original's start
  var pokes = flight ? [] : (initData.pokes || []).concat(test.pokes || []);
  if (!flight && initData.room !== undefined && initData.room !== null) {
    var room = Number(initData.room);
    if (!(room >= 0 && room < ROOMS) || room !== Math.floor(room)) {
      throw new Error('room has to be 0 to '+(ROOMS-1));
    }
    pokes.unshift([0x4456, room]);
    if (!initData.test) {
      // ★ the start of a game leaves the room's variables as they are — the
      // original sets them on the way into a room (`$4978`) and never
      // starts in a room that needs them. Left at zero, the bars of the
      // lock of room 29 would go from the top of the screen, not from the
      // line `$31`
      pokes = ROOM_VARIABLES.concat(pokes);
    }
  }
  // ★ the register R is the game's own generator, over the bytes the
  // original read (`test.random`, the tools), used up first
  var fed = (flight ? flight.random : test.random || []).slice();
  renderer.random = function() {
    var own = randomByte();
    return fed.length ? fed.shift() & 0xFF : own;
  };
  // ★ `SOUND QUEUE`: the block as it is at the call — the finale writes
  // the tone into its block before every call (`$3DB4`)
  renderer.onSound = function(address) {
    state.sounds.push([address, Array.prototype.slice.call(state.memory, address, address+9)]);
  };
  // ★ once after the program is loaded, then the start of a game
  renderer.init2000();
  if (state.demo) {
    // ★ the title's state and the demo's start
    renderer.title34E5();
    renderer.demo3509();
  } else {
    // the tools: a record of the game without the enemies (CPC-M3)
    renderer.enemies = flight ? true : test.enemies !== false;
    renderer.game33D0({pokes: pokes, late: flight ? undefined : test.late});
  }
  renderer.calls.length = 0;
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
      post();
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
        schedule();
      }
      break;

    case 'tick':
      // headless: a screen a tick — a pass, but for the passes that wait for many frames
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
