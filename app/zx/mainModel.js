const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { PauseGameEntity } = await import('./pauseGameEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { ZXVideoRAMEntity } = await import('../svision/js/platform/canvas2D/zx/zxVideoRAMEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
// begin code

/**
 * The original's title screen, between the remake's menu and the game (the
 * operator, 2026-12-14; as manicminer's MainModel): START GAME of the menu
 * comes here.
 *
 * ★ The original's title (`$B2C5`) is the loading picture back on the
 * screen with `PRESS A  KEY TO CONTINUE` printed over its bottom row, the
 * border white (ScreenComposer.title; tools/matchscreen.mjs holds it
 * against the original's video memory). It plays its tune (`$F678`,
 * 17.3 s) and looks at the keyboard meanwhile: a key goes on to the game
 * — in the original through its menu of the controls, which the remake
 * does not have — and **when the tune has played out with no key, the
 * original's demo starts** (`$F80E`; here the game's model in its demo
 * mode, gameModel.js). The demo comes back here when its script ends.
 *
 * ? Any key, click, touch or gamepad button starts the game; Escape and
 * GamepadExit (and the X in the border's corner) open the remake's panel
 * OPTIONS — RESUME, the sound, EXIT to the remake's menu — as manicminer's
 * MainModel; the title goes on under it.
 *
 * **The end of LOAD TAPE** (`new MainModel(app, true)`, the application's
 * `TapeTitleModel`; the operator, 2026-12-14) is the same screen with the
 * same tune, but a key and the end of the tune both go back to the menu —
 * no game and no demo from there.
 *
 * The tune is the whole of the original's as one list of pulses on the bus
 * `sounds` (audioManager.js `titleTune`, titleTune.js). The menu has
 * already had the gesture the browser wants for audio.
 */
export class MainModel extends AbstractModel {

  /**
   * @param {Object} app
   * @param {boolean} [tape] - The end of LOAD TAPE: a key and the end of
   *        the tune both go back to the menu.
   */
  constructor(app, tape) {
    super(app);
    this.id = 'MainModel';
    // ? a key held since before the title came — Enter kept down through
    // the screen of the end — is not a new press: the title stays until a
    // key is pressed anew (the operator, 2027-01-01)
    this.autorepeatKeys = false;

    this.tape = !!tape;

    this.screenEntity = null;
    // the tune is over and the demo is on its way
    this.tuneEnded = false;
  } // constructor

  newBorderEntity() {
    // the X in the corner sends keyPress Escape → the OPTIONS panel, for the
    // mouse and the touchscreen, which have no Escape; a click or a touch
    // anywhere else starts the game
    return new BorderEntity(true, false);
  } // newBorderEntity

  init() {
    super.init();

    // ★ the border of the original's title (`$B2D3`): white, as the paper
    // of the picture
    this.borderEntity.bkColor = ZXColor.white;
    this.desktopEntity.bkColor = ZXColor.white;

    this.screenEntity = new ZXVideoRAMEntity(this.desktopEntity, 0, 0);
    this.desktopEntity.addEntity(this.screenEntity);

    // the picture, the title's text and the tune: at once from
    // localStorage, or from the server when they are missing there (R-062)
    this.loadDataFiles(['zx/loading', 'zx/screen', 'zx/sound'], (files, error) => this.initData(files, error));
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
    if (!files || !files['zx/loading'] || !files['zx/screen']) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
      return;
    }
    // ★ `$B2C5`: the picture and the text over its bottom row
    var composer = new ScreenComposer(files['zx/screen']);
    var picture = ScreenComposer.base64(files['zx/loading'].screen).slice(1, 1+6912);
    var screen = ScreenComposer.newScreen();
    composer.title(screen, picture);
    this.screenEntity.restore(screen);
    this.borderEntity.bkColor = ZXColor.color(composer.data.title.border);
    this.desktopEntity.bkColor = this.borderEntity.bkColor;

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});

    // ★ `$F678`: the tune; when it has played out the demo starts. The
    // sound says so itself (`titleTuneEnd`); the timer is for a bus that
    // plays nothing (the volume at nought, no audio)
    this.sendEvent(0, {id: 'openAudioBus', bus: 'sounds', options: {muted: this.app.muted.sounds}});
    this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'titleTune', options: false});
    var length = this.app.audioManager.titleTuneMs() || MainModel.TUNE_MS;
    this.sendEvent(length+MainModel.TUNE_MARGIN_MS, {id: 'titleTuneEnd'});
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
    if (this.desktopEntity.modalEntity) {
      switch (event.id) {
        // the OPTIONS panel is open: the keys are the panel's, and the
        // title's end waits until the panel has gone
        case 'keyPress':
        case 'keyRelease':
          return false;
        case 'titleTuneEnd':
        case 'titleWaitEnd':
          this.sendEvent(MainModel.OPTIONS_WAIT_MS, {id: event.id});
          return true;
      }
    }
    switch (event.id) {

      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;

      case 'titleTuneEnd':
        // ★ `$B2F8`: no key came while the tune played — the demo
        if (!this.tuneEnded) {
          this.tuneEnded = true;
          this.app.setModel(this.tape ? 'MenuModel' : 'DemoModel');
        }
        return true;

      case 'keyPress':
        switch (event.key) {
          case 'Escape':
          case 'GamepadExit':
            // the remake's panel, as manicminer's MainModel: RESUME, the
            // sound and EXIT to the menu. At the end of LOAD TAPE every key
            // is the menu
            if (this.tape) {
              this.app.setModel('MenuModel');
            } else {
              this.desktopEntity.addModalEntity(new PauseGameEntity(this.desktopEntity, 48, 64, 160, 72, 'OPTIONS', 'MenuModel'));
            }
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
        // ★ `$B2FB`: any key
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
    this.drawModel();
  } // loopModel

} // MainModel

/** ★ the length of the tune `$F678`, when the data are not there to count it from */
MainModel.TUNE_MS = 17290;
/** how long after the tune's length the timer starts the demo when the sound itself did not */
MainModel.TUNE_MARGIN_MS = 500;

/** how long the end of the title waits before it looks again whether the OPTIONS panel has gone, in ms */
MainModel.OPTIONS_WAIT_MS = 250;

export default MainModel;
