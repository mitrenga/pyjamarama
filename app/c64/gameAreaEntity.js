const { C64BitmapEntity } = await import('../svision/js/platform/canvas2D/c64/c64BitmapEntity.js?ver='+window.srcVersion);
const { C64Sprites } = await import('../svision/js/platform/canvas2D/c64/c64Sprites.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
// begin code

/**
 * The game's 320x200 picture: the hires bitmap of the Commodore 64 with the
 * hardware sprites over it, panel included.
 *
 * ★ The original draws the rooms and the panel into the bitmap at `$E000`
 * with the colours in the matrix at `$CC00`, and moves Wally and the others
 * as sprites. The worker keeps that memory and the original's code draws
 * into it; every `frame` brings the 16 KB the VIC-II sees and the chip's
 * registers, and this entity shows them. The bitmap, the sprites and the
 * off-screen cache are svision's {@link C64BitmapEntity} and
 * {@link C64Sprites}.
 */
export class GameAreaEntity extends C64BitmapEntity {

  constructor(parentEntity, x, y) {
    super(parentEntity, x, y, ScreenLayout.WIDTH, ScreenLayout.HEIGHT);
    this.id = 'GameAreaEntity';

    // the sprites come with the first frame that has the registers
    this.frameSprites = null;
  } // constructor

  /**
   * A frame of the worker: the bank of the VIC-II and its registers.
   * @param {Object} data - The `frame` message (WORKER-PROTOCOL.md).
   */
  setFrame(data) {
    var bank = data.bank;
    if (!bank) {
      return;
    }
    this.bitmapRAM.setMemory(
      bank.subarray(ScreenLayout.BITMAP, ScreenLayout.BITMAP+ScreenLayout.BITMAP_SIZE),
      bank.subarray(ScreenLayout.MATRIX, ScreenLayout.MATRIX+ScreenLayout.MATRIX_SIZE));
    this.bitmapRAM.setBorder(data.border || 0);
    if (data.vic) {
      // $D011 bit 4: the display switched off shows the border colour
      this.bitmapRAM.setDisplay((data.vic[0x11] & 0x10) != 0);
      if (this.frameSprites === null) {
        this.frameSprites = new C64Sprites(bank);
        this.setSprites(this.frameSprites);
      }
      this.frameSprites.setMemory(bank);
      this.frameSprites.setRegisters(data.vic);
      this.frameSprites.setPointers(bank.subarray(ScreenLayout.POINTERS, ScreenLayout.POINTERS+8));
    }
  } // setFrame

} // GameAreaEntity
