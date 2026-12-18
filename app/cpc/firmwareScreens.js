// begin code

/**
 * What the firmware and the BASIC of the Amstrad CPC 464 put on the screen
 * while the tape of the original loads — before the tape's own loader takes
 * over.
 *
 * ★ The tape begins with a BASIC program `PYJ` the firmware loads at
 * `RUN"`: the machine says `Press PLAY then any key:`, waits for a key,
 * starts the motor and, when it has read the header of the file, says
 * `Loading PYJ block 1`. The program then runs: it sets the border and the
 * pens, clears the screen in mode 1, prints `Loading` in the middle, loads
 * the next file — 256 bytes of machine code, without a message (`!`) —
 * changes to mode 0 and calls the code (data/cpc/tape.json `basic`, the
 * program split into its statements).
 *
 * Everything goes to a CPCVideoRAM as the firmware writes it to the video
 * memory: tools/cpc/matchtape.mjs holds the 16 KB, the mode, the pens and
 * the border after each step against the machine in a simulator
 * (`build/cpc/loading/screens.json`).
 *
 * ? The firmware draws its cursor into the video memory; here the cursor
 * is the video RAM's own (CPCVideoRAM.showCursor) and the entity draws it.
 */
export class FirmwareScreens {

  /**
   * @param {CPCVideoRAM} videoRAM - The screen.
   * @param {Object} font - The firmware's character set (CPCFonts8x8).
   * @param {Object} tape - data/cpc/tape.json.
   */
  constructor(videoRAM, font, tape) {
    this.videoRAM = videoRAM;
    this.font = font;
    this.tape = tape;
  } // constructor

  /**
   * ★ The machine switched on: mode 1, the blue screen, the banner and
   * `Ready` with the cursor under it.
   */
  boot() {
    var firmware = this.tape.firmware;
    var video = this.videoRAM;
    video.setMode(firmware.mode).setBorder(firmware.border);
    for (var pen = 0; pen < firmware.inks.length; pen++) {
      video.setPen(pen, firmware.inks[pen]);
    }
    // ★ the pens 14 and 15 flash between two colours each; the first pair
    var first = firmware.flashing[firmware.flashing.length-1];
    video.setPen(14, first[0]).setPen(15, first[1]);
    video.setTextPens(1, 0).clear(0);
    firmware.banner.forEach((line) => video.print(line+'\n', this.font));
    video.showCursor(true);
  } // boot

  /**
   * A character typed at the BASIC.
   * @param {string} char - The character.
   */
  type(char) {
    this.videoRAM.print(char, this.font);
  } // type

  /**
   * ★ ENTER after `RUN"`: the firmware asks for the recorder's key.
   */
  enter() {
    this.videoRAM.print('\n'+this.tape.firmware.pressPlay+' ', this.font);
  } // enter

  /**
   * ★ A key after the prompt: the cursor goes and the motor starts.
   */
  key() {
    this.videoRAM.showCursor(false);
  } // key

  /**
   * ★ The header of the first file read: its name and the block.
   */
  found() {
    var file = this.tape.file;
    this.videoRAM.print('\n'+this.tape.firmware.loading+file.name+' block '+file.block+'\n', this.font);
  } // found

  /**
   * ★ One statement of the BASIC program `PYJ`. `MEMORY`, `LOAD` and `CALL`
   * show nothing: the caller does the waiting and the loader.
   * @param {Array} statement - `[name, parameters…]` of data/cpc/tape.json `basic`.
   */
  statement(statement) {
    var video = this.videoRAM;
    switch (statement[0]) {
      case 'PEN':
        video.setTextPens(statement[1], video.textPaper);
        break;
      case 'BORDER':
        video.setBorder(statement[1]);
        break;
      case 'INK':
        video.setPen(statement[1], statement[2]);
        break;
      case 'MODE':
        video.setMode(statement[1]).clear(0);
        break;
      case 'LOCATE':
        video.locate(statement[1]-1, statement[2]-1);
        break;
      case 'PRINT':
        video.print(statement[1]+'\n', this.font);
        break;
    }
  } // statement

} // FirmwareScreens
