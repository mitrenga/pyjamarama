const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { C64TextModeEntity } = await import('../svision/js/platform/canvas2D/c64/c64TextModeEntity.js?ver='+window.srcVersion);
const { C64Color } = await import('../svision/js/platform/canvas2D/c64/c64Color.js?ver='+window.srcVersion);
const { TurboLoader } = await import('./turboLoader.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
// begin code

/**
 * Loading from tape, the way the Commodore 64 original does it: `LOAD`
 * typed at the BASIC, the short file the KERNAL finds and loads, `RUN`, and
 * then the tape's own loader with its stripes over the whole dark screen
 * until the title picture comes.
 *
 * ★ The tape (sources/docs/c64/tape_layout.md): one file `PYJAMARAMA` for
 * the KERNAL — `10 SYS2061` and a loader of 188 bytes — and one long block
 * that loader reads itself: a pilot of 1 024 pulses, then 41 260 bytes, a
 * pulse a bit, three and a half minutes of it. The loader turns the screen
 * off and does `INC $D020` on every pulse, so the whole picture is stripes
 * of the sixteen colours: 26 lines of the raster each in the pilot, 7 or 13
 * in the data. The stripes here are the work of turboLoader.js — the
 * loader's three loops cycle by cycle, held against the original's loader
 * over the whole tape (tools/c64/matchtape.mjs) — and every frame shows
 * the colour `$D020` had on each line of the raster.
 *
 * ★ The Commodore 64 does not play the tape through its speaker: the load
 * is silent.
 *
 * Not a byte of the program is in the remake's data. The pilot is the
 * tape's own (data/c64/tape.json `tape`); the data are pulses drawn by a
 * seeded generator with the tape's share of long ones.
 *
 * ? The remake shortens the waits (as its siblings do): the KERNAL's
 * search and load to SEARCH_MS, FOUND_MS and LOAD_MS, the silence before
 * the pilot to GAP_MS and the three and a half minutes of data to
 * PROGRAM_MS; data/c64/tape.json keeps the tape's own numbers. The pilot is
 * whole. After the data the original unscrambles the program with the
 * screen still dark (`$09F7`, 1.13 s) and shows its title.
 *
 * The title itself is the application's `TapeTitleModel` (mainModel.js;
 * the operator, 2026-12-14): the original's title with its tune — a key,
 * or the tune once round, and the remake's menu is back. ? The original
 * goes on to its own menu of the controls.
 */
export class TapeLoadingModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'TapeLoadingModel';

    this.textEntity = null;
    this.tape = null;
    this.loader = null;
    this.steps = [];
    this.stepIndex = 0;
    this.startTime = false;
    // the loader's clock: the timestamp of its cycle 0, or false
    this.loaderStart = false;
    // whether the tape still runs past the loader
    this.feeding = false;
    // the cycle of the tape's next edge and what is left of its parts
    this.nextEdge = 0;
    this.pilotLeft = 0;
    this.syncLeft = 0;
    // the state of the generator of the data's pulses, 32 bits, never nought
    this.noise = 0x9E3779B1;
    // the writes to `$D020` the picture is drawn from: {cycle, color}, and
    // the colour before the first of them
    this.borderWrites = [];
    this.borderBefore = 0;
  } // constructor

  init() {
    super.init();

    this.borderEntity.bkColor = C64Color.color(TapeLoadingModel.BASIC_BORDER);
    this.desktopEntity.bkColor = C64Color.color(TapeLoadingModel.BASIC_BACKGROUND);

    this.textEntity = new C64TextModeEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight, this.app.fonts.c64Fonts8x8);
    this.desktopEntity.addEntity(this.textEntity);
    this.textEntity.textRAM.setBackground(TapeLoadingModel.BASIC_BACKGROUND).clear(TapeLoadingModel.BASIC_TEXT);

    // the tape: at once from localStorage, or from the server when it is
    // missing there (R-062)
    this.loadDataFiles(['c64/tape'], (files) => this.initData(files));
  } // init

  /**
   * The part of init() that needs the data files.
   * @param {Object|null} files - The tape, or null.
   */
  initData(files) {
    if (this.app.model !== this) {
      return;
    }
    files = files || {};
    this.tape = files['c64/tape'];
    var text = this.textEntity.textRAM;
    if (!this.tape || !this.tape.loader) {
      text.print('\nTAPE DATA MISSING (TOOLS/C64/MKTAPE.PY)\n');
      this.sendEvent(3000, {id: 'setMenuModel'});
      return;
    }
    this.loader = new TurboLoader(this.tape.loader);
    this.buildSteps();
  } // initData

  newBorderEntity() {
    // no X in the border, like the other screens: a click or a touch
    // anywhere, or a key, goes back to the menu
    return new BorderEntity(false, false);
  } // newBorderEntity

  /**
   * The screen off or on (`$D011` bit 4): off, the whole picture has the
   * colour of the border.
   * @param {boolean} on - Whether the screen shows.
   */
  display(on) {
    this.textEntity.hide = !on;
    this.desktopEntity.bkColor = on ? C64Color.color(TapeLoadingModel.BASIC_BACKGROUND) : false;
  } // display

  /**
   * The load as a script: what comes on the screen and when, in
   * milliseconds from the start.
   */
  buildSteps() {
    var text = this.textEntity.textRAM;
    var messages = this.tape.kernal.messages;
    var steps = [];
    var now = 0;
    var add = (delay, run) => {
      now += delay;
      steps.push({at: now, run: run});
    };
    var type = (command) => {
      for (var c = 0; c < command.length; c++) {
        let ch = command.charAt(c);
        add(TapeLoadingModel.KEY_TYPE_MS, () => text.print(ch));
      }
      add(TapeLoadingModel.KEY_TYPE_MS, () => text.print('\n'));
    };

    add(0, () => {
      text.clear(TapeLoadingModel.BASIC_TEXT);
      TapeLoadingModel.BANNER.forEach((line) => text.print(line+'\n'));
      text.showCursor(true);
    });
    add(TapeLoadingModel.PROMPT_MS, () => {});
    type('LOAD');
    // ★ the KERNAL: PRESS PLAY ON TAPE, then OK and the screen off while
    // it reads
    add(0, () => {
      text.showCursor(false);
      text.print('\n'+messages.pressPlay+'\n');
    });
    add(TapeLoadingModel.PLAY_MS, () => {
      text.print(messages.ok+'\n');
      text.print('\n'+messages.searching.trim()+'\n');
      this.display(false);
    });
    add(TapeLoadingModel.SEARCH_MS, () => {
      text.print(messages.found+this.tape.kernal.name+'\n');
      this.display(true);
    });
    add(TapeLoadingModel.FOUND_MS, () => {
      text.print(messages.loading+'\n');
      this.display(false);
    });
    // ★ SHIFT + RUN/STOP has put `RUN` into the keyboard's queue with the
    // `LOAD`: the screen comes back with READY. and RUN on it and the
    // tape's loader (`$080D`) turns it off again at once — the lines only
    // flash (the operator, 2026-12-14; typed out key by key before)
    add(TapeLoadingModel.LOAD_MS, () => {
      text.print('READY.\n');
      text.print('RUN\n');
      this.display(true);
    });
    add(TapeLoadingModel.RUN_MS, () => this.startLoader());
    var cycles = TapeLoadingModel.GAP_MS*ScreenLayout.CLOCK/1000
                 +this.tape.tape.pilotPulses*this.tape.tape.pilotWidth+this.tape.tape.syncWidth;
    add(Math.round(cycles*1000/ScreenLayout.CLOCK)+TapeLoadingModel.PROGRAM_MS, () => {
      // the block is over: the stripes stop where they are
      this.feeding = false;
    });
    // ★ `$09F7`: the program unscrambles itself, then draws its title
    // ★ … with its tune: mainModel.js as the application's TapeTitleModel,
    // which goes back to the menu (the operator, 2026-12-14)
    add(Math.round(this.tape.cycles.unscramble*1000/ScreenLayout.CLOCK), () => this.app.setModel('TapeTitleModel'));

    this.steps = steps;
    this.stepIndex = 0;
  } // buildSteps

  /**
   * ★ `$080D`: the screen goes off and the loader polls the tape. The
   * tape comes after GAP_MS: the pilot, the short pulse that ends it and
   * the data.
   */
  startLoader() {
    this.display(false);
    this.loader.reset(0);
    this.loaderStart = this.app.now;
    this.feeding = true;
    this.nextEdge = Math.round(TapeLoadingModel.GAP_MS*ScreenLayout.CLOCK/1000);
    this.pilotLeft = this.tape.tape.pilotPulses;
    this.syncLeft = 1;
    this.borderWrites = [];
    this.borderBefore = this.tape.loader.border & 0x0F;
  } // startLoader

  /**
   * The width of the tape's next pulse, in cycles.
   * @returns {number}
   */
  nextWidth() {
    var tape = this.tape.tape;
    if (this.pilotLeft > 0) {
      this.pilotLeft--;
      return tape.pilotWidth;
    }
    if (this.syncLeft > 0) {
      this.syncLeft--;
      return tape.syncWidth;
    }
    // the data: a pulse a bit, long ones as often as on the tape
    var x = this.noise;
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    this.noise = x;
    return (x % tape.dataPulses) < tape.longPulses ? tape.longWidth : tape.shortWidth;
  } // nextWidth

  /**
   * Runs the tape and the loader up to a cycle and makes the picture of
   * the frame before the one the cycle is in: the colour of `$D020` on
   * every line.
   * @param {number} cycle - The loader's cycle now.
   */
  runLoader(cycle) {
    if (this.feeding) {
      while (this.nextEdge <= cycle) {
        this.loader.edge(this.nextEdge);
        this.nextEdge += this.nextWidth();
      }
      var writes = this.loader.takeWrites();
      for (var w = 0; w < writes.length; w++) {
        this.borderWrites.push(writes[w]);
      }
    }
    // ★ a PAL frame: 312 lines of 63 cycles; the picture's first line is
    // line 51 of the raster. The frame shown is the last one the machine
    // has finished, so that all its lines are known
    var frame = cycle-(cycle%ScreenLayout.FRAME_CYCLES)-ScreenLayout.FRAME_CYCLES;
    var top = -this.borderHeight;
    var bottom = this.desktopHeight+this.borderHeight;
    var first = frame+(TapeLoadingModel.FIRST_LINE+top)*TapeLoadingModel.LINE_CYCLES;
    // the writes before the top of the picture only leave their colour
    var drop = 0;
    while (drop < this.borderWrites.length && this.borderWrites[drop].cycle <= first) {
      this.borderBefore = this.borderWrites[drop].color;
      drop++;
    }
    if (drop > 0) {
      this.borderWrites.splice(0, drop);
    }
    var lines = [];
    var color = this.borderBefore;
    var index = 0;
    var start = top;
    for (var line = top; line < bottom; line++) {
      var at = frame+(TapeLoadingModel.FIRST_LINE+line)*TapeLoadingModel.LINE_CYCLES;
      var now = color;
      while (index < this.borderWrites.length && this.borderWrites[index].cycle <= at) {
        now = this.borderWrites[index].color;
        index++;
      }
      if (now != color) {
        if (line > start) {
          lines.push({line: start, height: line-start, color: color});
        }
        color = now;
        start = line;
      }
    }
    lines.push({line: start, height: bottom-start, color: color});
    this.borderEntity.lines = lines;
  } // runLoader

  shutdown() {
    super.shutdown();
    this.borderEntity.lines = false;
  } // shutdown

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {

      case 'setMenuModel':
        this.app.setModel('MenuModel');
        return true;

      case 'keyPress':
        switch (event.key) {
          case 'Escape':
          case 'GamepadExit':
          case ' ':
          case 'Enter':
          case 'GamepadOK':
            this.app.setModel('MenuModel');
            return true;
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            this.app.inputEventsManager.keysMap[event.key] = this.borderEntity;
            return true;
          case 'Touch':
            this.app.inputEventsManager.touchesMap[event.identifier] = this.borderEntity;
            return true;
        }
        break;

      case 'keyRelease':
        switch (event.key) {
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            if (this.app.inputEventsManager.keysMap[event.key] === this.borderEntity) {
              this.app.setModel('MenuModel');
            }
            return true;
          case 'Touch':
            if (this.app.inputEventsManager.touchesMap[event.identifier] === this.borderEntity) {
              this.app.setModel('MenuModel');
            }
            return true;
        }
        break;
    }

    return false;
  } // handleEvent

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.steps.length != 0) {
      if (this.startTime === false) {
        this.startTime = timestamp;
      }
      var elapsed = timestamp-this.startTime;
      while (this.app.model === this && this.stepIndex < this.steps.length && elapsed >= this.steps[this.stepIndex].at) {
        this.steps[this.stepIndex].run();
        this.stepIndex++;
      }
      if (this.app.model !== this) {
        return;
      }
      if (this.loaderStart !== false) {
        this.runLoader(Math.floor((timestamp-this.loaderStart)*ScreenLayout.CLOCK/1000));
      }
    }
    this.drawModel();
  } // loopModel

} // TapeLoadingModel

/** ★ the colours of the BASIC after the machine is switched on: `$D020`, `$D021`, the text */
TapeLoadingModel.BASIC_BORDER = 14;
TapeLoadingModel.BASIC_BACKGROUND = 6;
TapeLoadingModel.BASIC_TEXT = 14;
/** ★ what the BASIC says after the machine is switched on */
TapeLoadingModel.BANNER = ['', '    **** COMMODORE 64 BASIC V2 ****', '', ' 64K RAM SYSTEM  38911 BASIC BYTES FREE', '', 'READY.'];
/** ★ the picture's first line on the raster, and the cycles of a line */
TapeLoadingModel.FIRST_LINE = 51;
TapeLoadingModel.LINE_CYCLES = 63;
/** before a command is typed, in ms */
TapeLoadingModel.PROMPT_MS = 1000;
/** between the keys of a command typed, in ms */
TapeLoadingModel.KEY_TYPE_MS = 200;
/** PRESS PLAY ON TAPE until the key of the recorder goes down, in ms */
TapeLoadingModel.PLAY_MS = 1500;
/** the KERNAL searches for the file with the screen off, in ms (the tape's: about 13 s) */
TapeLoadingModel.SEARCH_MS = 3000;
/** FOUND stays on the screen, in ms (the KERNAL's: 8.5 s, or until a key) */
TapeLoadingModel.FOUND_MS = 2000;
/** the KERNAL loads the file with the screen off, in ms (the tape's: about 9 s) */
TapeLoadingModel.LOAD_MS = 2000;
/** ? READY. and RUN stay on the screen before the tape's loader turns it off, in ms (a few frames) */
TapeLoadingModel.RUN_MS = 100;
/** the silence before the pilot of the long block, in ms (the tape's: 4.1 s) */
TapeLoadingModel.GAP_MS = 1000;
/** the data of the long block, in ms (the tape's 41 260 bytes: 3 min 32 s) */
TapeLoadingModel.PROGRAM_MS = 8000;
