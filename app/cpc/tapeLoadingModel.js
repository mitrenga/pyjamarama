const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { CPCVideoRAMEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcVideoRAMEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
const { TurboLoader } = await import('./turboLoader.js?ver='+window.srcVersion);
const { FirmwareScreens } = await import('./firmwareScreens.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
// begin code

/**
 * Loading from tape, the way the Amstrad CPC 464 original does it: `RUN"`
 * typed at the BASIC, the short program the firmware loads and runs, and
 * then the tape's own loader — twice, for the code of the loading screen
 * and for the program.
 *
 * ★ The tape (sources/docs/cpc/tape_layout.md): the BASIC program `PYJ`
 * and 256 bytes of machine code for the firmware, then two blocks that
 * code reads itself (turboLoader.js). What the firmware and the BASIC put
 * on the screen is firmwareScreens.js; the first block is code that draws
 * `MIKRO-GEN PRESENTS` and the drawn `Pyjamarama!` (ScreenComposer.loading)
 * and reads the second block with the same loader; the second block is the
 * program, which starts with its title (ScreenComposer.title).
 *
 * ★ **The load is silent and still**: the CPC does not play the tape
 * through its speaker and the original's loader draws nothing into the
 * border. While a block loads the picture stands — `Loading` in the middle
 * of a black screen for the first, the loading screen for the second.
 *
 * Not a byte of the program is in the remake's data. The loader here is
 * the original's, microsecond by microsecond (tools/cpc/matchtape.mjs),
 * over a tape made here: the pilot and the two short pulses as on the
 * tape (data/cpc/tape.json `tape`), then bytes drawn by a seeded generator
 * with the tape's share of ones and their sum at the end, so that the
 * loader's check passes as it does on the tape.
 *
 * ? The remake shortens the waits (as its siblings do): the firmware's
 * search for the file to FOUND_MS, the two files it loads to BASIC_MS and
 * CODE_MS, the silence before each pilot to GAP_US and the two blocks to
 * SCREEN_BYTES and PROGRAM_BYTES bytes; data/cpc/tape.json keeps the tape's
 * own numbers (`us`: 3 min 48 s from the switch to the title). The pilots
 * and the loader's second of settling are whole.
 *
 * The program then starts: its title with its tune is the application's
 * `TapeTitleModel` (mainModel.js), which goes back to the remake's menu.
 */
export class TapeLoadingModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'TapeLoadingModel';

    this.screenEntity = null;
    this.screens = null;
    this.tape = null;
    this.composer = null;
    this.steps = [];
    this.stepIndex = 0;
    this.startTime = false;
    // the tape's loader while it runs, its clock (the timestamp of its
    // microsecond 0) and what to do when it gets to `$2000`
    this.loader = null;
    this.loaderStart = false;
    this.loaderDone = null;
    // the state of the generator of the tape's bytes, 32 bits, never nought
    this.noise = 0x9E3779B1;
  } // constructor

  init() {
    super.init();

    this.screenEntity = new CPCVideoRAMEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight);
    this.desktopEntity.addEntity(this.screenEntity);
    this.showColors();

    // the tape and the screens: at once from localStorage, or from the
    // server when they are missing there (R-062)
    this.loadDataFiles(['cpc/tape', 'cpc/screen'], (files) => this.initData(files));
  } // init

  /**
   * The part of init() that needs the data files.
   * @param {Object|null} files - tape and screen, or null.
   */
  initData(files) {
    if (this.app.model !== this) {
      return;
    }
    files = files || {};
    this.tape = files['cpc/tape'];
    var video = this.screenEntity.videoRAM;
    if (!this.tape || !this.tape.loader) {
      video.setTextPens(1, 0).clear(0).print('\nTape data missing (tools/cpc/mktape.py)\n', this.app.fonts.cpcFonts8x8);
      this.sendEvent(3000, {id: 'setMenuModel'});
      return;
    }
    if (files['cpc/screen']) {
      this.composer = new ScreenComposer(files['cpc/screen']);
    }
    this.screens = new FirmwareScreens(video, this.app.fonts.cpcFonts8x8, this.tape);
    this.buildSteps();
  } // initData

  newBorderEntity() {
    // no X in the border, like the other screens: a click or a touch
    // anywhere, or a key, goes back to the menu
    return new BorderEntity(false, false);
  } // newBorderEntity

  /**
   * The border and the paper around the picture take the colour of the
   * screen's border.
   */
  showColors() {
    var color = CPCColor.color(this.screenEntity.videoRAM.border);
    this.borderEntity.bkColor = color;
    this.desktopEntity.bkColor = color;
  } // showColors

  /**
   * The load as a script: what comes on the screen and when, in
   * milliseconds from the start. The script stops at each of the tape's
   * two blocks and goes on when the loader is through.
   */
  buildSteps() {
    var screens = this.screens;
    var basic = this.tape.basic;
    var steps = [];
    var now = 0;
    var add = (delay, run) => {
      now += delay;
      steps.push({at: now, run: run});
    };

    add(0, () => {
      screens.boot();
      this.showColors();
    });
    add(TapeLoadingModel.PROMPT_MS, () => {});
    var command = this.tape.firmware.command;
    for (var c = 0; c < command.length; c++) {
      let ch = command.charAt(c);
      add(TapeLoadingModel.KEY_TYPE_MS, () => screens.type(ch));
    }
    // ★ the firmware: Press PLAY then any key, the motor, the header
    add(TapeLoadingModel.KEY_TYPE_MS, () => screens.enter());
    add(TapeLoadingModel.PLAY_MS, () => screens.key());
    add(TapeLoadingModel.FOUND_MS, () => screens.found());
    // ★ the BASIC program runs: up to its LOAD, the file, and the rest
    var load = basic.findIndex((statement) => statement[0] == 'LOAD');
    add(TapeLoadingModel.BASIC_MS, () => {
      basic.slice(0, load).forEach((statement) => screens.statement(statement));
      this.showColors();
    });
    add(TapeLoadingModel.CODE_MS, () => {
      basic.slice(load).forEach((statement) => screens.statement(statement));
      this.showColors();
      // ★ `CALL &2000` → `$100E`: the first block, the code of the loading screen
      this.startLoader('loader', 'screen', TapeLoadingModel.SCREEN_BYTES, () => {
        this.show(this.composer ? this.composer.loading() : null);
        // ★ `$2862`: the same loader with new numbers, for the program
        this.startLoader('program', 'program', TapeLoadingModel.PROGRAM_BYTES, () => {
          // ★ the program starts: its title with its tune (mainModel.js)
          this.steps.push({at: this.elapsed, run: () => this.app.setModel('TapeTitleModel')});
        });
      });
    });

    this.steps = steps;
    this.stepIndex = 0;
  } // buildSteps

  /**
   * A screen of the original on the screen.
   * @param {Object|null} screen - `{video, mode, inks, border}` (ScreenComposer), or null.
   */
  show(screen) {
    if (!screen) {
      return;
    }
    var video = this.screenEntity.videoRAM;
    video.setMemory(screen.video);
    video.setMode(screen.mode).setPens(screen.inks).setBorder(screen.border);
    this.showColors();
  } // show

  /**
   * ★ `$100E`: the tape's loader starts over a tape made for it.
   * @param {string} params - The loader's numbers in the data: `loader` or `program`.
   * @param {string} block - The block's shape in the data: `screen` or `program`.
   * @param {number} bytes - How many bytes the remake's block has.
   * @param {Function} done - Called when the loader gets to `$2000`.
   */
  startLoader(params, block, bytes, done) {
    var numbers = Object.assign({}, this.tape[params], {count: bytes, sumCount: bytes-1});
    this.loader = new TurboLoader(numbers, TapeLoadingModel.pulses(this.tape.tape[block], bytes, this));
    this.loader.reset(numbers.level);
    this.loaderStart = this.app.now;
    this.loaderDone = done;
  } // startLoader

  /**
   * A block of the tape as the loader takes it: the silence, the pilot, the
   * two short pulses, then the flag, the bytes, their sum and one byte more
   * — two pulses a bit, the high bit first — and silence.
   * @param {Object} shape - data/cpc/tape.json `tape.screen` or `tape.program`.
   * @param {number} bytes - How many bytes the loader stores.
   * @param {Object} generator - Holds `noise`, the state of the generator of the bytes.
   * @returns {Function} Gives the width of the next pulse in 1/7 µs.
   */
  static pulses(shape, bytes, generator) {
    var pilot = shape.pilotPulses, sync = 0, gap = true;
    // the flag, bytes−1 bytes, their sum, the byte that is not stored
    var left = bytes+2, sum = 0, byte = 0, pulse = 16;
    return () => {
      if (gap) {
        gap = false;
        return TapeLoadingModel.GAP_US*7;
      }
      if (pilot > 0) {
        pilot--;
        return shape.pilotWidth;
      }
      if (sync < 2) {
        return sync++ == 0 ? shape.sync1 : shape.sync2;
      }
      if (pulse == 16) {
        if (left == 0) {
          return Infinity;
        }
        if (left == 2) {
          byte = sum;
        } else {
          // the bits are ones as often as on the tape
          byte = 0;
          for (var bit = 0; bit < 8; bit++) {
            var x = generator.noise;
            x ^= x << 13;
            x >>>= 0;
            x ^= x >>> 17;
            x ^= x << 5;
            x >>>= 0;
            generator.noise = x;
            byte = (byte << 1) | ((x % shape.dataPulses) < shape.onePulses ? 1 : 0);
          }
          // ★ the flag is not in the sum, and the last byte is not either
          if (left <= bytes+1) {
            sum = (sum+byte) & 0xFF;
          }
        }
        left--;
        pulse = 0;
      }
      var one = byte & (0x80 >> (pulse >> 1));
      pulse++;
      return one ? shape.oneWidth : shape.zeroWidth;
    };
  } // pulses

  /**
   * Runs the tape's loader up to a time; when it is through, the script
   * goes on.
   * @param {number} us - The loader's microsecond now.
   */
  runLoader(us) {
    this.loader.run(us);
    if (this.loader.endUs !== false) {
      var done = this.loaderDone;
      this.loader = null;
      this.loaderStart = false;
      this.loaderDone = null;
      done();
    }
  } // runLoader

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
      var elapsed = this.elapsed = timestamp-this.startTime;
      while (this.app.model === this && this.stepIndex < this.steps.length && elapsed >= this.steps[this.stepIndex].at) {
        this.steps[this.stepIndex].run();
        this.stepIndex++;
      }
      if (this.app.model !== this) {
        return;
      }
      if (this.loader !== null && this.loaderStart !== false) {
        this.runLoader((timestamp-this.loaderStart)*1000);
      }
    }
    this.drawModel();
  } // loopModel

} // TapeLoadingModel

/** before the command is typed, in ms */
TapeLoadingModel.PROMPT_MS = 1000;
/** between the keys of the command typed, in ms */
TapeLoadingModel.KEY_TYPE_MS = 200;
/** Press PLAY then any key until the key, in ms */
TapeLoadingModel.PLAY_MS = 1500;
/** the firmware searches for the file, in ms (the tape's: 29 s) */
TapeLoadingModel.FOUND_MS = 3000;
/** the firmware loads the BASIC program, in ms (the tape's: 4.4 s) */
TapeLoadingModel.BASIC_MS = 2000;
/** the BASIC loads the machine code, in ms (the tape's: 19.6 s) */
TapeLoadingModel.CODE_MS = 3000;
/** the silence before a pilot, in µs (the tape's: 9.2 s and 7.2 s) */
TapeLoadingModel.GAP_US = 500000;
/** the bytes of the first block (the tape's: 2 162, 9.1 s) */
TapeLoadingModel.SCREEN_BYTES = 700;
/** the bytes of the second block (the tape's: 34 976, 2 min 23 s) */
TapeLoadingModel.PROGRAM_BYTES = 1800;
