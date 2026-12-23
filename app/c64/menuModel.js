const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { MenuScene } = await import('./menuScene.js?ver='+window.srcVersion);
const { MenuTitle } = await import('../menuTitle.js?ver='+window.srcVersion);
const { MenuFont } = await import('../menuFont.js?ver='+window.srcVersion);
const { GameAreaEntity } = await import('./gameAreaEntity.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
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
 * SWITCH TO, LOAD TAPE and ABOUT GAME.
 *
 * ? The look is a proposal for the operator, the ZX version's carried over:
 * the items are in the colours of the title's letters, out of the sixteen
 * of this machine. The look is being redone (operator 2026-12-23): for now
 * there is no picture, the paper is black as a room's is, the name of the game
 * is a sprite centred at the top edge (menuTitle.js), the items
 * and the remake's line are under it on the left, and behind them are the floor and
 * the right door of room 8 with Wally walking into the guard's glove
 * (menuScene.js).
 *
 * **The platform** (R-065): when the server says the game has more than one
 * version (`window.appPlatforms`), the menu gets the item SWITCH TO; it opens
 * a submenu in the menu's place with the other versions and BACK, and
 * choosing a version there writes the cookie and restarts the page
 * (AbstractApp.switchPlatform).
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

    // ? the colours are the remake's, light ones for the black paper as in
    // the CPC version: the game itself in cyan, the choices in yellow,
    // LOAD TAPE and ABOUT GAME in light red
    var game = C64Color.cyan, choice = C64Color.yellow, about = C64Color.lightRed;
    this.menuItems = [
      {t1: 'START GAME', event: {id: 'startGame'}, penColor: game},
      {t1: 'PLAYER NAME', event: {id: 'setPlayerName'}, penColor: game, t2: 'playerName'},
      {t1: 'HALL OF FAME', event: {id: 'showHallOfFame'}, penColor: game},
      {t1: 'SOUNDS', event: {id: 'setSounds'}, penColor: choice, t2: 'sounds'},
      {t1: 'SETTINGS', event: {id: 'setSettings'}, penColor: choice},
      {t1: 'LOAD TAPE', event: {id: 'startTapeLoading'}, penColor: about},
      {t1: 'ABOUT GAME', event: {id: 'showAbout'}, penColor: about, t2: 'version'}
    ];
    // the versions of the game the server offers (R-065); the item is there
    // only when there is something to choose from
    this.platforms = Array.isArray(window.appPlatforms) ? window.appPlatforms : [];
    if (this.platforms.length > 1) {
      this.menuItems.splice(5, 0, {t1: 'SWITCH TO', event: {id: 'switchPlatform'}, penColor: choice, t2: 'platform'});
    }
    this.menuOptions = {
      // the font of the menu of every version: bold, proportional (menuFont.js)
      fonts: MenuFont.of(this.app),
      leftMargin: 4,
      rightMargin: 4,
      topMargin: 0,
      // the height of a row and the pitch as in Three Weeks in Paradise (the
      // operator, 2026-12-23): eight items 13 px apart with SWITCH TO, or seven
      // 15 px apart – 105 px at most, pixel rows 28-132; the selection bar
      // a point lower than the pitch, the same margin above the letters and
      // below them
      itemHeight: this.menuItems.length > 7 ? 12 : 14,
      itemPitch: this.menuItems.length > 7 ? 13 : 15,
      t1LeftMargin: 3,
      t1TopMargin: this.menuItems.length > 7 ? 2 : 3,
      t2Width: 104,
      t2RightMargin: 3,
      t2TopMargin: this.menuItems.length > 7 ? 2 : 3,
      textColor: C64Color.white,
      // the bar takes the colour of the selected item's group (selectionBarColor
      // false) and the text goes black on it
      selectionTextColor: C64Color.black,
      selectionBarColor: false,
      hoverColor: '#404040ff',
      selectionHoverColor: false,
      clickColor: '#606060ff',
      selectionClickColor: false,
      // the item with that event, or the first
      selection: Math.max(0, this.menuItems.findIndex((item) => item.event.id === selectionItem))
    };
    // SWITCH TO opens a submenu in the menu's place (the operator,
    // 2026-12-23): the other versions by their full names and BACK. The
    // menu shows one list or the other (showItems); `menuItems` is the one
    // shown, `mainItems` the menu itself
    this.mainItems = this.menuItems;
    this.switchItems = this.platforms.filter((platform) => platform !== window.appPlatformName).map((platform) => {
      return {t1: MenuModel.PLATFORM_NAMES[platform] || String(platform).toUpperCase(), event: {id: 'switchTo', platform: platform}, penColor: choice};
    });
    this.switchItems.push({t1: 'BACK', event: {id: 'closeSwitch'}, penColor: about});
    /** the look of the dialogs the menu opens (GameApp.dialogProperties) */
    this.dialogProperties = this.app.dialogProperties;

    this.sceneEntity = null;
    this.titleEntity = null;
    // the frames of the scene (MenuScene.compose), when it started and the frame shown
    this.sceneFrames = null;
    this.sceneStart = null;
    this.sceneIndex = -1;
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

    // the paper of a room: black, and the border with it
    this.borderEntity.bkColor = C64Color.black;
    this.desktopEntity.bkColor = C64Color.black;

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
    // behind everything the scene: the floor and the right door of room 8
    // where the room has them, and Wally with the guard's glove
    // (menuScene.js). Its frames are the worker's, so the game's own entity
    // shows them; until they come, an empty bank with the display on
    this.sceneEntity = new GameAreaEntity(this.desktopEntity, 0, 0);
    var registers = new Uint8Array(0x2F);
    registers[0x11] = 0x3B;
    this.sceneEntity.setFrame({bank: new Uint8Array(ScreenLayout.BANK_SIZE), vic: registers});
    this.desktopEntity.addEntity(this.sceneEntity);
    if (files) {
      // the classes of the worker's scripts come by fetch and the scene is
      // played into its frames then: black until that
      MenuScene.loadLogic(this.app).then((GameLogic) => {
        if (this.app.model === this) {
          this.sceneFrames = MenuScene.compose(GameLogic, files);
        }
      }).catch((error) => console.error(error));
    }
    // the name of the game centred at the top edge, a sprite in the colours
    // of the letters of the original's drawn title (menuTitle.js)
    this.titleEntity = MenuTitle.entity(this.desktopEntity, this.desktopWidth, {magenta: C64Color.purple, red: C64Color.lightRed, green: C64Color.lightGreen, blue: C64Color.lightBlue});
    this.desktopEntity.addEntity(this.titleEntity);
    // the items under it, on pixel rows 28-132
    this.showItems(this.mainItems, this.menuOptions.selection);

    // the version is the value of the ABOUT GAME row (getMenuData); a newer
    // one on the server turns the row into UPGRADE !
    this.checkServerVersion();
    // the remake's line under the floor of the scene, exactly as wide as the floor (menuTitle.js)
    this.remakeEntity = MenuTitle.remakeEntity(this.desktopEntity, this.app.fonts.fonts5x5, this.desktopWidth, MenuModel.REMAKE_Y, C64Color.lightGrey);
    this.desktopEntity.addEntity(this.remakeEntity);

    // the flash clock (app.stack.flashState, 330 ms): the blinking cursor of
    // the remap dialog and of the player name input reads it, so the menu
    // has to keep it going like every other model
    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});
  } // initData

  /**
   * Shows a list of items in the menu's place: the menu itself, or the
   * submenu of SWITCH TO. The menu entity is made anew – it builds its
   * rows once – with the rows as high and as far apart as the menu's own,
   * so the submenu's rows stand where the menu's first rows do.
   * @param {Object[]} items - `mainItems` or `switchItems`.
   * @param {number} selection - The row the cursor starts on.
   */
  showItems(items, selection) {
    if (this.menuEntity) {
      var at = this.desktopEntity.entities.indexOf(this.menuEntity);
      if (at >= 0) {
        this.menuEntity.shutdown();
        this.desktopEntity.entities.splice(at, 1);
      }
    }
    this.menuItems = items;
    this.menuOptions.selection = selection;
    // as wide as the desktop without MENU_X at both sides: centred on it
    this.menuEntity = new MenuEntity(this.desktopEntity, MenuModel.MENU_X, MenuModel.MENU_Y, this.desktopWidth-2*MenuModel.MENU_X, 105, this.desktopEntity.bkColor, this.menuOptions, this, this.getMenuData);
    this.desktopEntity.addEntity(this.menuEntity);
  } // showItems

  checkServerVersion() {
    var receiver = {
      id: this.id+'Version',
      fetchDataId: '',
      setData: (data) => {
        if (data.data.version && data.data.version !== 'unknown' && data.data.version !== this.app.version) {
          this.newVersionAvailable = true;
          if (this.menuEntity) {
            this.menuEntity.refreshMenu();
          }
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

      case 't1':
        // a newer version on the server: the ABOUT GAME row is the UPGRADE ! button (as in R-Type)
        if (self.menuItems[row].event.id === 'showAbout' && self.newVersionAvailable) {
          return 'UPGRADE !';
        }
        return self.menuItems[row].t1;

      case 'penColor':
        if (self.menuItems[row].event.id === 'showAbout' && self.newVersionAvailable) {
          return MenuModel.UPGRADE_COLOR;
        }
        return self.menuItems[row].penColor;

      case 't2':
        switch (self.menuItems[row].t2) {
          case 'version':
            // the version is the value of the ABOUT GAME row; nothing while it reads UPGRADE !
            return self.newVersionAvailable ? '' : 'v'+self.app.version;
          case 'playerName':
            return self.app.playerName;
          case 'sounds':
            return self.volumeText(self.app.audioManager.volume.sounds);
          case 'platform':
            // the other versions
            return MenuModel.switchLabel(self.platforms, window.appPlatformName);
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
    // the window would cover the texts only in part, so they go away with it
    this.showTexts(false);
  } // openDialog

  /**
   * Shows or hides what the menu shows: the scene, the title, the items
   * and the remake's line.
   * @param {boolean} visible
   */
  showTexts(visible) {
    [this.sceneEntity, this.titleEntity, this.menuEntity, this.remakeEntity].forEach((entity) => {
      if (entity) {
        entity.hide = !visible;
      }
    });
  } // showTexts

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
    // and returns true, so the texts have to come back before that
    if (event.id == 'destroy' && event.entity === this.dialogEntity) {
      this.dialogEntity = null;
      this.showTexts(true);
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
        // the submenu with the other versions
        this.showItems(this.switchItems, 0);
        return true;

      case 'switchTo':
        // the version chosen in the submenu; the page restarts and boots
        // on it (R-065)
        this.app.switchPlatform(event.platform);
        return true;

      case 'closeSwitch':
        // back to the menu, the cursor on SWITCH TO
        this.showItems(this.mainItems, Math.max(0, this.mainItems.findIndex((item) => item.event.id === 'switchPlatform')));
        return true;

      case 'keyPress':
        // Escape leaves the submenu like BACK
        if (this.menuItems === this.switchItems && (event.key === 'Escape' || event.key === 'GamepadExit')) {
          return this.handleEvent({id: 'closeSwitch'});
        }
        break;

      case 'showAbout':
        // the row reads UPGRADE ! – the new version instead of the about screen
        if (this.newVersionAvailable) {
          this.app.upgradeApp();
          return true;
        }
        // a screen of its own (aboutModel.js)
        this.app.setModel('AboutModel');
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

    this.showScene(timestamp);
    this.drawModel();
  } // loopModel

  /**
   * The frame of the scene that belongs to the time (menuScene.js); it
   * stands while a dialog hides it.
   * @param {number} timestamp - The time of the model's loop, ms.
   */
  showScene(timestamp) {
    if (!this.sceneFrames || !this.sceneEntity || this.sceneEntity.hide) {
      return;
    }
    if (this.sceneStart === null) {
      // the first round starts with the walk: the frames Wally stands for
      // at the left edge (MenuScene.REST) belong after his standing up
      this.sceneStart = timestamp-MenuScene.REST*MenuScene.TICK_MS;
    }
    var index = MenuScene.frameAt(this.sceneFrames, timestamp-this.sceneStart);
    if (index !== this.sceneIndex) {
      this.sceneIndex = index;
      this.sceneEntity.setFrame(this.sceneFrames[index]);
    }
  } // showScene

  /**
   * The value of the item SWITCH TO: the other versions of the game by
   * their short names, in the server's order, joined by OR (`C64 OR CPC`,
   * `ZX OR CPC`, `ZX OR C64` – the operator, 2026-12-23).
   * @param {string[]} platforms - The versions in the server's order.
   * @param {string} current - The running one: 'zx', 'c64' or 'cpc'.
   * @returns {string}
   */
  static switchLabel(platforms, current) {
    return platforms.filter((platform) => platform !== current).map((platform) => MenuModel.PLATFORM_LABELS[platform] || String(platform || '').toUpperCase()).join(' OR ');
  } // switchLabel

} // MenuModel

/** the data files the menu is built of (db/appData.php) */
// the sound's file is the sample of the SOUNDS dialog (audioManager.js)
MenuModel.DATA_FILES = ['c64/sound'].concat(MenuScene.DATA_FILES);
/** the items start 16 pixels from the left edge, under the name of the game (MenuTitle.HEIGHT is 16) */
MenuModel.MENU_X = 16;
MenuModel.MENU_Y = 28;
/** the pixel row of the remake's line: under the floor of the scene, which ends on row 183 */
MenuModel.REMAKE_Y = 186;
/** the colour of the ABOUT GAME row while it reads UPGRADE ! */
MenuModel.UPGRADE_COLOR = C64Color.red;
/** the versions of the game as the menu names them (R-065) */
MenuModel.PLATFORM_LABELS = {zx: 'ZX', c64: 'C64', cpc: 'CPC'};
/** their full names, the items of the submenu of SWITCH TO */
MenuModel.PLATFORM_NAMES = {zx: 'ZX SPECTRUM', c64: 'COMMODORE 64', cpc: 'AMSTRAD CPC'};
