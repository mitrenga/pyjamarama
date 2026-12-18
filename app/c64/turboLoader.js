// begin code

/**
 * The tape's own loader of the Commodore 64 original, cycle by cycle.
 *
 * ★ The tape (sources/docs/c64/tape_layout.md) is one short file the KERNAL
 * loads — `10 SYS2061` and 188 bytes of machine code at `$080D` — and one
 * long block that code reads itself. The loader turns the screen off
 * (`$D011` bit 4), stops the timer of CIA 1 and then only polls the flag of
 * the cassette line (`$DC0D` bit 4) in three loops, counting their turns in
 * Y to measure every pulse:
 *
 * - `$082E` **the pilot**: 240 pulses in a row, each at least 131 turns of
 *   11 cycles long; a shorter one starts the count again
 * - `$0847` **the end of the pilot**: the first pulse shorter than 68 turns
 *   of 13 cycles
 * - `$085A` **the data**: a pulse a bit, 46 turns of 13 cycles or more is a
 *   one, the low bit first; a byte goes to `($FD)` from `$09D4` to `$AAFF`
 * - `$0885` the sum of all the bytes has to be nought; then `JMP $09F7`
 *
 * ★ **On every pulse the loader does `INC $D020`**: with the screen off the
 * whole picture is stripes of the sixteen colours, a stripe a pulse — 13
 * lines of the raster for a long pulse, a little over 7 for a short one.
 * `writes` are those writes with the cycle they are done by (the last
 * cycle of the instruction is over); the model draws
 * the picture out of them.
 *
 * A pulse that does not come before Y runs over ends the load (`$08AC`:
 * the loader clears what it read and resets the machine).
 *
 * The cycles are those of the instructions of the 6510; the numbers the
 * loops compare with are the operands of the original's code
 * (data/c64/tape.json `loader`). tools/c64/matchtape.mjs holds every write
 * and every byte against the original's loader run in a simulator over the
 * whole tape. ? The flag is read when `LDA $DC0D` starts, as the simulator
 * does it; the machine reads it three cycles later.
 */
export class TurboLoader {

  /**
   * @param {Object} params - data/c64/tape.json `loader`.
   */
  constructor(params) {
    this.params = params;
    this.reset(0);
  } // constructor

  /**
   * The loader starts (`$080D`).
   * @param {number} cycle - The cycle it starts in.
   */
  reset(cycle) {
    var p = this.params;
    // 'pilot', 'sync', 'data', then 'done' or 'failed'
    this.phase = 'pilot';
    // ★ `$080D`-`$082D`: 42 cycles; the screen is off after the twelfth
    this.screenOffCycle = cycle+12;
    // `$082E`: LDA #, STA $FB; `$0832`: LDY #; `$0834`: INY
    this.count = p.pilot;
    this.y = (p.pilotY0+1) & 0xFF;
    // the cycle the next `LDA $DC0D` starts in
    this.pollAt = cycle+42+5+2+2;
    // the last poll that found the flag set
    this.lastPoll = -1;
    this.bits = 0;
    this.shift = 0;
    this.stored = 0;
    this.bytes = new Uint8Array(p.end-p.start);
    // ★ `$D020`: the KERNAL leaves it light blue
    this.border = p.border;
    // the writes to `$D020` not yet taken: {cycle, color}
    this.writes = [];
    this.pulses = 0;
    // the cycle the loader ended in, the phase says how
    this.endCycle = false;
    this.sumOk = false;
  } // reset

  /** `INC $D020` starting in the cycle: its write is done six cycles later */
  incBorder(cycle) {
    this.border = (this.border+1) & 0xFF;
    this.writes.push({cycle: cycle+6, color: this.border & 0x0F});
    this.pulses++;
  } // incBorder

  /**
   * An edge of the tape: the flag of `$DC0D` is set in the cycle. The
   * loader runs until it polls for the next one.
   * @param {number} cycle - The cycle of the edge.
   */
  edge(cycle) {
    if (this.phase == 'done' || this.phase == 'failed') {
      return;
    }
    if (cycle <= this.lastPoll) {
      // the flag was still set when it was read: one read takes both edges
      return;
    }
    var p = this.params;
    var turn = this.phase == 'pilot' ? 11 : 13;
    // the polls that find nothing
    var misses = cycle > this.pollAt ? Math.ceil((cycle-this.pollAt)/turn) : 0;
    if (this.phase != 'pilot' && this.y+misses > 0xFF) {
      // ★ INY, BEQ `$08AC`: Y ran over. The BEQ is taken two cycles after
      // the INY that made Y nought
      this.fail(this.pollAt+(0x100-this.y)*turn-2+3);
      return;
    }
    this.y = (this.y+misses) & 0xFF;
    var at = this.pollAt+misses*turn;
    this.lastPoll = at;
    // LDA abs, AND #, BEQ not taken
    at += 8;

    switch (this.phase) {

      case 'pilot':
        this.incBorder(at);
        // INC abs, CPY #, BCC
        at += 8;
        if (this.y < p.pilotY) {
          // too short: `$082E` LDA #, STA $FB, LDY #, INY
          this.count = p.pilot;
          at += 3+5+2+2;
        } else {
          // DEC $FB, BNE
          this.count--;
          at += 2+5;
          if (this.count != 0) {
            // `$0832` LDY #, INY
            at += 3+2+2;
          } else {
            // `$0847` LDY #, INY, BEQ
            this.phase = 'sync';
            this.syncCycle = at+2;
            this.y = (p.syncY0+1) & 0xFF;
            this.pollAt = at+2+2+2+2;
            return;
          }
        }
        this.y = (p.pilotY0+1) & 0xFF;
        this.pollAt = at;
        return;

      case 'sync':
        this.incBorder(at);
        // INC abs, CPY #, BCS
        at += 8;
        if (this.y >= p.syncY) {
          // still the pilot: `$0847` LDY #, INY, BEQ
          this.y = (p.syncY0+1) & 0xFF;
          this.pollAt = at+3+2+2+2;
          return;
        }
        // `$085A` LDA #8, STA $FB, `$085E` LDY #, INY, BEQ
        this.phase = 'data';
        this.dataCycle = at+2;
        this.bits = p.bits;
        this.y = (p.bitY0+1) & 0xFF;
        this.pollAt = at+2+5+2+2+2;
        return;

      case 'data':
        // CPY #, ROR $02
        this.shift = (this.shift >> 1) | (this.y >= p.bitY ? 0x80 : 0);
        at += 7;
        this.incBorder(at);
        // INC abs, DEC $FB, BNE
        this.bits--;
        at += 6+5;
        if (this.bits != 0) {
          // `$085E` LDY #, INY, BEQ
          this.y = (p.bitY0+1) & 0xFF;
          this.pollAt = at+3+2+2+2;
          return;
        }
        // LDA $02, STA ($FD,X), INC $FD, BNE (INC $FE), LDA $FE, CMP #, BNE
        this.bytes[this.stored] = this.shift;
        var address = p.start+this.stored;
        this.stored++;
        at += 2+3+6+5+(((address+1) & 0xFF) == 0 ? 2+5 : 3)+3+2;
        if (this.stored < this.bytes.length) {
          // `$085A` LDA #8, STA $FB, LDY #, INY, BEQ
          this.bits = p.bits;
          this.y = (p.bitY0+1) & 0xFF;
          this.pollAt = at+3+5+2+2+2;
          return;
        }
        this.sum(at+2);
        return;
    }
  } // edge

  /**
   * ★ `$0885`: the ROM out, the sum of all the bytes, and the jump into
   * the program when it is nought.
   * @param {number} cycle - The cycle `$0885` starts in.
   */
  sum(cycle) {
    var p = this.params;
    this.sumCycle = cycle;
    // LDA $01, AND #, STA $01, LDA #, STA $FD, LDA #, STA $FE, LDX #, TXA
    var at = cycle+3+2+3+2+3+2+3+2+2;
    var total = 0;
    for (var i = 0; i < this.bytes.length; i++) {
      total = (total+this.bytes[i]) & 0xFF;
      // CLC, ADC ($FD,X), INC $FD, BNE; at the end of a page INC $FE,
      // LDY $FE, CPY #, BNE
      at += 2+6+5;
      if (((p.start+i+1) & 0xFF) == 0) {
        at += 2+5+3+2+(i+1 < this.bytes.length ? 3 : 2);
      } else {
        at += 3;
      }
    }
    // CMP #0, BNE
    this.sumOk = total == 0;
    if (!this.sumOk) {
      this.fail(at+2+3);
      return;
    }
    this.phase = 'done';
    // JMP `$09F7`
    this.endCycle = at+2+2+3;
  } // sum

  /**
   * ★ `$08AC`: the load failed.
   * @param {number} cycle - The cycle `$08AC` starts in.
   */
  fail(cycle) {
    this.phase = 'failed';
    this.endCycle = cycle;
  } // fail

  /**
   * No more edges come: the loader waits until Y runs over.
   */
  endOfTape() {
    if (this.phase == 'sync' || this.phase == 'data') {
      this.fail(this.pollAt+(0x100-this.y)*13-2+3);
    }
  } // endOfTape

  /**
   * @returns {Object[]} The writes to `$D020` since the last call.
   */
  takeWrites() {
    var writes = this.writes;
    this.writes = [];
    return writes;
  } // takeWrites

} // TurboLoader
