const { CPCSoundManager } = await import('../svision/js/platform/canvas2D/cpc/cpcSoundManager.js?ver='+window.srcVersion);
// begin code

/**
 * The music of the original's CPC version: its player over its memory, and
 * the firmware under it.
 *
 * ★ The original plays **on its title screen and through its demo**. The
 * program does not touch the AY-3-8912: its start (`$20C7`) gives the
 * firmware thirteen amplitude envelopes and ten tone envelopes, the title
 * (`$A465`) hangs the player `$A49C` on the firmware's ticker — once a
 * frame, 50.08 times a second — and the player only calls `SOUND QUEUE`.
 * Three channels, each with a list of pairs of bytes of its own — a note
 * and its length in frames (`$A563`, `$A584`, `$A665`; `$FF` starts the
 * list again); the note is an index into the table of tone periods
 * (`$A6E2`, note 0 is a rest). A note is a block of nine bytes with the
 * period written in (`$A741`, `$A74A`, `$A753`: flush the channel, tone
 * envelope 9 — a hundred steps of nothing a hundredth each, so the firmware
 * writes the period again and again — and for channel A amplitude envelope
 * 12, a slow fall); a rest is a block of silence (`$A75C`, `$A765`,
 * `$A76E`). The chip is driven by the firmware's sound manager — svision's
 * {@link CPCSoundManager}, the ROM's routines one by one.
 *
 * ★ The tune is 1 760 frames long (35.1 s; channel A goes round eleven
 * times in it). A key on the title takes the ticker off and queues the
 * three rests (`$3588`).
 *
 * The player's state is in the original's memory at the original's
 * addresses (`$A862`–`$A86A`), the segments of data/cpc/sound.json
 * (tools/cpc/dumpsound.py) around it. tools/cpc/matchsound.mjs holds every
 * call of `SOUND QUEUE` with its nine bytes and every write to the chip, in
 * their order, against the original's (tools/cpc/tracesound.py).
 *
 * ★ **The game's sounds** (CPC-M6) go the same way without the player:
 * twelve blocks at `$A7F5`–`$A860`, eleven of which the game's code gives
 * to `SOUND QUEUE` (the worker says which, {@link TitleTune#queueBlock}),
 * over the same envelopes — so this class is the firmware's sound for the game too
 * ({@link TitleTune#startGame}).
 *
 * Time here is the machine's interrupt, 300 a second: {@link TitleTune#frame}
 * is three of them — a tick of the firmware's sound, a hundredth of a
 * second — and every other frame starts with the ticker. Free of the DOM
 * (R-001): the tools run this very file.
 */
export class TitleTune {

  /** ★ the clock of the AY-3-8912 on the CPC, in Hz */
  static get CLOCK() { return 1000000; }
  /** a frame of {@link TitleTune#frame} in microseconds: half a frame of the screen (312 lines of 64 µs) */
  static get FRAME_US() { return 9984; }
  /** ★ frames of {@link TitleTune#frame} the tune takes to come round: 1 760 calls of the ticker */
  static get ROUND_FRAMES() { return 3520; }

  /**
   * @param {Object} data - The parsed data/cpc/sound.json (tools/cpc/dumpsound.py).
   */
  constructor(data) {
    /** the 64 KB of the machine with the program's sound data */
    this.memory = new Uint8Array(0x10000);
    this.image = new Uint8Array(0x10000);
    for (var s = 0; s < data.segments.length; s++) {
      var binary = atob(data.segments[s].bytes);
      var address = TitleTune.MEMORY[data.segments[s].key];
      if (address === undefined) {
        throw new Error('TitleTune: no place in the memory for the key '+data.segments[s].key);
      }
      for (var i = 0; i < binary.length; i++) {
        this.image[address+i] = binary.charCodeAt(i);
      }
    }
    /** what the firmware has written to the chip since the last {@link TitleTune#frame}: `[register, value]` */
    this.writes = [];
    /** tools: every event in its order — `['t']`, `['s']`, `['q', address, bytes]`, `['w', register, value]` */
    this.log = null;
    /** the firmware's sound manager */
    this.sound = new CPCSoundManager((register, value) => {
      this.writes.push([register, value]);
      if (this.log) {
        this.log.push(['w', register, value]);
      }
    });
    this.sound.onEvent = () => {
      if (this.log) {
        this.log.push(['s']);
      }
    };
    this.reset();
  } // constructor

  /**
   * The machine as the title finds it and the tune from its start: the
   * firmware's sound reset, the program's envelopes (`$20C7`), the player
   * on the ticker (`$A465`).
   */
  reset() {
    this.memory.set(this.image);
    this.sound.reset();
    this.writes.length = 0;
    this.envelopes20C7();
    this.startA465();
    /** frames run since the tune's start */
    this.frames = 0;
  } // reset

  /** @returns {number} A 16-bit word of the memory. */
  word(address) {
    return this.memory[address] | this.memory[address+1] << 8;
  } // word

  /**
   * ★ `$20C7`: the list `$2080` — a number and an address of sixteen
   * bytes, `$FF` the end — first of amplitude envelopes, then of tone
   * envelopes.
   */
  envelopes20C7() {
    var memory = this.memory;
    var hl = 0x2080;
    for (var kind = 0; kind < 2; kind++) {
      while (memory[hl] != 0xFF) {
        var de = this.word(hl+1);
        var bytes = memory.subarray(de, de+16);
        if (kind == 0) {
          this.sound.amplEnvelope(memory[hl], bytes);
        } else {
          this.sound.toneEnvelope(memory[hl], bytes);
        }
        hl += 3;
      }
      hl++;
    }
  } // envelopes20C7

  /** ★ `$A465`: the three lists from their starts, a note due at once, the player on the ticker */
  startA465() {
    var memory = this.memory;
    memory[0xA862] = 0x63; memory[0xA863] = 0xA5;
    memory[0xA864] = 0x84; memory[0xA865] = 0xA5;
    memory[0xA866] = 0x65; memory[0xA867] = 0xA6;
    memory[0xA868] = 1;
    memory[0xA869] = 1;
    memory[0xA86A] = 1;
    /** KL ADD TICKER: the player runs */
    this.ticker = true;
  } // startA465

  /**
   * SOUND QUEUE with the block at `hl`.
   * @returns {boolean} The firmware's answer: false when the queue is full.
   */
  queue(hl) {
    if (this.log) {
      this.log.push(['q', hl, Array.from(this.memory.subarray(hl, hl+9))]);
    }
    return this.sound.queue(this.memory.subarray(hl, hl+9));
  } // queue

  /**
   * ★ `$A49C`: the ticker's routine, once a frame of the screen — every
   * channel whose note has run out takes the next one of its list.
   */
  tickerA49C() {
    if (this.log) {
      this.log.push(['t']);
    }
    this.channelA4A2(0xA868, 0xA862, 0xA563, 0xA741, 0xA75C);
    this.channelA4A2(0xA869, 0xA864, 0xA584, 0xA74A, 0xA765);
    this.channelA4A2(0xA86A, 0xA866, 0xA665, 0xA753, 0xA76E);
  } // tickerA49C

  /**
   * ★ `$A4A2`, `$A4E0`, `$A51E`: a channel of the player.
   * @param {number} counter - The address of its counter of frames.
   * @param {number} pointer - The address of its place in its list.
   * @param {number} list - Its list.
   * @param {number} note - Its block of a note.
   * @param {number} rest - Its block of silence.
   */
  channelA4A2(counter, pointer, list, note, rest) {
    var memory = this.memory;
    memory[counter] = (memory[counter]-1) & 0xFF;
    if (memory[counter] != 0) {
      return;
    }
    var hl = this.word(pointer);
    var a = memory[hl];
    if (a == 0xFF) {
      hl = list;
      a = memory[hl];
    }
    hl = (hl+2) & 0xFFFF;
    memory[pointer] = hl & 0xFF;
    memory[pointer+1] = hl >> 8;
    var period = 0xA6E2+2*a;
    if (memory[period] == 0) {
      // ★ a period with a low byte of zero is a rest (note 0)
      this.queue(rest);
    } else {
      memory[note+3] = memory[period];
      memory[note+4] = memory[period+1];
      this.queue(note);
    }
    memory[counter] = memory[(this.word(pointer)-1) & 0xFFFF];
  } // channelA4A2

  /**
   * ★ A sound of the game (CPC-M6): `SOUND QUEUE` with a block of the
   * game's — its nine bytes as the game has them at the call (the finale
   * writes the tone into its block). What the firmware writes to the chip
   * for it comes out of the next {@link TitleTune#frame}.
   * @param {number} address - Where the block is in the original's memory.
   * @param {Array|Uint8Array} bytes - Its nine bytes.
   * @returns {boolean} The firmware's answer: false when the queue is full.
   */
  queueBlock(address, bytes) {
    this.memory.set(bytes, address);
    return this.queue(address);
  } // queueBlock

  /**
   * ★ The firmware as a game finds it: a key on the title has taken the
   * ticker off and queued the three rests (`$3588`), the envelopes of the
   * program's start stay. The game's sounds come by
   * {@link TitleTune#queueBlock}.
   */
  startGame() {
    this.reset();
    this.stop3588();
  } // startGame

  /** ★ `$3588`: a key on the title — the ticker off and three rests */
  stop3588() {
    this.ticker = false;
    this.queue(0xA75C);
    this.queue(0xA765);
    this.queue(0xA76E);
  } // stop3588

  /**
   * A hundredth of a second of the machine: three interrupts. The first
   * is the tick of the firmware's sound and, every other frame, the
   * frame flyback with the ticker after it.
   * @returns {Array} The writes to the chip in their order: `[register, value]`
   *          — those of the calls made since the frame before, then the frame's own.
   */
  frame() {
    for (var i = 0; i < 3; i++) {
      this.sound.interrupt();
      if (i == 0 && (this.frames & 1) == 0 && this.ticker) {
        this.tickerA49C();
      }
    }
    this.frames++;
    var writes = this.writes;
    this.writes = [];
    return writes;
  } // frame

  /**
   * The tune from its start as svision's `ChipStream` plays a script: a
   * frame a hundredth of a second, its writes `[0, register, value]`.
   * @param {number} frames - How many frames of it.
   * @param {boolean} [end] - End with the three rests of `$3588` (the
   *        sample of a dialog has to end).
   * @returns {Array} The frames.
   */
  script(frames, end) {
    this.reset();
    var out = [];
    var add = (writes) => out.push(writes.map((w) => [0, w[0], w[1]]));
    for (var n = 0; n < frames; n++) {
      add(this.frame());
    }
    if (end) {
      this.stop3588();
      add(this.writes);
    }
    return out;
  } // script

} // TitleTune

/**
 * Where the named pieces of data/cpc/sound.json live in the original's
 * memory: the key of a segment and its address (tools/cpc/dumpsound.py
 * holds every key against this table).
 */
TitleTune.MEMORY = {
  // data/cpc/sound.json (tools/cpc/dumpsound.py)
  envelopeList: 0x2080,
  tuneTracks: 0xA563,
  tuneBlocks: 0xA741,
  envelopes: 0xA777,
  gameSoundBlocks: 0xA7F5,
};
