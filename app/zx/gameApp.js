const { Version } = await import('../version.js?ver='+window.srcVersion);
const { AbstractApp } = await import('../svision/js/abstractApp.js?ver='+window.srcVersion);
const { AudioManager } = await import('./audioManager.js?ver='+window.srcVersion);
const { ZXFonts8x8 } = await import('../svision/js/platform/canvas2D/zx/zxFonts8x8.js?ver='+window.srcVersion);
const { Fonts5x5 } = await import('../svision/js/platform/canvas2D/fonts5x5.js?ver='+window.srcVersion);
const { Fonts3x3 } = await import('../svision/js/platform/canvas2D/fonts3x3.js?ver='+window.srcVersion);
const { ZXResetModel } = await import('../svision/js/platform/canvas2D/zx/zxResetModel.js?ver='+window.srcVersion);
const { MenuModel } = await import('./menuModel.js?ver='+window.srcVersion);
const { MainModel } = await import('./mainModel.js?ver='+window.srcVersion);
const { AboutModel } = await import('./aboutModel.js?ver='+window.srcVersion);
const { HallOfFameModel } = await import('./hallOfFameModel.js?ver='+window.srcVersion);
const { SettingsModel } = await import('./settingsModel.js?ver='+window.srcVersion);
const { SwitchModel } = await import('./switchModel.js?ver='+window.srcVersion);
const { VolumeModel } = await import('./volumeModel.js?ver='+window.srcVersion);
const { PlayerNameModel } = await import('./playerNameModel.js?ver='+window.srcVersion);
const { GameModel } = await import('./gameModel.js?ver='+window.srcVersion);
const { TapeLoadingModel } = await import('./tapeLoadingModel.js?ver='+window.srcVersion);
const { ZXErrorEntity } = await import('../svision/js/platform/canvas2D/zx/zxErrorEntity.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
// begin code

/**
 * Pyjamarama application shell of the ZX version, a ZX game on ZXPlatform.
 * LoadingModel -> MenuModel -> GameModel (the game) -> MainModel (the title), plus
 * TapeLoadingModel, and the screens on SceneryModel off the menu:
 * PlayerNameModel, HallOfFameModel, VolumeModel (SOUNDS), SettingsModel and
 * AboutModel.
 *
 * **One game, three versions** (R-065): the server picks the platform from
 * the player's cookie and loads the entry point of its directory
 * (app/zx/main.js, later app/c64/ and app/cpc/). The versions share nothing
 * but version.js and svision; the menu offers the switch only when the
 * server says there is more than one (`window.appPlatforms`), and the
 * switch is a restart of the page (AbstractApp.switchPlatform).
 *
 * ★ **LOAD TAPE is one of the ways to see the game start**, not a
 * decoration: the tape's blocks sound in their own timing and the loading
 * picture comes into the video memory byte by byte out of the bytes that
 * are heard (tapeLoadingModel.js, romLoader.js, ZADANI chap. 1).
 *
 * ★ The original has **three controls** (`$AE25`): left, right and jump —
 * the keys O, P and M, a Sinclair or a Kempston joystick, or keys of the
 * player's choice. The remake has the same three.
 */
export class GameApp extends AbstractApp {

  constructor(platform, importPath, wsURL, devModeName, appIconSprite) {
    super(platform, 'bodyApp', importPath, wsURL);

    // the worker of this version lies in the version's directory
    this.worker = new Worker(this.importPath+'/zx/gameWorker.js?ver='+window.srcVersion);
    // the number of the worker's session: the worker returns it in every
    // message and only the messages of the last one reach the model, so a
    // frame of the game before cannot arrive in a new GameModel
    this.workerSession = 0;
    this.worker.onmessage = (event) => {
      if (this.model && event.data.session === this.workerSession) {
        this.model.handleWorkerMessage(event);
      }
    };
    // A worker that dies (a syntax error on an old engine) is otherwise
    // silent: the game just never ticks.
    this.worker.onerror = (event) => {
      console.error('gameWorker: '+event.message+' ('+event.filename+':'+event.lineno+')');
    };

    this.version = Version;
    this.copyright = 'Remake by L. Mitrenga';
    this.devModeName = devModeName;
    this.appIconSprite = appIconSprite;

    this.audioManager = new AudioManager(this);
    // one switch, SOUNDS in the pause menu (pauseGameEntity.js) and in the
    // main menu; there is no key for it
    this.muted = {sounds: false};

    // ★ The game prints with character sets of its own (`$C18B` the text,
    // `$D2E3` the rooms; screenComposer.js draws with them out of
    // data/zx/screen.json). These are the fonts of the remake's own
    // screens: the ZX Spectrum ROM font of svision.
    this.fonts = {
      zxFonts8x8Mono: new ZXFonts8x8(this, false),
      zxFonts8x8: new ZXFonts8x8(this, true),
      fonts5x5: new Fonts5x5(this),
      fonts3x3: new Fonts3x3(this)
    };
    // Hard/short spaces live in the game (svision core fonts have the normal space only).
    this.fonts.fonts5x5.addSpace('␣', {width: 2, breaking: false, stretch: true});

    this.fonts.zxFonts8x8.addSpace('␣', {width: 3, breaking: false, stretch: false});
    this.fonts.zxFonts8x8.addSpace('▭', {width: 4, breaking: false, stretch: false});

    // The remake's defaults are the arrow keys and SPACE to jump
    // (getControls()), and **every key comes from SETTINGS** — nothing is
    // accepted beside the configured keys, so the remap dialog always tells
    // the truth. The mouse buttons are a game control too, when the
    // player enables them in SETTINGS (as manicminer, jetsetwilly): a click
    // that no button of the screen has taken is left, right or jump.
    this.controlsOptions = {
      keyboard: {
        device: 'keyboard',
        keys: [
          {action: 'left', label: 'LEFT'},
          {action: 'right', label: 'RIGHT'},
          {action: 'jump', label: 'JUMP'}
        ]
      },
      mouse: {
        device: 'mouse',
        keys: [
          {action: 'left', label: 'LEFT'},
          {action: 'right', label: 'RIGHT'},
          {action: 'jump', label: 'JUMP'}
        ]
      },
      gamepads: {
        device: 'gamepads',
        keys: [
          {action: 'left', label: 'LEFT', eventKey: 'GamepadLeft'},
          {action: 'right', label: 'RIGHT', eventKey: 'GamepadRight'},
          {action: 'jump', label: 'JUMP', eventKey: 'GamepadJump'},
          // the buttons of the menu, the dialogs and the tape loading listen
          // to GamepadOK (like manicminer, jetsetwilly)
          {action: 'ok', label: 'OK', eventKey: 'GamepadOK'},
          {action: 'exit', label: 'EXIT', eventKey: 'GamepadExit'}
        ]
      },
      // Touch controls are part of M1 (MILNIKY.md): one half of the screen
      // is a **stick**, left and right, the other the JUMP button. Which
      // half is which is the left-handed / right-handed choice in SETTINGS.
      touchscreen: {
        device: 'touchscreen',
        types: {
          // the default is the button on the left and the stick on the
          // right, as the sibling remakes have it; the first key is also the
          // fallback for a broken cookie
          keys: [
            'leftJump',
            'rightJump'
          ],
          leftJump: {
            left: {half: 'buttons', sprite: 'buttons'},
            right: {half: 'stick', sprite: 'stick'}
          },
          rightJump: {
            left: {half: 'stick', sprite: 'stick'},
            right: {half: 'buttons', sprite: 'buttons'}
          }
        },
        // What each half does. `rect` is a fraction of that half
        // ([x, y, width, height]), so the layout does not depend on how big
        // the half happens to be.
        halves: {
          stick: {
            icon: 'stick',
            zones: [
              {rect: [0, 0, 1, 1], type: 'joystick', control: 'horizontal',
               actions: {left: 'left', right: 'right'}}
            ]
          },
          buttons: {
            icon: 'buttons',
            zones: [
              // held for as long as the finger is down; a short tap is held
              // long enough for the worker to see it
              {rect: [0, 0, 1, 1], type: 'button', action: 'jump', tap: true}
            ]
          }
        },
        // A short tap has to be seen by the game, which reads its controls
        // once per pass of its main loop (30 ms).
        tapHoldTime: 80,
        // how far the finger has to move before the stick changes direction
        joystickStep: 10,
        icons: {
          // the four arrows for the stick are a control glyph of the svision
          // family (the same one the sibling remakes use)
          stick: {
            compressedSpriteData: 'lP101300N0E2P0111030Z051012320B0P020N0601234561718191AB9BCDB1BDCB9BA19181716543210'
          },
          // the fire button of the sibling remakes: a ring with a ring
          // inside, 39x23
          buttons: {
            compressedSpriteData: 'lP101300N0G2M070U0B0R04050P03090N0M020L0K01012345657898A838BC686CD88188EC5F6F5CEC8C6C8CEC8C6C8CEC8C6C8CEC5F6F5CE88188DC686CB838A898756543210'
          }
        }
      },
      // SETTINGS > DISPLAY, COLOURS: NO CLASH shows Wally as a layer of his own
      // over the scenery — the default; ORIGINAL shows the video memory as
      // the original has it, the cells under Wally yellow (the operator,
      // 2026-12-13; ZADANI chap. 10/3, gameAreaEntity.js)
      display: {
        rows: [
          {id: 'colours', label: 'COLOURS', values: ['no clash', 'original']}
        ]
      }
    };

    // the player's display options: kept in cookies (R-062), changed in SETTINGS > DISPLAY
    this.displayOptions = {
      colours: Tool.readCookie('colours', 'no clash') == 'original' ? 'original' : 'no clash'
    };

    this.controls = {
      keyboard: this.getControls('keyboard'),
      mouse: this.getControls('mouse'),
      touchscreen: this.getControls('touchscreen'),
      gamepads: this.getControls('gamepads')
    };

    // ★ the original shows the steps and a percentage at its end; ? the
    // percentage is the score the hall of fame keeps (ZADANI chap. 10).
    // `gameResult` is {won, percent, steps} of the last game, or null when
    // it was left through EXIT GAME
    this.score = 0;
    this.gameResult = null;
    this.hiScore = 0;
    this.playerName = Tool.readCookie('playerName', '');
    this.globalData = false;
    this.id = 'GameApp';
    this.fetchDataId = '';
    this.setModel('LoadingModel');
    this.loadAppData();
  } // constructor

  getControls(device) {
    var result = {};

    switch (device) {
      case 'keyboard':
        // The defaults of the remake: the arrows and SPACE to jump. ★ The
        // original's own are O, P and M (`$AE25`).
        result = {left: 'ArrowLeft', right: 'ArrowRight', jump: ' '};
        break;
      case 'mouse':
        // off until the player enables it in SETTINGS; the left button
        // walks left, the right one right and the middle one jumps
        result = {enable: false, left: 'Mouse1', right: 'Mouse2', jump: 'Mouse4'};
        break;
      case 'touchscreen':
        result = {supported: false, type: 'leftJump'};
        break;
      case 'gamepads':
        result = {supported: false, devices: {}};
        break;
    }

    switch (device) {
      case 'keyboard':
      case 'mouse':
      case 'touchscreen':
        var cfgString = Tool.readCookie(device, false);
        if (cfgString !== false) {
          try {
            var cfg = JSON.parse(cfgString);
            Object.keys(cfg).forEach((item) => {
              result[item] = cfg[item];
              if (device == 'touchscreen' && !(result[item] in this.controlsOptions.touchscreen.types)) {
                result[item] = this.controlsOptions.touchscreen.types.keys[0];
              }
            });
          } catch (error) {
            console.error(error.message);
          }
        }
        break;
      case 'gamepads':
        var devicesString = Tool.readCookie('gamepads', false);
        if (devicesString !== false) {
          try {
            var devices = JSON.parse(devicesString);
          } catch (error) {
            console.error(error.message);
          } finally {
            if (Array.isArray(devices)) {
              devices.forEach((id) => {
                var deviceString = Tool.readCookie(id, false);
                if (deviceString !== false) {
                  try {
                    var device = JSON.parse(deviceString);
                  } catch (error) {
                    console.error(error.message);
                  } finally {
                    result.devices[id] = device;
                  }
                }
              });
            }
          }
        }
        break;
    }
    return result;
  } // getControls

  setModel(model) {
    if (model == 'MenuModel' && this.globalData === false) {
      // the fetch may still be pending or has failed: as a last resort try the
      // data cached in localStorage before bothering the user
      if (!this.loadGlobalDataFromStorage()) {
        this.showErrorMessage('Game data could not be loaded.', 'retry');
        return;
      }
    }
    var needResizeApp = false;
    var selectionItem = 0;
    if (this.model) {
      // where to put the menu cursor on the way back: the event of the menu's
      // item (menuModel.menuItems; the item's index depends on PLATFORM)
      if (this.model.id == 'TapeLoadingModel' || (this.model.id == 'MainModel' && this.model.tape)) {
        selectionItem = 'startTapeLoading';
      } else if (this.model.id == 'AboutModel') {
        selectionItem = 'showAbout';
      } else if (this.model.id == 'HallOfFameModel') {
        selectionItem = 'showHallOfFame';
      } else if (this.model.id == 'SettingsModel') {
        selectionItem = 'setSettings';
      } else if (this.model.id == 'SwitchModel') {
        selectionItem = 'switchPlatform';
      } else if (this.model.id in VolumeModel.KINDS) {
        selectionItem = VolumeModel.KINDS[this.model.id].menuEvent;
      } else if (this.model.id in PlayerNameModel.KINDS) {
        selectionItem = PlayerNameModel.KINDS[this.model.id].menuEvent;
      }
      this.model.shutdown();
      needResizeApp = true;
    }
    // whatever the worker still has on the way belongs to the model that is
    // leaving
    this.workerSession++;
    switch (model) {
      case 'LoadingModel':
        this.model = new ZXResetModel(this);
        break;
      case 'MenuModel':
        this.model = new MenuModel(this, selectionItem);
        break;
      case 'AboutModel':
        this.model = new AboutModel(this);
        break;
      case 'HallOfFameModel':
        this.model = new HallOfFameModel(this);
        break;
      case 'SettingsModel':
        this.model = new SettingsModel(this);
        break;
      case 'SwitchModel':
        this.model = new SwitchModel(this);
        break;
      case 'SoundsModel':
        // the volume's screen (volumeModel.js)
        this.model = new VolumeModel(this, model);
        break;
      case 'PlayerNameModel':
      case 'NewPlayerModel':
        // one screen for both ways in (playerNameModel.js)
        this.model = new PlayerNameModel(this, model);
        break;
      case 'MainModel':
        this.model = new MainModel(this);
        break;
      case 'TapeTitleModel':
        // the end of LOAD TAPE: the title with its tune, then the menu
        this.model = new MainModel(this, true);
        break;
      case 'GameModel':
        this.model = new GameModel(this);
        break;
      case 'DemoModel':
        // ★ the original's demo: the game's screen, the worker walks Wally
        this.model = new GameModel(this, true);
        break;
      case 'TapeLoadingModel':
        this.model = new TapeLoadingModel(this);
        break;
    } // switch
    this.model.init();
    if (needResizeApp) {
      this.resizeApp();
    }
  } // setModel

  /**
   * Starts the worker on a new game. The session number goes with `init` and
   * comes back in every message; the application hands the model only the
   * messages of this session.
   * @param {Object} initData - What the worker's `init` takes (WORKER-PROTOCOL.md).
   */
  startWorkerSession(initData) {
    this.workerSession++;
    this.worker.postMessage({id: 'init', session: this.workerSession, initData: initData});
  } // startWorkerSession

  /**
   * Starts a new game.
   */
  startGame() {
    this.score = 0;
    this.gameResult = null;
    this.setModel('GameModel');
  } // startGame

  applyGlobalData(global) {
    this.globalData = global;
  } // applyGlobalData

  setGlobalData(data) {
    this.applyGlobalData(data.data.global);

    var files = {};
    Object.keys(data.data).forEach((key) => {
      if (key == 'hiScore') {
        this.hiScore = Math.max(this.hiScore || 0, data.data[key] || 0);
      } else if (key != 'global') {
        files[key] = data.data[key];
      }
    });
    // global goes last; a full localStorage is cleared and tried once more
    // (R-062)
    this.saveAppDataToStorage(files, data.data.global);
  } // setGlobalData

  // Load the application data: from the server when online (which also refreshes
  // localStorage), or rehydrate the global data from localStorage when offline.
  loadAppData() {
    if (navigator.onLine) {
      // the data files of this version only (db/appData.php, R-065)
      this.fetchDataId = this.fetchData('appData.db', false, {platform: window.appPlatformName}, this, 2000);
    } else {
      this.loadGlobalDataFromStorage();
    }
  } // loadAppData

  loadGlobalDataFromStorage() {
    var stored = localStorage.getItem(window.appPrefix+'.global');
    if (stored !== null) {
      try {
        this.applyGlobalData(JSON.parse(stored));
        return true;
      } catch (error) {
        console.error(error.message);
      }
    }
    return false;
  } // loadGlobalDataFromStorage

  setData(data) {
    this.setGlobalData(data);
  } // setData

  errorData(error) {
    // The network request failed (offline, unreachable server, or the fetch
    // timeout). Fall back to the data cached in localStorage; if none exists,
    // log it and let the MenuModel guard surface the error to the user.
    if (!this.loadGlobalDataFromStorage()) {
      console.error(error.message ? error.message : error);
      return;
    }
    if (this.model && this.model.id == 'ZXResetModel'
        && !this.model.events.some((queued) => queued.id == 'setMenuModel')
        && !this.model.desktopEntity.modalEntity) {
      this.setModel('MenuModel');
    }
  } // errorData

  showErrorMessage(message, action) {
    var topModalEntity = this.model.desktopEntity.topModalEntity();
    topModalEntity.addModalEntity(
      new ZXErrorEntity(
        topModalEntity,
        -topModalEntity.absoluteX(),
        -topModalEntity.absoluteY(),
        this.fonts.zxFonts8x8,
        message,
        action,
        ZXColor.white,
        ZXColor.red
      )
    );
  } // showErrorMessage

} // GameApp
