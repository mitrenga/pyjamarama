// begin code

/**
 * The music of the original's C64 version: what it writes to the SID and
 * when, in cycles of its 6510.
 *
 * ★ The original plays **on its title screen and through its demo** only:
 * the interrupt of timer A of CIA 1 (`$0AB4`, every 16 422 cycles —
 * 59.995 Hz, the KERNAL's latch `$4025` and one cycle more) is the player,
 * and the game stops the timer before it starts (`$4AD8`). Three voices,
 * each with a list of pairs of bytes of its own — a note and its length in
 * interrupts (`$0BC8`, `$0BE9`, `$0CCA`); the note is an index into the
 * table of frequencies (`$0B82` the low bytes, `$0BA5` the high ones; note
 * 0 has the frequency 0, a rest). `$FF` in the place of a note starts the
 * list again, `$FE` would write the byte after it to the voice's control
 * register (★ no list of the game has one). The start `$0A6F` clears the
 * chip's 25 registers and sets the volume 15, a sawtooth for voice 2 and
 * triangles for the voices 1 and 3 with the gates up, and one envelope for
 * all (`$11`, `$FF`): the gates never come down, a note is a change of
 * frequency. ★ No filter. The tune is 1 760 interrupts long (29.3 s; voice
 * 1 goes round eleven times in it).
 *
 * It is a free rewrite of the two routines with the cycles of their
 * instructions counted: tools/c64/matchsound.mjs holds every write — its
 * time, its register and its byte — and the length of every call against
 * the original's (tools/c64/tracesound.py; the bytes also against VICE).
 * The game's own sound — the effects its main loop writes — is made by the
 * worker (gameLogic.js, gameRules.js).
 *
 * ? The remake's menu is silent (R-024) and the original's title is not
 * shown; the tune is here for the sample of the SOUNDS dialog (its
 * beginning) and for whatever the operator decides about it.
 *
 * The time of a write is the cycle its `STA` ends at; an interrupt's time
 * starts with the seven cycles the processor takes to get to the handler.
 * ★ On the machine the VIC-II takes cycles of the processor away, so a
 * write may come up to 43 cycles later than here. Free of the DOM (R-001):
 * the tools run this very file.
 */
export class TitleTune {

  /** 985 248 Hz, the clock of the PAL machine's 6510 */
  static get CLOCK() { return 985248; }

  /**
   * @param {Object} data - `tune` of the parsed data/c64/sound.json (tools/c64/dumpsound.py).
   */
  constructor(data) {
    // cycles between two interrupts
    this.period = data.period;
    // the table of frequencies: the low bytes, then the high ones
    this.notes = data.frequencies.count;
    this.frequencies = TitleTune.bytes(data.frequencies.bytes);
    // the three lists, with their addresses (the cycles of an indexed read
    // depend on them)
    this.tracks = data.tracks.map((track) => {
      var address = TitleTune.MEMORY[track.key];
      if (address === undefined) {
        throw new Error('TitleTune: no place in the memory for the key '+track.key);
      }
      return {address: address, bytes: TitleTune.bytes(track.bytes)};
    });
    this.reset();
  } // constructor

  /** base64 → bytes */
  static bytes(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } // bytes

  /** ★ `$0A8D`-`$0A9B`: the player's state — the places in the lists `$48`, `$4A`, `$4C` and the counters `$45`-`$47`. */
  reset() {
    this.index = [0, 0, 0];
    this.counter = [1, 1, 1];
  } // reset

  /**
   * ★ `$0A6F`: the chip cleared and set for the tune, from the routine's
   * first instruction to its return. The player's state is set too.
   * @returns {Object} `{writes: [cycle, register, value, …], length}`.
   */
  init() {
    this.reset();
    return TitleTune.start();
  } // init

  /**
   * ★ The writes of `$0A6F` — what the chip is when the title is over and
   * a game starts: the volume 15 above all, which the game never writes.
   * @returns {Object} `{writes: [cycle, register, value, …], length}`.
   */
  static start() {
    var writes = [];
    // LDX #$00 / LDA #$00
    var t = 4;
    for (var x = 0; x < 0x19; x++) {
      // STA $D400,X / INX / CPX #$19 / BNE
      t += 5;
      writes.push(t, x, 0x00);
      t += x < 0x18 ? 7 : 6;
    }
    var write = function(cycles, register, value) {
      t += cycles;
      writes.push(t, register, value);
    };
    // LDA # / STA: a sawtooth for voice 2, triangles for 1 and 3, the volume
    write(6, 0x0B, 0x21);
    write(6, 0x04, 0x11);
    write(4, 0x12, 0x11);
    write(6, 0x18, 0x0F);
    // the state `$48`, `$4A`, `$4C` and `$45`-`$47`
    t += 22;
    write(6, 0x05, 0x11);
    write(4, 0x0C, 0x11);
    write(4, 0x13, 0x11);
    write(6, 0x06, 0xFF);
    write(4, 0x0D, 0xFF);
    write(4, 0x14, 0xFF);
    // RTS
    return {writes: writes, length: t+6};
  } // start

  /**
   * ★ `$0AB4`: one interrupt — every voice whose note has run out takes
   * the next one of its list.
   * @returns {Object} `{writes: [cycle, register, value, …], length}` from
   *          the interrupt's first cycle to the end of its `RTI`.
   */
  irq() {
    var writes = [];
    // the interrupt / STA $50 / STX $4E / STY $4F / LDA $DC0D
    var t = 20;
    for (var voice = 0; voice < 3; voice++) {
      var track = this.tracks[voice];
      var bytes = track.bytes;
      var base = track.address & 0xFF;
      var register = 7*voice;
      // LDA list,X: a cycle more across a page
      var read = function(x) {
        return base+x > 0xFF ? 5 : 4;
      };
      // DEC counter / BNE
      this.counter[voice] = (this.counter[voice]-1) & 0xFF;
      if (this.counter[voice] !== 0) {
        t += 8;
        continue;
      }
      t += 7;
      var x, note;
      while (true) {
        // LDX index / LDA list,X / CMP #$FE / BNE
        x = this.index[voice];
        note = bytes[x];
        t += 3+read(x)+2;
        if (note !== 0xFE) {
          t += 3;
          break;
        }
        // INX / LDA list,X / STA control / INC / INC / JMP
        t += 2+2+read(x+1)+4;
        writes.push(t, register+4, bytes[x+1]);
        this.index[voice] = (x+2) & 0xFF;
        t += 13;
      }
      // CMP #$FF / BNE
      if (note === 0xFF) {
        // LDX #$00 / STX index / LDA list,X
        this.index[voice] = 0;
        note = bytes[0];
        t += 4+2+3+4;
      } else {
        t += 5;
      }
      // INC / INC / TAX / LDA low,X / STA / LDA high,X / STA
      this.index[voice] = (this.index[voice]+2) & 0xFF;
      t += 12+4+4;
      writes.push(t, register, this.frequencies[note]);
      t += 4+4;
      writes.push(t, register+1, this.frequencies[this.notes+note]);
      // LDX index / DEX / LDA list,X / STA counter
      x = (this.index[voice]-1) & 0xFF;
      this.counter[voice] = bytes[x];
      t += 3+2+read(x)+3;
    }
    // LDA $50 / LDY $4F / LDX $4E / CLI / RTI
    return {writes: writes, length: t+17};
  } // irq

  /**
   * The tune from its start as svision's `ChipStream` plays a script: a
   * frame an interrupt, its writes `[cycle, register, value]`; the first
   * frame starts with the writes of `$0A6F`.
   * @param {number} interrupts - How many interrupts of it.
   * @param {boolean} [end] - Add a frame that takes the three gates down
   *        and the volume to nought (the sample of a dialog has to end).
   * @returns {Array} The frames.
   */
  script(interrupts, end) {
    var frames = [];
    var start = this.init();
    for (var n = 0; n < interrupts; n++) {
      var frame = [];
      var i;
      if (n === 0) {
        // the original starts the timer after `$0A6F`: the first interrupt
        // comes a period after it
        for (i = 0; i < start.writes.length; i += 3) {
          frame.push([start.writes[i], start.writes[i+1], start.writes[i+2]]);
        }
        frames.push(frame);
        frame = [];
      }
      var irq = this.irq();
      for (i = 0; i < irq.writes.length; i += 3) {
        frame.push([irq.writes[i], irq.writes[i+1], irq.writes[i+2]]);
      }
      frames.push(frame);
    }
    if (end) {
      frames.push([[0, 0x04, 0x00], [0, 0x0B, 0x00], [0, 0x12, 0x00], [0, 0x18, 0x00]]);
    }
    return frames;
  } // script

} // TitleTune

/**
 * Where the three lists of data/c64/sound.json live in the original's
 * memory: the key of a list and its address (tools/c64/dumpsound.py holds
 * the keys against this table).
 */
TitleTune.MEMORY = {
  // data/c64/sound.json (tools/c64/dumpsound.py)
  tuneTrack1: 0x0BC8,
  tuneTrack2: 0x0BE9,
  tuneTrack3: 0x0CCA,
};
