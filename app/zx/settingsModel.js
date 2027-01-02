const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { MenuModel } = await import('./menuModel.js?ver='+window.srcVersion);
const { ZXSettingsEntity } = await import('../svision/js/platform/canvas2D/zx/zxSettingsEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * SETTINGS as a screen of its own on the background of SceneryModel (the
 * name of the game at the top edge; the operator, 2026-12-23, as in Three
 * Weeks in Paradise): the settings panel of svision (ZXSettingsEntity)
 * fills the model's panel under the heading, all of its width and of its
 * height. The panel paints no background of its own.
 *
 * The dialogs the panel opens over itself (the keys' remap, DISPLAY) cover
 * exactly the panel. CLOSE (Escape, GamepadExit) goes back to the menu.
 */
export class SettingsModel extends SceneryModel {

  constructor(app) {
    super(app);
    this.id = 'SettingsModel';

    // SETTINGS takes the full width of the desktop (the other screens keep
    // 8 px on either side): the right-hand part is then wide enough for
    // the widest text of the panel, CONTROL IS DISABLED of the mouse
    this.panelX = 0;
    this.panelWidth = 256;

    this.settingsEntity = null;
  } // constructor

  initPanel(panel, w, h) {
    var font = SceneryModel.FONT;
    // the look of the menu's dialogs; the nested window over all of the panel
    var properties = DialogTheme.mergeDeep(MenuModel.dialogs().settingsProperties, {
      // the nested window covers the heading too
      clipsChildren: false,
      // the menu's font, as ABOUT GAME has it, in the panel and in its
      // nested windows
      fonts: font,
      // no margins: the panel is the screen, not a window
      theme: {labelFont: font, buttonFont: font, settingsMargin: 0},
      remapKeys: {x: 0, y: -SettingsModel.TOP, width: w, height: h-SceneryModel.FOOT, fonts: font, theme: {labelFont: font, buttonFont: font}},
      selectingGamepad: {fonts: font, theme: {labelFont: font}}
    });
    // the heading as ABOUT GAME has it; the panel under it
    this.addTitle(['SETTINGS'], false, {penColor: SceneryModel.CHOICE_COLOR});
    var top = SettingsModel.TOP;
    this.settingsEntity = new ZXSettingsEntity(panel, 0, top, w, h-top-SceneryModel.FOOT, this.app.controlsOptions, properties);
    // the background shows through
    this.settingsEntity.bkColor = false;
    panel.addEntity(this.settingsEntity);
  } // initPanel

  handleEvent(event) {
    // CLOSE: the panel destroys itself (its 'contentClosed' goes to its
    // parent entity only, not here) — the model goes with it
    if (event.id == 'destroy' && event.entity === this.settingsEntity) {
      this.app.setModel('MenuModel');
      return true;
    }
    return super.handleEvent(event);
  } // handleEvent

} // SettingsModel

/** the panel begins under the heading and the empty row under it */
SettingsModel.TOP = SceneryModel.TOP;

export default SettingsModel;
