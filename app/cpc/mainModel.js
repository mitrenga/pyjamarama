const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { PauseGameEntity } = await import('./pauseGameEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
const { CPCVideoRAMEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcVideoRAMEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * The original's title screen, between the remake's menu and the game (the
 * operator, 2026-12-14; as the MainModel of the ZX and C64 versions):
 * START GAME of the menu comes here.
 *
 * ★ The original's title (`$34E2`) is the drawn `Pyjamarama!` with
 * `STARRING WALLY WEEK BY MIKRO-GEN` (ScreenComposer.title;
 * tools/cpc/matchscreen.mjs holds it against the original). Its tune plays
 * from the firmware's ticker (`$A49C`, titleTune.js; 35.1 s and round
 * again) and the title looks at the keyboard: a key goes on to the game,
 * and **after 32 000 looks with no key the original's demo starts**
 * (`$3509`; here the game's model in its demo mode, gameModel.js). ★ That
 * wait is 6.95 s ({@link ScreenLayout.TITLE_WAIT_MS}); it does not depend
 * on the tune, which plays on through the demo and through the title that
 * comes back after it (`new MainModel(app, false, true)`: the tune goes on
 * where the demo left it).
 *
 * ? Any key, click, touch or gamepad button starts the game; Escape and
 * GamepadExit (and the X in the border's corner) open the remake's panel
 * OPTIONS — RESUME, the sound, EXIT to the remake's menu — as manicminer's
 * MainModel; the title goes on under it.
 *
 * **The end of LOAD TAPE** (`new MainModel(app, true)`, the application's
 * `TapeTitleModel`) is the same screen with the same tune, but a key and
 * the end of the tune — once round, 35.1 s — both go back to the menu: no
 * game and no demo from there.
 *
 * The tune is a prepared script of svision's AY — a round of the
 * original's player under the model of the firmware's sound manager,
 * played over and over (audioManager.js `tuneScript`, the bus `sounds`;
 * once at the end of LOAD TAPE). The model that goes on to the demo leaves
 * the bus open and the tune plays on. The menu has already had the gesture
 * the browser wants for audio.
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
    // ? a key held since before the title came — Enter kept down through
    // the screen of the end — is not a new press: the title stays until a
    // key is pressed anew (the operator, 2027-01-01)
    this.autorepeatKeys = false;

    this.tape = !!tape;
    this.carried = !!carried;

    this.screenEntity = null;
    // the data are here and the tune plays
    this.carry = false;
    // the wait is over and the next model is on its way
    this.over = false;
  } // constructor

  newBorderEntity() {
    // the X in the corner sends keyPress Escape → the OPTIONS panel, for the
    // mouse and the touchscreen, which have no Escape; a click or a touch
    // anywhere else starts the game
    return new BorderEntity(true, false);
  } // newBorderEntity

  init() {
    super.init();

    this.screenEntity = new CPCVideoRAMEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight);
    this.screenEntity.hide = true;
    this.desktopEntity.addEntity(this.screenEntity);
    this.showColors();

    // the title after the demo: the tune the demo has left playing
    this.kept = this.carried && this.app.audioManager.takeTune();

    // the title and the tune: at once from localStorage, or from the
    // server when they are missing there (R-062)
    this.loadDataFiles(['cpc/screen', 'cpc/sound'], (files, error) => this.initData(files, error));
  } // init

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
   * The part of init() that needs the data files.
   * @param {Object|null} files - The data files, or null.
   * @param {Error} [error] - Why they are missing.
   */
  initData(files, error) {
    if (this.app.model !== this) {
      return;
    }
    if (!files || !files['cpc/screen']) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
      return;
    }
    // ★ `$34E5`: two pens, the screen cleared, the list `$3C5D`
    var screen = new ScreenComposer(files['cpc/screen']).title();
    var video = this.screenEntity.videoRAM;
    video.setMemory(screen.video);
    video.setMode(screen.mode).setPens(screen.inks).setBorder(screen.border);
    this.screenEntity.hide = false;
    this.showColors();

    // ★ `$A465`: the tune — a prepared script from its start, over and
    // over (once at the end of LOAD TAPE), or the one the demo has left
    // playing
    var audio = this.app.audioManager;
    this.sendEvent(0, {id: 'openAudioBus', bus: 'sounds', options: {muted: this.app.muted.sounds}});
    if (!this.kept) {
      this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'titleTune', options: {repeat: !this.tape}});
    }

    if (this.tape) {
      // the tune once round
      this.sendEvent((audio.tuneMs('titleTune') || MainModel.TUNE_MS)+MainModel.TUNE_MARGIN_MS, {id: 'titleTuneEnd'});
    } else {
      // ★ `$34FE`: 32 000 looks at the keyboard
      this.sendEvent(ScreenLayout.TITLE_WAIT_MS, {id: 'titleWaitEnd'});
    }
  } // initData

  shutdown() {
    super.shutdown();
    if (!this.carry) {
      this.sendEvent(0, {id: 'closeAllAudioBuses'});
    }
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

      case 'titleWaitEnd':
        // ★ `$3509`: no key came — the demo, and the tune plays on
        if (!this.over && !this.tape) {
          this.over = true;
          this.carry = true;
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
            // the remake's panel, as manicminer's MainModel: RESUME, the
            // sound and EXIT to the menu. At the end of LOAD TAPE every key
            // is the menu
            if (this.tape) {
              this.app.setModel('MenuModel');
            } else {
              this.desktopEntity.addModalEntity(new PauseGameEntity(this.desktopEntity, 80, 64, 160, 72, 'OPTIONS', 'MenuModel'));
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
        // ★ `$357E`: any key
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

/** how long after the tune's length the title of LOAD TAPE ends: the bus takes a while to start playing */
MainModel.TUNE_MARGIN_MS = 500;
/** the tune's round without its data, in ms */
MainModel.TUNE_MS = 35144;
/** how long the end of the title waits before it looks again whether the OPTIONS panel has gone, in ms */
MainModel.OPTIONS_WAIT_MS = 250;
