const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
const { C64BitmapEntity } = await import('../svision/js/platform/canvas2D/c64/c64BitmapEntity.js?ver='+window.srcVersion);
const { C64Color } = await import('../svision/js/platform/canvas2D/c64/c64Color.js?ver='+window.srcVersion);
// begin code

/**
 * The original's title screen, between the remake's menu and the game (the
 * operator, 2026-12-14; as the ZX version's MainModel): START GAME of the
 * menu comes here.
 *
 * ★ The original's title (`$5076`) is the Spectrum's picture in the middle
 * of the white screen with `PRESS A KEY FOR MENU` under it, the border
 * white (ScreenComposer.title; tools/c64/matchscreen.mjs holds it against
 * the original). Its tune plays from the interrupt (`$0AB4`, titleTune.js;
 * 29.3 s and round again) and the title looks at the keyboard: a key goes
 * on to the game — in the original through its menu of the controls, which
 * the remake does not have — and **after 200 times two delays `$4260` with
 * no key the original's demo starts** (`$50B3`; here the game's model in
 * its demo mode, gameModel.js). ★ That wait is 13.98 s in VICE
 * ({@link ScreenLayout.TITLE_WAIT_MS}); it does not depend on the tune,
 * which plays on through the demo and through the title that comes back
 * after it (`new MainModel(app, false, true)`: the tune goes on where the
 * demo left it).
 *
 * ? Any key, click, touch or gamepad button starts the game; Escape and
 * GamepadExit go back to the remake's menu.
 *
 * **The end of LOAD TAPE** (`new MainModel(app, true)`, the application's
 * `TapeTitleModel`; the operator, 2026-12-14) is the same screen with the
 * same tune, but a key and the end of the tune — once round, 29.3 s — both
 * go back to the menu: no game and no demo from there.
 *
 * The tune is the original's player fed to svision's SID an interrupt at a
 * time (audioManager.js `playTune`, the bus `sounds`). The menu has
 * already had the gesture the browser wants for audio.
 */
export class MainModel extends AbstractModel {

  /**
   * @param {Object} app
   * @param {boolean} [tape] - The end of LOAD TAPE: a key and the end of
   *        the tune both go back to the menu.
   * @param {boolean} [carried] - The tune goes on from where the model
   *        before left it (the title after the demo).
   */
  constructor(app, tape, carried) {
    super(app);
    this.id = 'MainModel';

    this.tape = !!tape;
    this.carried = !!carried;

    this.screenEntity = null;
    // the data are here and the tune plays
    this.playing = false;
    // the wait is over and the next model is on its way
    this.over = false;
  } // constructor

  newBorderEntity() {
    // no X in the border: a click or a touch anywhere starts the game
    return new BorderEntity(false, false);
  } // newBorderEntity

  init() {
    super.init();

    // ★ the border of the original's title (`$507D`): white
    this.borderEntity.bkColor = C64Color.white;
    this.desktopEntity.bkColor = C64Color.white;

    this.screenEntity = new C64BitmapEntity(this.desktopEntity, 0, 0, ScreenLayout.WIDTH, ScreenLayout.HEIGHT);
    this.screenEntity.hide = true;
    this.desktopEntity.addEntity(this.screenEntity);

    // the picture, the title's text and the tune: at once from
    // localStorage, or from the server when they are missing there (R-062)
    this.loadDataFiles(['c64/screen', 'c64/sound'], (files, error) => this.initData(files, error));
  } // init

  /**
   * The part of init() that needs the data files.
   * @param {Object|null} files - The data files, or null.
   * @param {Error} [error] - Why they are missing.
   */
  initData(files, error) {
    if (this.app.model !== this) {
      return;
    }
    if (!files || !files['c64/screen']) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
      return;
    }
    // ★ `$5076`: the picture and the text under it
    var screen = new ScreenComposer(files['c64/screen']).title();
    this.screenEntity.bitmapRAM.setMemory(screen.bitmap, screen.matrix);
    this.screenEntity.hide = false;
    this.borderEntity.bkColor = C64Color.color(screen.border);
    this.desktopEntity.bkColor = this.borderEntity.bkColor;

    // ★ `$506B`: the tune — from its start, or on from where the demo left
    // it; {@link MainModel#loopModel} feeds it an interrupt at a time
    var audio = this.app.audioManager;
    audio.openTune(this.carried);
    this.sendEvent(0, {id: 'openAudioBus', bus: 'sounds', options: {muted: this.app.muted.sounds}});
    this.playing = true;

    if (this.tape) {
      // the tune once round; the timer is for a tune that is not there to
      // be counted (no data)
      this.sendEvent(audio.tuneRoundMs()+MainModel.TUNE_MARGIN_MS, {id: 'titleTuneEnd'});
    } else {
      // ★ `$5099`: 200 times two delays and a look at the keyboard
      this.sendEvent(ScreenLayout.TITLE_WAIT_MS, {id: 'titleWaitEnd'});
    }
  } // initData

  shutdown() {
    super.shutdown();
    this.sendEvent(0, {id: 'closeAllAudioBuses'});
  } // shutdown

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    var input = this.app.inputEventsManager;
    switch (event.id) {

      case 'titleWaitEnd':
        // ★ `$50B3`: no key came — the demo, and the tune plays on
        if (!this.over && !this.tape) {
          this.over = true;
          this.app.audioManager.carryTune();
          this.app.setModel('DemoModel');
        }
        return true;

      case 'titleTuneEnd':
        // the end of LOAD TAPE: the tune has gone round
        if (!this.over && this.tape) {
          this.over = true;
          this.app.setModel('MenuModel');
        }
        return true;

      case 'keyPress':
        switch (event.key) {
          case 'Escape':
          case 'GamepadExit':
            this.app.setModel('MenuModel');
            return true;
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            input.keysMap[event.key] = this.borderEntity;
            return true;
          case 'Touch':
            input.touchesMap[event.identifier] = this.borderEntity;
            return true;
        }
        // ★ `$50A6`: any key
        this.go();
        return true;

      case 'keyRelease':
        switch (event.key) {
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            if (input.keysMap[event.key] === this.borderEntity) {
              this.go();
            }
            return true;
          case 'Touch':
            if (input.touchesMap[event.identifier] === this.borderEntity) {
              this.go();
            }
            return true;
        }
        break;

      case 'errorAudioBus':
        this.app.showErrorMessage(event.error, 'reopen');
        return true;
    }

    return false;
  } // handleEvent

  /** a key came: the game — or, at the end of LOAD TAPE, the menu */
  go() {
    if (this.tape) {
      this.app.setModel('MenuModel');
    } else {
      this.app.startGame();
    }
  } // go

  loopModel(timestamp) {
    super.loopModel(timestamp);
    if (this.playing && !this.over) {
      var audio = this.app.audioManager;
      audio.playTune(timestamp);
      if (this.tape && audio.tuneRounds() >= 1) {
        // the end of LOAD TAPE: the tune has gone round once
        this.over = true;
        this.app.setModel('MenuModel');
        return;
      }
    }
    this.drawModel();
  } // loopModel

} // MainModel

/** how long after the tune's length the timer ends the title of LOAD TAPE when the tune itself did not */
MainModel.TUNE_MARGIN_MS = 1000;
