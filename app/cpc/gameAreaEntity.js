const { CPCVideoRAMEntity } = await import('../svision/js/platform/canvas2D/cpc/cpcVideoRAMEntity.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
// begin code

/**
 * The game's picture: the video memory of the Amstrad CPC in mode 0, panel
 * included.
 *
 * ★ The original draws everything — the rooms, the panel, Wally and the
 * others — into the 16 KB of video memory at `$C000`, two pixels of sixteen
 * pens a byte; the machine has no sprites. The worker keeps that memory and
 * the original's code draws into it; every `frame` brings the 16 KB with
 * the mode, the pens and the border, and this entity shows them. The
 * decoding of the memory and the off-screen cache are svision's {@link
 * CPCVideoRAMEntity}.
 */
export class GameAreaEntity extends CPCVideoRAMEntity {

  constructor(parentEntity, x, y) {
    super(parentEntity, x, y, ScreenLayout.WIDTH, ScreenLayout.HEIGHT);
    this.id = 'GameAreaEntity';
    // the pens of the last frame: both colours of each, the periods of the
    // flashing (frames) and which of the two colours is shown
    this.inks = null;
    this.inks2 = null;
    this.flashing = [10, 10];
    this.second = false;
  } // constructor

  /**
   * A frame of the worker: the video memory and what the gate array shows
   * it with.
   * @param {Object} data - The `frame` message (WORKER-PROTOCOL.md).
   */
  setFrame(data) {
    if (!data.video) {
      return;
    }
    this.videoRAM.setMemory(data.video);
    this.videoRAM.setMode(data.mode || 0);
    if (data.inks) {
      this.inks = data.inks;
      this.inks2 = data.inks2 || data.inks;
      this.flashing = data.flashing || this.flashing;
      this.videoRAM.setPens(this.second ? this.inks2 : this.inks);
    }
    this.videoRAM.setBorder(data.border || 0);
  } // setFrame

  /**
   * ★ The pens that have two colours flash (`SCR SET INK` with B ≠ C —
   * the invaders of the game within the game, the flame of room 28): the
   * first colour for `flashing[0]` frames of the machine, the second for
   * `flashing[1]` (`SCR SET FLASHING`).
   * @param {number} timestamp - The time of the model's loop, ms.
   * @returns {boolean} Whether the picture has changed.
   */
  flash(timestamp) {
    var first = this.flashing[0]*ScreenLayout.FRAME_US/1000;
    var period = first+this.flashing[1]*ScreenLayout.FRAME_US/1000;
    var second = period > 0 && (timestamp%period) >= first;
    if (second === this.second) {
      return false;
    }
    this.second = second;
    if (!this.inks || !this.inks.some((color, pen) => color !== this.inks2[pen])) {
      return false;
    }
    this.videoRAM.setPens(second ? this.inks2 : this.inks);
    return true;
  } // flash

} // GameAreaEntity
