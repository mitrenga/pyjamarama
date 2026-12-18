// begin code

/**
 * The sound of the original **outside its game**: what it writes to port
 * `$FE` and when, in T states of its Z80.
 *
 * - ★ **the title tune** `$F678`, played on the title screen until a key
 *   comes: 90 notes of two bytes — the length and the tone — over a table
 *   of 17 tones (`$F7AD`, four bytes a tone: the half-period as a count of
 *   the waiting loop `$F6CD`, and how many waves a unit of length is).
 *   Tone 0 is a rest of `$0BB8` rounds of the loop. ★ The speaker goes
 *   with a white border (`$17`, `$07`).
 * - ★ **the beep** `$B499` of the original's menu and of its definition of
 *   keys: 50 waves, `$00` and `$10`.
 *
 * It is a free rewrite of those routines with the T states of their
 * instructions counted: tools/matchsound.mjs holds every write — its time
 * and its byte — and the length of each against the original's
 * (tools/tracesound.py). The game's own sound — the effects `$AFB5` and
 * the noise `$AFE2` — is made by the worker (gameLogic.js, gameRules.js).
 *
 * The tune plays on the original's title, which START GAME of the remake's
 * menu shows (mainModel.js; the operator, 2026-12-14), and its first phrase
 * is the sample of the SOUNDS dialog. The remake's menu itself is silent
 * (R-024); the beep is not played anywhere.
 *
 * The time of a write is the T state its `OUT ($FE),A` starts at. Free of
 * the DOM (R-001): the tools run this very file.
 */
export class TitleTune {

  /** 3.5 MHz, the clock of the 48K's Z80 */
  static get CLOCK() { return 3500000; }

  /**
   * @param {Object} data - `tune` of the parsed data/zx/sound.json (tools/dumpsound.py).
   */
  constructor(data) {
    this.notes = TitleTune.bytes(data.notes.bytes);
    this.count = data.notes.count;
    this.table = TitleTune.bytes(data.table.bytes);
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

  /**
   * ★ `$F6CD`: the waiting loop over BC (and a look at the keyboard, with
   * no key down).
   * @param {number} bc - The count; 0 is 65 536.
   * @returns {number} T states, the `CALL` not included.
   */
  static wait(bc) {
    // PUSH AF / PUSH BC / the loop (26 T a round, 21 the last) / IN / OR /
    // INC A / JR Z / POP BC / POP AF / RET
    return 22+((bc || 0x10000)-1)*26+21+34+30;
  } // wait

  /**
   * ★ `$F678`: the tune, from its first instruction to its return.
   * @param {number} [notes] - How many notes of it; all of them without.
   * @returns {Object} `{writes: [t, value, …], length}` in T states.
   */
  tune(notes) {
    var count = notes === undefined ? this.count : Math.min(notes, this.count);
    var writes = [];
    // DI / LD HL,$F6F7 / LD ($F6CA),HL / XOR A / LD ($F6CC),A
    var t = 47;
    for (var n = 0; n < count; n++) {
      var length = this.notes[2*n];
      var at = 4*this.notes[2*n+1];
      var half = this.table[at] | this.table[at+1] << 8;
      var waves = (length*(this.table[at+2] | this.table[at+3] << 8)) & 0xFFFF;
      // $F683-$F6AC: the note and its tone out of the table
      t += 39+166;
      // $F6AF: ADD HL,DE / DEC A / JR NZ — the waves of the note
      t += length*27-5;
      // EX DE,HL / LD A,B / OR C / JR NZ
      if (half === 0) {
        // LD BC,$0BB8 / CALL $F6CD / JR $F683
        t += 19+10+17+TitleTune.wait(0x0BB8)+12;
        continue;
      }
      t += 24+17;
      // ★ `$F6E3`: a wave — `$17`, the wait, `$07`, the wait
      var wait = 17+TitleTune.wait(half);
      var wave = waves || 0x10000;
      for (var w = 0; w < wave; w++) {
        t += 7;
        writes.push(t, 0x17);
        t += 11+wait+7;
        writes.push(t, 0x07);
        // OUT / CALL $F6CD / DEC DE / LD A,D / OR E / JR NZ
        t += 11+wait+14+(w < wave-1 ? 12 : 7);
      }
      // RET / LD A,($F6CC) / OR A / RET NZ / JR $F683
      t += 10+13+4+5+12;
    }
    if (count === this.count) {
      // $F683: the length 0 — LD A,$01 / LD ($F80D),A / XOR A / LD ($F6CC),A / RET
      t += 34+47;
    }
    return {writes: writes, length: t};
  } // tune

  /**
   * ★ `$B499`: the beep.
   * @returns {Object} `{writes: [t, value, …], length}` in T states.
   */
  static beep() {
    var writes = [];
    // PUSH AF / PUSH HL / PUSH BC / PUSH DE / LD B,$C8 / LD C,$32
    var t = 58;
    var wait = 199*13+8;
    for (var c = 0x32; c > 0; c--) {
      t += 7;
      writes.push(t, 0x00);
      // OUT / PUSH BC / DJNZ / POP BC / LD A,$10
      t += 39+wait;
      writes.push(t, 0x10);
      // OUT / PUSH BC / DJNZ / POP BC / DEC C / JR NZ
      t += 36+wait+(c > 1 ? 12 : 7);
    }
    // POP DE / POP BC / POP HL / POP AF / RET
    return {writes: writes, length: t+50};
  } // beep

  /**
   * The writes of a routine as svision's pulse handlers play them:
   * `{fragments, pulses, volume}` — the lengths between the changes of the
   * speaker in samples, converted cumulatively so that the rounding does
   * not drift. The handlers start with the speaker on, so the sound starts
   * at the first write that turns it on.
   * @param {Object} run - `{writes, length}`.
   * @param {number} sampleRate - The audio context's rate.
   * @param {number} volume - 0 to 1.
   * @returns {Object|boolean} The pulse data, or false with nothing to play.
   */
  static audioData(run, sampleRate, volume) {
    var edges = [];
    var level = 0;
    for (var i = 0; i < run.writes.length; i += 2) {
      var next = run.writes[i+1] & 0x10;
      if (next !== level) {
        if (edges.length === 0 && next === 0) {
          continue;
        }
        edges.push(run.writes[i]);
        level = next;
      }
    }
    if (edges.length < 2) {
      return false;
    }
    if (level !== 0) {
      edges.push(run.length);
    }
    var fragments = [], index = new Map(), pulses = [];
    var written = 0;
    for (var edge = 1; edge < edges.length; edge++) {
      var target = Math.round((edges[edge]-edges[0])*sampleRate/TitleTune.CLOCK);
      var samples = Math.max(1, target-written);
      written += samples;
      if (!index.has(samples)) {
        index.set(samples, fragments.length);
        fragments.push(samples);
      }
      pulses.push(index.get(samples));
    }
    return {fragments: fragments, pulses: pulses, volume: volume};
  } // audioData

} // TitleTune

export default TitleTune;
