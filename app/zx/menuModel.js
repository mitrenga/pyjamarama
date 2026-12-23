const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { MenuScene } = await import('./menuScene.js?ver='+window.srcVersion);
const { MenuTitle } = await import('../menuTitle.js?ver='+window.srcVersion);
const { MenuFont } = await import('../menuFont.js?ver='+window.srcVersion);
const { ZXVideoRAMEntity } = await import('../svision/js/platform/canvas2D/zx/zxVideoRAMEntity.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { MenuEntity } = await import('../svision/js/platform/canvas2D/menuEntity.js?ver='+window.srcVersion);
const { ZXPlayerNameEntity } = await import('../svision/js/platform/canvas2D/zx/zxPlayerNameEntity.js?ver='+window.srcVersion);
const { ZXVolumeEntity } = await import('../svision/js/platform/canvas2D/zx/zxVolumeEntity.js?ver='+window.srcVersion);
const { ZXSettingsEntity } = await import('../svision/js/platform/canvas2D/zx/zxSettingsEntity.js?ver='+window.srcVersion);
const { ZXWaitForAudioEventEntity } = await import('../svision/js/platform/canvas2D/zx/zxWaitForAudioEventEntity.js?ver='+window.srcVersion);
const { ZXColor } = await import('../svision/js/platform/canvas2D/zx/zxColor.js?ver='+window.srcVersion);
const { ZXDialogEntity } = await import('../svision/js/platform/canvas2D/zx/zxDialogEntity.js?ver='+window.srcVersion);
const { ZXDialogProperties } = await import('../svision/js/platform/canvas2D/zx/zxDialogProperties.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * Main menu of the ZX version, the same structure as the other ZX remakes.
 *
 * ★ The original's own menu (`$B59E`) only chooses the controls — 1
 * Sinclair, 2 Kempston, 3 keys of the player's choice, ENTER to start —
 * after a title that is the loading picture with `PRESS A  KEY TO CONTINUE`
 * printed over it (`$B2C5`; ScreenComposer.title, tools/matchscreen.mjs).
 * That title, its tune and the demo after it are what START GAME shows
 * before the game (mainModel.js).
 * The remake's menu is its own, as with its siblings (ZADANI chap. 10/6):
 * the player's name, the hall of fame on the server, SOUNDS, SETTINGS (the
 * keys, the touch controls, the gamepad), LOAD TAPE and ABOUT GAME.
 *
 * ? The look is being redone (operator 2026-12-23): for now there is no
 * picture, the paper is black as a room's is, the name of the game is a
 * sprite centred at the top edge (menuTitle.js), the items and
 * the remake's line are under it on the left and behind
 * them are the floor and the right door of room 8 with Wally walking into
 * the guard's glove (menuScene.js).
 *
 * **The platform** (R-065): when the server says the game has more than one
 * version (`window.appPlatforms`), the menu gets the item SWITCH TO; it opens
 * a submenu in the menu's place with the other versions and BACK, and
 * choosing a version there writes the cookie and restarts the page
 * (AbstractApp.switchPlatform).
 * With one version the item is not there.
 *
 * The menu itself never touches the audio buses (R-024); items that need
 * sound go through ZXWaitForAudioEventEntity first when the browser wants a
 * user gesture.
 */
export class MenuModel extends AbstractModel {

  constructor(app, selectionItem) {
    super(app);
    this.id = 'MenuModel';

    // ? the colours are the remake's, bright ones for the black paper as in
    // the CPC version: the game itself in cyan, the choices in yellow,
    // LOAD TAPE and ABOUT GAME in magenta
    var game = ZXColor.brightCyan, choice = ZXColor.brightYellow, about = ZXColor.brightMagenta;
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
      t2Width: 96,
      t2RightMargin: 3,
      t2TopMargin: this.menuItems.length > 7 ? 2 : 3,
      textColor: ZXColor.brightWhite,
      // the bar takes the colour of the selected item's group (selectionBarColor
      // false) and the text goes black on it
      selectionTextColor: ZXColor.black,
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
    // the dialogs opened from the menu: a black window with the title in
    // bright red over the black screen below the panel. The contents come from svision and are
    // laid out for 200 x 124 px; the window has no frame, only the title bar,
    // so they get 192 x 117 — the right edge of the volume panel (MAX, +) and
    // of the keyboard loses up to 6 px, the bottom row moves up with the
    // height. It fills cells 4-27 in width and has the title on the row of
    // the menu's first item (y 42), with the bottom edge at 168. What is not set here is the default of
    // ZXDialogProperties (the look of Manic Miner)
    this.dialogProperties = ZXDialogProperties.merge({
      x: 32,
      y: 42,
      width: 192,
      height: 126,
      frameWidth: 0,
      titleColor: ZXColor.brightRed,
      bkColor: ZXColor.black,
      // the title and the buttons in the proportional ROM font, as the about
      // screen and the hall of fame have them
      fonts: 'zxFonts8x8',
      theme: {
        buttonFont: 'zxFonts8x8',
        penColor: ZXColor.brightWhite,
        valueColor: ZXColor.brightCyan,
        selectionColor: ZXColor.brightYellow,
        selectionPenColor: ZXColor.black,
        hoverColor: '#333333ff',
        clickColor: '#444444ff',
        separatorColor: ZXColor.brightWhite,
        iconColor: ZXColor.brightCyan,
        sliderColor: ZXColor.brightWhite,
        keyboardButtonsBkColor: ZXColor.brightCyan,
        // the default keyboard is 194 px wide, the panel 192: the rows are shifted
        // by 7 instead of 9 and SPACE is 23 instead of 25, so the widest row is
        // exactly 192. `update` merges `buttons` key by key (the other keys stay)
        // and replaces `rows` whole
        keyboardLayout: {
          action: 'update',
          options: {
            rows: [{shiftX: 0}, {shiftX: 5}, {shiftX: 10}, {shiftX: 0}],
            buttons: {
              '⇧': {width: 19},
              ' ': {width: 21}
            }
          }
        }
      },
      // the remap dialog covers the whole settings window, its title bar
      // included: the contents start 9 px under the top of the window, so the
      // dialog sits at -9 and the contents must not clip it. It looks like the
      // settings window itself: no frame, black panel, the title in bright
      // red, the same colours inside
      clipsChildren: false,
      remapKeys: {
        x: 0,
        y: -9,
        width: 192,
        height: 126,
        frameWidth: 0,
        titleColor: ZXColor.brightRed,
        bkColor: ZXColor.black,
        theme: {
          penColor: ZXColor.brightWhite,
          valueColor: ZXColor.brightCyan,
          // the field awaiting the key: black cursor on cyan
          selectionColor: ZXColor.cyan,
          selectionPenColor: ZXColor.black
        }
      },
      // the gesture for audio: the popup of the about panel, black on yellow
      waitForAudioEvent: {frameColor: ZXColor.black, bkColor: ZXColor.brightYellow, theme: {penColor: ZXColor.black}}
    });

    // the settings and the volume dialogs: the window from row 3 to row 22
    // (24-176), so that the title is where the hall of fame and the about
    // screen have their heading and the bottom buttons end at 174, as their
    // buttons do
    this.settingsProperties = DialogTheme.mergeDeep(this.dialogProperties, {
      y: 24,
      height: 152,
      // and the settings window all the width of the desktop
      x: 0,
      width: 256,
      // the remap dialog covers the whole settings window, so it grows with
      // it; it and the gamepad list are in the proportional ROM font as well
      remapKeys: {
        width: 256,
        height: 152,
        fonts: 'zxFonts8x8',
        theme: {labelFont: 'zxFonts8x8', buttonFont: 'zxFonts8x8'}
      },
      // eight rows of the font's height plus 5 in a 1 px frame
      // (SelectingGamepadEntity.windowHeight): 106 px instead of 83
      selectingGamepad: {
        height: 106,
        fonts: 'zxFonts8x8',
        theme: {labelFont: 'zxFonts8x8'}
      },
      // its items in the proportional ROM font too: all of the labels fit in
      // the full width (the widest is FLY RIGHT); only the mouse tab's
      // CONTROL IS DISABLED is 15 px wider than its area and spills into the
      // margins on either side
      theme: {labelFont: 'zxFonts8x8'}
    });
    // the volume dialog: rows 3-22 as well, its labels in the proportional
    // ROM font too, and the window 240 px wide (8-248) instead of 192, because
    // CHANGE VOLUME FOR GAME SOUNDS is 226 px in that font
    this.soundsProperties = DialogTheme.mergeDeep(this.dialogProperties, {
      y: 24,
      height: 152,
      x: 8,
      width: 240,
      theme: {labelFont: 'zxFonts8x8'}
    });

    // the player name dialog: the same black window, but the keys of its
    // keyboard bright white and a held CAPS SHIFT / SYMBOL SHIFT bright
    // yellow; the other dialogs keep the menu's. The window is rows 3-22
    // (24-176) like the settings and the volume dialogs, so the title is where
    // theirs is and CANCEL / OK end where their buttons do. The prompt, the
    // input and the keyboard, centred between the top and the buttons, are
    // moved 5 px down to stay where the window of 34-176 had them. A plain
    // deep merge over the menu's properties: ZXDialogProperties.merge would
    // fill them in from the ZX defaults again (the yellow window of Manic Miner)
    this.playerNameProperties = DialogTheme.mergeDeep(this.dialogProperties, {
      y: 24,
      height: 152,
      theme: {
        inputBlockShift: 5,
        keyboardButtonsBkColor: ZXColor.brightWhite,
        keyboardButtonsShiftColor: ZXColor.brightYellow
      }
    });

    this.sceneEntity = null;
    this.titleEntity = null;
    // the frames of the scene (MenuScene.compose), when it started and the frame shown
    this.sceneFrames = null;
    this.sceneStart = null;
    this.sceneIndex = -1;
    this.copyrightEntity = null;
    this.remakeEntity = null;
    this.menuEntity = null;
    this.newVersionAvailable = false;
    // the window of the dialog open from the menu (openDialog), while it lasts
    this.dialogEntity = null;
    this.gameInfoEntity = null;
  } // constructor

  newBorderEntity() {
    return new BorderEntity(false, false);
  } // newBorderEntity

  init() {
    super.init();

    // the paper of a room: black, and the border with it
    this.borderEntity.bkColor = ZXColor.black;
    this.desktopEntity.bkColor = ZXColor.black;

    // the data files: at once from localStorage, or from the server when
    // they are missing there (R-062)
    this.loadDataFiles(MenuScene.DATA_FILES, (files, error) => this.initData(files, error));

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
    // where the room has them, and Wally with the guard's glove (menuScene.js)
    this.sceneEntity = new ZXVideoRAMEntity(this.desktopEntity, 0, 0);
    this.sceneEntity.videoRAM.enableInkPlane(true);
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
    this.titleEntity = MenuTitle.entity(this.desktopEntity, this.desktopWidth, {magenta: ZXColor.brightMagenta, red: ZXColor.brightRed, green: ZXColor.brightGreen, blue: ZXColor.brightBlue});
    this.desktopEntity.addEntity(this.titleEntity);
    // the items under it, on pixel rows 28-132
    this.showItems(this.mainItems, this.menuOptions.selection);

    // the version is the value of the ABOUT GAME row (getMenuData); a newer
    // one on the server turns the row into UPGRADE !
    this.checkServerVersion();
    // the remake's line under the floor of the scene, exactly as wide as the floor (menuTitle.js)
    this.remakeEntity = MenuTitle.remakeEntity(this.desktopEntity, this.app.fonts.fonts5x5, this.desktopWidth, MenuModel.REMAKE_Y, ZXColor.white);
    this.desktopEntity.addEntity(this.remakeEntity);
    // the copyright line of the original's screen on row 23, shown under an open dialog only
    this.copyrightEntity = new TextEntity(this.desktopEntity, MenuFont.of(this.app), MenuModel.MENU_X, 23*8, this.desktopWidth-MenuModel.MENU_X, 8, '©1984 Mikro-Gen', ZXColor.brightWhite, false, {align: 'left', leftMargin: MenuModel.TEXT_X});
    this.copyrightEntity.hide = true;
    this.desktopEntity.addEntity(this.copyrightEntity);

    // the flash clock of the ZX attributes (app.stack.flashState, 330 ms like
    // the ROM's 16 frames): the blinking cursor of the remap dialog and of the
    // player name input reads it, so the menu has to keep it going like every
    // other model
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
    return ZXVolumeEntity.levelText(volume);
  } // volumeText

  /**
   * Opens a dialog from the menu: the window with the title (ZXDialogEntity)
   * over the black screen below the panel, placed and coloured by the dialog
   * properties, and the contents the factory makes for it, as the modal of
   * the desktop.
   * @param {string} title - The text of the title bar.
   * @param {Function} contentFactory - Called with the window, returns the contents entity.
   */
  openDialog(title, contentFactory, properties) {
    var p = properties || this.dialogProperties;
    this.dialogEntity = new ZXDialogEntity(this.desktopEntity, p.x, p.y, p.width, p.height, title, p, contentFactory);
    this.desktopEntity.addModalEntity(this.dialogEntity);
    // while the dialog is open the bottom band shows the copyright line of
    // the original's screen on row 23, like the hall of fame and the about
    // screen do; the title, the items, the scene and the remake's line, which
    // the dialogs would cover only in part, go away, and showMenu() brings
    // everything back when the dialog closes (handleEvent, 'destroy' of the
    // window)
    this.showMenu(false);
  } // openDialog

  /**
   * Shows the menu (the scene, the title, the items, the remake's line),
   * or hides it and shows the copyright line under a dialog instead.
   * @param {boolean} visible
   */
  showMenu(visible) {
    [this.sceneEntity, this.titleEntity, this.menuEntity, this.remakeEntity].forEach((entity) => {
      entity.hide = !visible;
    });
    this.copyrightEntity.hide = visible;
  } // showMenu

  /**
   * Asks for the browser's gesture for audio before an action that plays
   * sound: ZXWaitForAudioEventEntity in a window without a title, centred on
   * the screen, coloured by the `waitForAudioEvent` dialog properties.
   * @param {string} continueEvent - The event sent when the gesture comes.
   */
  openWaitForAudioEvent(continueEvent) {
    var p = this.dialogProperties.waitForAudioEvent;
    this.desktopEntity.addModalEntity(new ZXDialogEntity(this.desktopEntity, 66, 77, 124, 41, false, p, (dialog) => new ZXWaitForAudioEventEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, continueEvent, p)));
  } // openWaitForAudioEvent

  handleEvent(event) {
    // the dialog's window closing — the desktop removes it in super.handleEvent
    // and returns true, so the menu has to come back before that
    if (event.id == 'destroy' && event.entity === this.dialogEntity) {
      this.dialogEntity = null;
      this.showMenu(true);
    }
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'startGame':
        if (!this.app.playerName.length) {
          this.openDialog('PLAYER NAME', (dialog) => new ZXPlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, true, this.playerNameProperties), this.playerNameProperties);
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
        this.openDialog('PLAYER NAME', (dialog) => new ZXPlayerNameEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, false, this.playerNameProperties), this.playerNameProperties);
        return true;

      case 'showHallOfFame':
        // a screen of its own (hallOfFameModel.js); silent, so no gesture for
        // audio is needed on the way
        this.app.setModel('HallOfFameModel');
        return true;

      case 'setSounds':
        // the sample is AudioManager.volumeSample
        this.openDialog('SOUNDS', (dialog) => new ZXVolumeEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, 'sounds', 'audioBusSoundsLevel', 'volumeSample', this.soundsProperties), this.soundsProperties);
        return true;

      case 'setSettings':
        this.openDialog('SETTINGS', (dialog) => new ZXSettingsEntity(dialog, dialog.innerX, dialog.innerY, dialog.innerWidth, dialog.innerHeight, this.app.controlsOptions, this.settingsProperties), this.settingsProperties);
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
        if (this.app.inputEventsManager.needEventForAudio()) {
          this.openWaitForAudioEvent('showAbout2');
          return true;
        }
      case 'showAbout2':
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
      // ★ no attribute effects: the scenery, then Wally and the glove over
      // it through the ink plane, each in its colour (menuScene.js)
      var frame = this.sceneFrames[index];
      var videoRAM = this.sceneEntity.videoRAM;
      this.sceneEntity.restore(frame.screen);
      frame.layers.forEach((layer) => {
        videoRAM.setPen(layer.colour);
        layer.bytes.forEach((item) => {
          videoRAM.pokeOffset(item.offset, item.bits, 'or');
        });
      });
      videoRAM.setPen(null);
      this.sceneEntity.invalidate();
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

/** the items start 16 pixels from the left edge, under the name of the game (MenuTitle.HEIGHT is 16) */
MenuModel.MENU_X = 16;
MenuModel.MENU_Y = 28;
/** the left edge of the items' texts in the menu (leftMargin + t1LeftMargin) */
MenuModel.TEXT_X = 7;
/** the pixel row of the remake's line: under the floor of the scene, which ends on row 183 */
MenuModel.REMAKE_Y = 186;
/** the colour of the ABOUT GAME row while it reads UPGRADE ! */
MenuModel.UPGRADE_COLOR = ZXColor.brightRed;
/** the versions of the game as the menu names them (R-065) */
MenuModel.PLATFORM_LABELS = {zx: 'ZX', c64: 'C64', cpc: 'CPC'};
/** their full names, the items of the submenu of SWITCH TO */
MenuModel.PLATFORM_NAMES = {zx: 'ZX SPECTRUM', c64: 'COMMODORE 64', cpc: 'AMSTRAD CPC'};

export default MenuModel;
