const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { AbstractEntity } = await import('../svision/js/abstractEntity.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { MenuTitle } = await import('../menuTitle.js?ver='+window.srcVersion);
const { MenuFont } = await import('../menuFont.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * The parent of the CPC version's own screens off the menu — ABOUT GAME,
 * SETTINGS, SOUNDS, HALL OF FAME and PLAYER NAME (the operator, 2026-12-23,
 * the way Three Weeks in Paradise has its SceneryModel): the background they
 * share — the black paper and the name of the game `Pyjamarama!` centred at
 * the top edge, the sprite the menu has there (menuTitle.js) — and the
 * panel under the name for whatever the screen shows.
 *
 * A screen that inherits this does not care for the background. It fills
 * the panel in initPanel(panel, w, h) — called once the background is there
 * — with entities whose parent is the panel, and keeps inside it: the panel
 * is SceneryModel.PANEL_WIDTH x SceneryModel.PANEL_HEIGHT, from under the
 * name down to the bottom edge. addTitle() puts the screen's heading on the
 * panel's row 2, addButton() a button on its row of buttons.
 *
 * More data files than none: moreDataFiles(). The flashing state and the
 * drawing loop are here too. Everything is in the menu's font (menuFont.js).
 */
export class SceneryModel extends AbstractModel {

  constructor(app) {
    super(app);
    this.id = 'SceneryModel';

    this.titleEntity = null;
    this.panelEntity = null;
    this.panelX = SceneryModel.PANEL_X;
    this.panelY = SceneryModel.PANEL_Y;
    this.panelWidth = SceneryModel.PANEL_WIDTH;
    this.panelHeight = SceneryModel.PANEL_HEIGHT;
    // the font is made once for the application, under the key the dialog
    // properties name it by (SceneryModel.FONT)
    MenuFont.of(this.app);
  } // constructor

  newBorderEntity() {
    // no X in the border: the screen's own button and ESC go back to the menu
    return new BorderEntity(false, false);
  } // newBorderEntity

  /**
   * The data files the screen needs.
   * @returns {string[]} Their names.
   */
  moreDataFiles() {
    return [];
  } // moreDataFiles

  /**
   * The font of the screen: the menu's font (menuFont.js).
   * @returns {Object} The font.
   */
  panelFonts() {
    return MenuFont.of(this.app);
  } // panelFonts

  init() {
    super.init();

    this.borderEntity.bkColor = CPCColor.black;
    this.desktopEntity.bkColor = CPCColor.black;

    var keys = this.moreDataFiles();
    if (keys.length) {
      this.loadDataFiles(keys, (files, error) => this.initData(files, error));
    } else {
      this.initData({});
    }
  } // init

  /**
   * The part of init() that needs the data files. Runs inside init() when
   * they are in localStorage (or there are none), later when they had to
   * come from the server.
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
    // the name of the game centred at the top edge, as the menu has it
    this.titleEntity = MenuTitle.entity(this.desktopEntity, this.desktopWidth, SceneryModel.TITLE_COLORS);
    this.desktopEntity.addEntity(this.titleEntity);

    this.panelEntity = new AbstractEntity(this.desktopEntity, this.panelX, this.panelY, this.panelWidth, this.panelHeight, false, false);
    this.desktopEntity.addEntity(this.panelEntity);
    this.initPanel(this.panelEntity, this.panelWidth, this.panelHeight);

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});
  } // initData

  /**
   * What the screen shows: entities added to the panel. The background is
   * there by now.
   * @param {AbstractEntity} panel - The panel, parent of the entities.
   * @param {number} w - Its width.
   * @param {number} h - Its height.
   */
  initPanel(panel, w, h) {
  } // initPanel

  /**
   * The heading on the panel's row 2, centred on the panel. Its widget is
   * only as wide as the longest of its texts.
   * @param {string[]} texts - The texts it will show, the first one now.
   * @param {Object|false} event - The event of a click on it, or false.
   * @param {Object} [options] - More options of the entity (member, …), and
   *        the screen's own `y` (SceneryModel.HEADING_Y without it) and `penColor`
   *        (SceneryModel.HEADING_COLOR without it).
   * @returns {ButtonEntity} The heading.
   */
  addTitle(texts, event, options) {
    var more = Object.assign({}, options || {});
    var y = 'y' in more ? more.y : SceneryModel.HEADING_Y;
    var penColor = more.penColor || SceneryModel.HEADING_COLOR;
    delete more.y;
    delete more.penColor;
    var title = new ButtonEntity(this.panelEntity, this.panelFonts(), 0, y, this.panelWidth, 8, texts[0], event, [], penColor, false, Object.assign({align: 'center', hoverColor: CPCColor.black, clickColor: CPCColor.black}, more));
    title.width = Math.max(...texts.map((text) => title.lineWidth(text)));
    title.x = Math.floor((this.panelWidth-title.width)/2);
    this.panelEntity.addEntity(title);
    return title;
  } // addTitle

  /**
   * A button on the panel's row of buttons — a row over the bottom edge,
   * the font's height plus 8 high, the text in the middle of it.
   * @param {number|string} x - Its left edge; negative = so far from the right edge of the panel, 'right' = on it.
   * @param {number} width - Its width.
   * @param {string} text - Its text.
   * @param {Object} event - Its event.
   * @param {string[]} keys - Its keys.
   * @param {string} bkColor - Its colour.
   * @param {string} [penColor] - The colour of its text; white when left out.
   * @returns {ButtonEntity} The button.
   */
  addButton(x, width, text, event, keys, bkColor, penColor) {
    var fonts = this.panelFonts();
    var height = fonts.charsHeight+8;
    var y = this.panelHeight-height-2-SceneryModel.FOOT;
    if (x === 'right') {
      x = this.panelWidth-width;
    } else if (x < 0) {
      x = this.panelWidth+x-width;
    }
    var button = new ButtonEntity(this.panelEntity, fonts, x, y, width, height, text, event, keys, penColor || CPCColor.brightWhite, bkColor, {align: 'center', topMargin: Math.floor((height-fonts.charsHeight)/2)});
    this.panelEntity.addEntity(button);
    return button;
  } // addButton

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;
    }

    return false;
  } // handleEvent

  /**
   * What of the screen moves by itself, while no dialog is over it.
   * @param {number} timestamp - The time of the loop.
   */
  loopScreen(timestamp) {
  } // loopScreen

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.desktopEntity.modalEntity) {
      this.desktopEntity.modalEntity.loopEntity(timestamp);
    } else {
      this.loopScreen(timestamp);
    }

    this.drawModel();
  } // loopModel

} // SceneryModel

/** the key of the menu's font in `app.fonts` (MenuFont.of), as the dialog properties name it */
SceneryModel.FONT = 'menuFont';

/** the colours of the letters of the name, as the menu has them */
SceneryModel.TITLE_COLORS = {magenta: CPCColor.brightMagenta, red: CPCColor.brightRed, green: CPCColor.brightGreen, blue: CPCColor.brightBlue};

/**
 * the colours of the screens' headings: those of their items in the menu
 * (menuModel.js; the operator, 2026-12-23) — PLAYER NAME and HALL OF FAME
 * as the game's items, SOUNDS and SETTINGS as the choices, ABOUT GAME as
 * the menu's last group
 */
SceneryModel.GAME_COLOR = CPCColor.brightCyan;
SceneryModel.CHOICE_COLOR = CPCColor.brightYellow;
SceneryModel.ABOUT_COLOR = CPCColor.brightMagenta;

/** the colour of a heading that names none */
SceneryModel.HEADING_COLOR = SceneryModel.ABOUT_COLOR;

/** the panel's row of the heading: two empty rows over it, one under it */
SceneryModel.HEADING_Y = 2*8;

/** where a screen's contents begin under the heading: the panel's row 4 */
SceneryModel.TOP = 4*8;

/** the colour of a note on the panel (HALL OF FAME: nobody has played yet) */
SceneryModel.NOTE_COLOR = CPCColor.orange;

/**
 * the panel: under the name of the game (MenuTitle.HEIGHT is 16), 36 cells
 * in the middle of the 40 — the width svision's panels of this machine are
 * laid out for (the keyboard of PLAYER NAME is that wide) …
 */
SceneryModel.PANEL_X = 2*8;
SceneryModel.PANEL_Y = 16;
SceneryModel.PANEL_WIDTH = 36*8;

/** … and down to the bottom edge of the 25 rows */
SceneryModel.PANEL_HEIGHT = 23*8;

/**
 * the gap under the panel's row of buttons: the buttons end 10 px over the
 * bottom edge. The panels of svision (SETTINGS, SOUNDS, PLAYER NAME) end
 * that much over it too, so their bottom buttons are on the same row
 */
SceneryModel.FOOT = 8;

export default SceneryModel;
