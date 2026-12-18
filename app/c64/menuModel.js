const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { ScreenComposer } = await import('./screenComposer.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
const { C64BitmapEntity } = await import('../svision/js/platform/canvas2D/c64/c64BitmapEntity.js?ver='+window.srcVersion);
const { C64BitmapRAM } = await import('../svision/js/platform/canvas2D/c64/c64BitmapRAM.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { MenuEntity } = await import('../svision/js/platform/canvas2D/menuEntity.js?ver='+window.srcVersion);
const { C64PlayerNameEntity } = await import('../svision/js/platform/canvas2D/c64/c64PlayerNameEntity.js?ver='+window.srcVersion);
const { C64VolumeEntity } = await import('../svision/js/platform/canvas2D/c64/c64VolumeEntity.js?ver='+window.srcVersion);
const { C64SettingsEntity } = await import('../svision/js/platform/canvas2D/c64/c64SettingsEntity.js?ver='+window.srcVersion);
const { C64Color } = await import('../svision/js/platform/canvas2D/c64/c64Color.js?ver='+window.srcVersion);
const { C64DialogProperties } = await import('../svision/js/platform/canvas2D/c64/c64DialogProperties.js?ver='+window.srcVersion);
const { DialogEntity } = await import('../svision/js/platform/canvas2D/dialogs/dialogEntity.js?ver='+window.srcVersion);
const { WaitForAudioEventEntity } = await import('../svision/js/platform/canvas2D/dialogs/waitForAudioEventEntity.js?ver='+window.srcVersion);
const { VolumeControl } = await import('../svision/js/platform/canvas2D/dialogs/volumeControl.js?ver='+window.srcVersion);
// begin code

/**
 * Main menu of the C64 version, the same structure as the ZX version's.
 *
 * ★ The original's title is the Spectrum's picture, 32 x 24 cells in the
 * middle of the 40 columns of the hires bitmap, white around it and a white
 * border (ScreenComposer.title). The remake's menu is its own, as in the ZX
 * version (ZADANI chap. 10/6): the player's name, the hall of fame on the
 * server, SOUNDS, SETTINGS (the keys, the touch controls, the gamepad),
 * PLATFORM, LOAD TAPE and ABOUT GAME.
 *
 * ? The look is a proposal for the operator, the ZX version's carried over:
 * the paper is white as the title picture's is, on top is the strip of that
 * picture with the drawn `Pyjamarama!` — its character rows 13-20, the
 * bitmap and the colours as the original has them in `$E000` and `$CC00` —
 * and the items are in the colours of its letters, out of the sixteen of
 * this machine.
 *
 * **The platform** (R-065): when the server says the game has more than one
 * version (`window.appPlatforms`), the menu gets the item PLATFORM; choosing
 * it writes the cookie and restarts the page (AbstractApp.switchPlatform).
 * With one version the item is not there.
 *
 * The dialogs are svision's C64 contents (C64PlayerNameEntity,
 * C64VolumeEntity, C64SettingsEntity) in its window (DialogEntity) over the
 * menu, coloured by `GameApp.dialogProperties`.
 *
 * The menu itself never touches the audio buses (R-024); items that need
 * sound go through WaitForAudioEventEntity first when the browser wants a
 * user gesture.
 */
export class MenuModel extends AbstractModel {

  constructor(app, selectionItem) {
    super(app);
    this.id = 'MenuModel';

    // ? the colours are the remake's, those of the letters of the drawn
    // title: the game itself in blue, the choices in purple, ABOUT GAME in
    // red
    var game = C64Color.blue, choice = C64Color.purple, about = C64Color.red;
    this.menuItems = [
      {t1: 'START GAME', event: {id: 'startGame'}, penColor: game},
      {t1: 'PLAYER NAME', event: {id: 'setPlayerName'}, penColor: game, t2: 'playerName'},
      {t1: 'HALL OF FAME', event: {id: 'showHallOfFame'}, penColor: game},
      {t1: 'SOUNDS', event: {id: 'setSounds'}, penColor: choice, t2: 'sounds'},
      {t1: 'SETTINGS', event: {id: 'setSettings'}, penColor: choice},
      {t1: 'LOAD TAPE', event: {id: 'startTapeLoading'}, penColor: choice},
      {t1: 'ABOUT GAME', event: {id: 'showAbout'}, penColor: about}
    ];
    // the versions of the game the server offers (R-065); the item is there
    // only when there is something to choose from
    this.platforms = Array.isArray(window.appPlatforms) ? window.appPlatforms : [];
    if (this.platforms.length > 1) {
      this.menuItems.splice(5, 0, {t1: 'PLATFORM', event: {id: 'switchPlatform'}, penColor: choice, t2: 'platform'});
    }
    // seven items 13 px apart, or eight 12 px apart with PLATFORM: pixel
    // rows 68-163 at most, between the title strip and the version
    var pitch = this.menuItems.length > 7 ? 12 : 13;
    this.menuOptions = {
      // the ROM's second set (lower case for the player's name), proportional
      fonts: this.app.fonts.c64Fonts8x8LowerProportional,
      leftMargin: 4,
      rightMargin: 4,
      topMargin: 0,
      itemHeight: pitch-1,
      itemPitch: pitch,
      t1LeftMargin: 3,
      t1TopMargin: 2,
      t2Width: 104,
      t2RightMargin: 3,
      t2TopMargin: 2,
      textColor: C64Color.black,
      // the bar takes the colour of the selected item's group (selectionBarColor
      // false) and the text goes white on it
      selectionTextColor: C64Color.white,
      selectionBarColor: false,
      hoverColor: '#b8b8b8ff',
      selectionHoverColor: false,
      clickColor: '#a0a0a0ff',
      selectionClickColor: false,
      // the item with that event, or the first
      selection: Math.max(0, this.menuItems.findIndex((item) => item.event.id === selectionItem))
    };
    /** the look of the dialogs the menu opens (GameApp.dialogProperties) */
    this.dialogProperties = this.app.dialogProperties;

    this.titleEntity = null;
    this.versionEntity = null;
    this.remakeEntity = null;
    this.menuEntity = null;
    this.newVersionAvailable = false;
    // the window of the dialog open from the menu (openDialog), while it lasts
    this.dialogEntity = null;
  } // constructor

  newBorderEntity() {
    return new BorderEntity(false, false);
  } // newBorderEntity

  init() {
    super.init();

    // ★ the paper of the title picture and the border of the original's
    // title: white
    this.borderEntity.bkColor = C64Color.white;
    this.desktopEntity.bkColor = C64Color.white;

    // the data files: at once from localStorage, or from the server when
    // they are missing there (R-062)
    this.loadDataFiles(MenuModel.DATA_FILES, (files, error) => this.initData(files, error));

    this.sendEvent(0, {id: 'closeAllAudioBuses'});
  } // init

  /**
   * The part of init() that needs the data files. Runs inside init() when
   * they are in localStorage, later when they had to come from the server.
   * @param {Object|null} files - The data files, or null.
   * @param {Error} [error] - Why they are missing.
   */
  initData(files, error) {
    if (this.app.model !== this) {
      return;
    }
    if (!files) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
    }
    // ★ the title: the strip of the title picture with the drawn
    // `Pyjamarama!`, its character rows 13-20, on pixel rows 0-63
    if (files && files['c64/screen']) {
      var strip = MenuModel.logo(new ScreenComposer(files['c64/screen']).title());
      this.titleEntity = new C64BitmapEntity(this.desktopEntity, 0, 0, this.desktopWidth, this.desktopHeight, new C64BitmapRAM(strip.bitmap, strip.matrix));
      this.desktopEntity.addEntity(this.titleEntity);
    }
    // below the title: cells 8-31, 4 px kept free on either side; the items
    // on pixel rows 68-163
    this.menuEntity = new MenuEntity(this.desktopEntity, 68, 68, 184, 96, this.desktopEntity.bkColor, this.menuOptions, this, this.getMenuData);
    this.desktopEntity.addEntity(this.menuEntity);

    // the version, centred on row 22; still a button, because a newer
    // version on the server turns it into UPGRADE !
    var versionWidth = 20*8;                            // twenty cells, centred
    this.versionEntity = new ButtonEntity(this.desktopEntity, this.app.fonts.c64Fonts8x8, (this.desktopWidth-versionWidth)/2, 22*8, versionWidth, 8, 'V'+this.app.version, {id: 'upgradeApp'}, [], C64Color.black, C64Color.white, {align: 'center'});
    this.desktopEntity.addEntity(this.versionEntity);
    // suppress the hover/click colors resolved in init(), so the button always
    // looks like plain text
    this.versionEntity.hoverColor = false;
    this.versionEntity.clickColor = false;
    this.checkServerVersion();
    // the remake's own line on the bottom row
    this.remakeEntity = new TextEntity(this.desktopEntity, this.app.fonts.c64Fonts8x8LowerProportional, 0, 24*8, this.desktopWidth, 8, this.app.copyright, C64Color.black, false, {align: 'center'});
    this.desktopEntity.addEntity(this.remakeEntity);

    // the flash clock (app.stack.flashState, 330 ms): the blinking cursor of
    // the remap dialog and of the player name input reads it, so the menu
    // has to keep it going like every other model
    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});
  } // initData

  checkServerVersion() {
    var receiver = {
      id: this.id+'Version',
      fetchDataId: '',
      setData: (data) => {
        if (data.data.version && data.data.version !== 'unknown' && data.data.version !== this.app.version) {
          this.newVersionAvailable = true;
          this.showVersion();
        }
      },
      errorData: () => {}
    };
    receiver.fetchDataId = this.app.fetchData('version.db', false, {}, receiver);
  } // checkServerVersion

  getMenuData(self, key, row) {
    switch (key) {

      case 'numberOfItems':
        return self.menuItems.length;

      case 't2':
        switch (self.menuItems[row].t2) {
          case 'playerName':
            return self.app.playerName;
          case 'sounds':
            return self.volumeText(self.app.audioManager.volume.sounds);
          case 'platform':
            return MenuModel.platformLabel(window.appPlatformName);
        }
        break;

      default:
        if (key in self.menuItems[row]) {
          return self.menuItems[row][key];
        }
        break;

    }
    return '';
  } // getMenuData

  /**
   * The level as the volume dialog words it (VolumeControl.levelText): OFF,
   * 10%..90%, MAX.
   * @param {number} volume - A slider's 0-10.
   * @returns {string}
   */
  volumeText(volume) {
    return VolumeControl.levelText(volume);
  } // volumeText

  /**
   * Opens a dialog from the menu: svision's window with the title
   * (DialogEntity), placed and coloured by the dialog properties, and the
   * contents the factory makes for it, as the modal of the desktop.
   * @param {string} title - The text of the title bar.
   * @param {Function} contentFactory - Called with the window, returns the contents entity.
   */
  openDialog(title, contentFactory) {
    var p = this.dialogProperties;
    this.dialogEntity = new DialogEntity(this.desktopEntity, p.x, p.y, p.width, p.height, title, p, contentFactory);
    this.desktopEntity.addModalEntity(this.dialogEntity);
    // the window is rows 1.5-23.5 of the screen and would cut the title
    // strip in two, so the strip goes away with it
    if (this.titleEntity) {
      this.titleEntity.hide = true;
    }
  } // openDialog

  /**
   * The version line: the version number, or UPGRADE ! in red when the
   * server has a newer one.
   */
  showVersion() {
    if (!this.versionEntity) {
      return;
    }
    if (this.newVersionAvailable) {
      this.versionEntity.setText('UPGRADE !');
      this.versionEntity.setPenColor(C64Color.red);
    } else {
      this.versionEntity.setText('V'+this.app.version);
      this.versionEntity.setPenColor(C64Color.black);
    }
  } // showVersion

  /**
   * Asks for the browser's gesture for audio before an action that plays
   * sound: WaitForAudioEventEntity in a window without a title, centred on
   * the screen, coloured by the `waitForAudioEvent` dialog properties.
   * @param {string} continueEvent - The event sent when the gesture comes.
   */
  openWaitForAudioEvent(continueEvent) {
    var p = this.dialogProperties.waitForAudioEvent;
    var x = Math.floor((this.desktopWidth-p.width)/2), y = Math.floor((this.desktopHeight-p.height)/2);
    this.desktopEntity.addModalEntity(new DialogEntity(this.desktopEntity, x, y, p.width, p.height, false, p, (dialog) => new WaitForAudioEventEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, continueEvent, p)));
  } // openWaitForAudioEvent

  handleEvent(event) {
    // the dialog's window closing — the desktop removes it in super.handleEvent
    // and returns true, so the title strip has to come back before that
    if (event.id == 'destroy' && event.entity === this.dialogEntity) {
      this.dialogEntity = null;
      if (this.titleEntity) {
        this.titleEntity.hide = false;
      }
    }
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'startGame':
        if (!this.app.playerName.length) {
          this.openDialog('PLAYER NAME', (dialog) => new C64PlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, true, this.dialogProperties));
          return true;
        } else {
          if (this.app.inputEventsManager.needEventForAudio()) {
            this.openWaitForAudioEvent('startGame2');
            return true;
          }
        }
      case 'startGame2':
        // ★ as the original: its title with the tune first (mainModel.js),
        // a key there starts the game
        this.app.setModel('MainModel');
        return true;

      case 'setPlayerName':
        this.openDialog('PLAYER NAME', (dialog) => new C64PlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, false, this.dialogProperties));
        return true;

      case 'showHallOfFame':
        // a screen of its own (hallOfFameModel.js); silent, so no gesture for
        // audio is needed on the way
        this.app.setModel('HallOfFameModel');
        return true;

      case 'setSounds':
        // the sample is AudioManager.volumeSample
        this.openDialog('SOUNDS', (dialog) => new C64VolumeEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, 'sounds', 'audioBusSoundsLevel', 'volumeSample', this.dialogProperties));
        return true;

      case 'setSettings':
        this.openDialog('SETTINGS', (dialog) => new C64SettingsEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, this.app.controlsOptions, this.dialogProperties));
        return true;

      case 'startTapeLoading':
        if (this.app.inputEventsManager.needEventForAudio()) {
          this.openWaitForAudioEvent('startTapeLoading2');
          return true;
        }
      case 'startTapeLoading2':
        this.app.setModel('TapeLoadingModel');
        return true;

      case 'switchPlatform':
        // the next version in the server's order; the page restarts and
        // boots on it (R-065)
        var index = this.platforms.indexOf(window.appPlatformName);
        this.app.switchPlatform(this.platforms[(index+1)%this.platforms.length]);
        return true;

      case 'showAbout':
        // a screen of its own (aboutModel.js)
        this.app.setModel('AboutModel');
        return true;

      case 'upgradeApp':
        if (this.newVersionAvailable) {
          this.app.upgradeApp();
        }
        return true;

      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;
    }

    return false;
  } // handleEvent

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.desktopEntity.modalEntity) {
      this.desktopEntity.modalEntity.loopEntity(timestamp);
    } else if (this.menuEntity) {
      // a player's name too long for its column ping-pongs
      this.menuEntity.loopEntity(timestamp);
    }

    this.drawModel();
  } // loopModel

  /**
   * The strip of the title picture with the drawn `Pyjamarama!` as a screen
   * of its own: the rows LOGO_ROW.. of the picture moved to the top of an
   * otherwise empty bitmap whose every other cell is white on white, as the
   * original has the cells around its picture (`$11`).
   * @param {Object} title - `{bitmap, matrix}` of the whole title (ScreenComposer.title).
   * @returns {Object} `{bitmap, matrix}`: 8000 and 1000 bytes.
   */
  static logo(title) {
    var bitmap = new Uint8Array(ScreenLayout.BITMAP_SIZE);
    var matrix = new Uint8Array(ScreenLayout.MATRIX_SIZE).fill(MenuModel.PAPER);
    var from = ScreenLayout.LOGO_ROW*ScreenLayout.COLS;
    var cells = ScreenLayout.LOGO_ROWS*ScreenLayout.COLS;
    bitmap.set(title.bitmap.subarray(from*8, (from+cells)*8), 0);
    matrix.set(title.matrix.subarray(from, from+cells), 0);
    return {bitmap: bitmap, matrix: matrix};
  } // logo

  /**
   * How the menu names a version of the game.
   * @param {string} platform - 'zx', 'c64' or 'cpc'.
   * @returns {string}
   */
  static platformLabel(platform) {
    return MenuModel.PLATFORM_LABELS[platform] || String(platform || '').toUpperCase();
  } // platformLabel

} // MenuModel

/** the data files the menu is built of (db/appData.php) */
// the sound's file is the sample of the SOUNDS dialog (audioManager.js)
MenuModel.DATA_FILES = ['c64/screen', 'c64/sound'];
/** a cell of the matrix with nothing in it: white on white, as around the original's title picture */
MenuModel.PAPER = 0x11;
/** the versions of the game as the menu names them (R-065) */
MenuModel.PLATFORM_LABELS = {zx: 'ZX SPECTRUM', c64: 'COMMODORE 64', cpc: 'AMSTRAD CPC'};
