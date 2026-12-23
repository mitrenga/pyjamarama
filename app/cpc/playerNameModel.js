const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { CPCPlayerNameEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcPlayerNameEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * PLAYER NAME of the CPC version as a screen of its own on the background of SceneryModel (the
 * name of the game at the top edge; the operator, 2026-12-23, as in Three
 * Weeks in Paradise), the way SETTINGS and SOUNDS are: the name panel of
 * svision (CPCPlayerNameEntity) fills the model's panel under the heading,
 * all of its width and of its height. The panel paints no background of its
 * own.
 *
 * One class for both ways in (PlayerNameModel.KINDS): the application makes
 * it as `PlayerNameModel` (the menu's item — OK and CANCEL go back to the
 * menu) and as `NewPlayerModel` (START GAME without a name — OK starts the
 * game, CANCEL goes back to the menu on START GAME).
 */
export class PlayerNameModel extends SceneryModel {

  /**
   * @param {GameApp} app
   * @param {string} id - `PlayerNameModel` or `NewPlayerModel` (PlayerNameModel.KINDS).
   */
  constructor(app, id) {
    super(app);
    this.id = id;

    this.kind = PlayerNameModel.KINDS[id];
    this.playerNameEntity = null;
  } // constructor

  initPanel(panel, w, h) {
    var font = SceneryModel.FONT;
    // the look of the menu's dialogs, all of it in the menu's font — the
    // prompt, the input and the buttons; the caps of the keys stay in the
    // keys' own font. The block of the prompt, the input and the keyboard
    // is centred over the buttons
    var properties = DialogTheme.mergeDeep(this.app.dialogProperties, {
      fonts: font,
      // CANCEL and OK 2 px over the panel's bottom edge, as the other
      // panels' buttons are; the line over the input, which svision's
      // CPC look leaves out, as the Spectrum version has it
      theme: {labelFont: font, buttonFont: font, inputFont: font, inputBlockShift: 0, buttonsBottomMargin: 2, inputPrompt: 'Enter your player name:'}
    });
    // the heading as ABOUT GAME has it; the panel under it
    this.addTitle(['PLAYER NAME'], false, {penColor: SceneryModel.GAME_COLOR});
    var top = PlayerNameModel.TOP;
    this.playerNameEntity = new CPCPlayerNameEntity(panel, 0, top, w, h-top-SceneryModel.FOOT, this.kind.autoStart, properties);
    // the background shows through
    this.playerNameEntity.bkColor = false;
    panel.addEntity(this.playerNameEntity);
  } // initPanel

  handleEvent(event) {
    // CANCEL, and OK of the menu's item: the panel destroys itself (its
    // 'contentClosed' goes to its parent entity only, not here) — the model
    // goes with it
    if (event.id == 'destroy' && event.entity === this.playerNameEntity) {
      this.app.setModel('MenuModel');
      return true;
    }
    // OK after START GAME without a name: the menu starts the game (it asks
    // for the browser's gesture for audio when that is still missing)
    if (event.id == 'startGame') {
      this.app.setModel('MenuModel');
      this.app.model.sendEvent(1, {id: 'startGame'});
      return true;
    }
    return super.handleEvent(event);
  } // handleEvent

} // PlayerNameModel

/** the panel begins under the heading and the empty row under it */
PlayerNameModel.TOP = SceneryModel.TOP;

/**
 * The two ways in: whether OK starts the game, and the menu's item to come
 * back to.
 */
PlayerNameModel.KINDS = {
  PlayerNameModel: {autoStart: false, menuEvent: 'setPlayerName'},
  NewPlayerModel: {autoStart: true, menuEvent: 'startGame'}
};

export default PlayerNameModel;
