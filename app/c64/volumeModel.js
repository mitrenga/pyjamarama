const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { C64VolumeEntity } = await import('../svision/js/platform/canvas2D/c64/c64VolumeEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
// begin code

/**
 * SOUNDS — the volume — of the C64 version as a screen of its own on the background of
 * SceneryModel (the name of the game at the top edge; the operator,
 * 2026-12-23, as in Three Weeks in Paradise), the way SETTINGS is one
 * (settingsModel.js): the volume panel of svision (C64VolumeEntity) fills
 * the model's panel under the heading, all of its width and of its height.
 * The panel paints no background of its own.
 *
 * The application makes it as `SoundsModel` (the volume `sounds`), see
 * VolumeModel.KINDS — a game with a volume of music adds its kind there.
 * CLOSE (Escape, GamepadExit) goes back to the menu.
 */
export class VolumeModel extends SceneryModel {

  /**
   * @param {GameApp} app
   * @param {string} id - `SoundsModel` (VolumeModel.KINDS).
   */
  constructor(app, id) {
    super(app);
    this.id = id;

    this.kind = VolumeModel.KINDS[id];
    this.volumeEntity = null;
  } // constructor

  /**
   * The sample of the panel is made of the sound's data file (audioManager.js).
   */
  moreDataFiles() {
    return ['c64/sound'];
  } // moreDataFiles

  initPanel(panel, w, h) {
    var font = SceneryModel.FONT;
    // the look of the menu's dialogs, in the menu's font, as ABOUT GAME and
    // SETTINGS have it
    var properties = DialogTheme.mergeDeep(this.app.dialogProperties, {
      // the window of the gesture for audio may reach over the heading
      clipsChildren: false,
      fonts: font,
      theme: {labelFont: font, buttonFont: font},
      waitForAudioEvent: {fonts: font, theme: {labelFont: font, buttonFont: font}}
    });
    // the heading as ABOUT GAME has it; the panel under it
    this.addTitle([this.kind.title], false, {penColor: SceneryModel.CHOICE_COLOR});
    var top = VolumeModel.TOP;
    this.volumeEntity = new C64VolumeEntity(panel, 0, top, w, h-top-SceneryModel.FOOT, this.kind.bus, this.kind.cookie, this.kind.sample, properties);
    // the background shows through
    this.volumeEntity.bkColor = false;
    panel.addEntity(this.volumeEntity);
  } // initPanel

  handleEvent(event) {
    // CLOSE: the panel closes its bus and destroys itself (its
    // 'contentClosed' goes to its parent entity only, not here) — the model
    // goes with it
    if (event.id == 'destroy' && event.entity === this.volumeEntity) {
      this.app.setModel('MenuModel');
      return true;
    }
    return super.handleEvent(event);
  } // handleEvent

} // VolumeModel

/** the panel begins under the heading and the empty row under it */
VolumeModel.TOP = SceneryModel.TOP;

/**
 * The screen: the heading, the volume (`audioManager.volume`, also the bus
 * the sample plays on), its cookie, the sample (AudioManager) and the menu's
 * item to come back to.
 */
VolumeModel.KINDS = {
  SoundsModel: {title: 'SOUNDS', bus: 'sounds', cookie: 'audioBusSoundsLevel', sample: 'volumeSample', menuEvent: 'setSounds'}
};

export default VolumeModel;
