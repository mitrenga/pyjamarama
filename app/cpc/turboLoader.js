// begin code

/**
 * The tape's own loader of the Amstrad CPC original, microsecond by
 * microsecond.
 *
 * ★ The tape (sources/docs/cpc/tape_layout.md) is two files for the
 * firmware — the BASIC `PYJ` and 256 bytes of machine code — and two blocks
 * that code reads itself. The code moves to `$1000` and is the loader of
 * the Spectrum ROM rewritten for this machine: it reads the cassette line
 * (bit 7 of port B of the 8255) in one loop, counting its turns in B to
 * measure the pulses:
 *
 * - `$103B` waits for an edge, lets the tape settle for a second (`$1040`)
 *   and wants two more edges
 * - `$104F` **the pilot**: 256 pairs of edges in a row, each pair long
 *   enough (B over `$C6` from `$9C`); anything else starts again at `$103B`
 * - `$105E` **the end of the pilot**: the first short pulse (B under `$D4`
 *   from `$C9`) and the one after it
 * - `$10AD` **the data**: two edges a bit, a one when B went over `$CD`
 *   from `$B0`, the high bit first. ★ The first byte — the flag — is read
 *   and thrown away; the bytes after it go to `(IX)` from `$2000`, and the
 *   last byte read is not stored
 * - `$10C6` the plain sum of all the bytes but the last has to be the last;
 *   the motor goes off and `JP $2000`
 *
 * ★ **The loader shows and plays nothing**: no stripes in the border, no
 * sound — the picture stays as it is while the tape runs. And it reports no
 * error: with a wrong sum, or when an edge does not come before B runs
 * over, it stops the motor and jumps to `$2000` all the same (`$10EC`).
 *
 * The time is the machine's: every instruction of the Z80 takes a whole
 * number of microseconds on the CPC. The tape comes as the widths of its
 * pulses in 1/7 µs (the T-states of the tape file, doubled) and runs while
 * the motor is on. The numbers the loops compare with are the operands of
 * the original's code (data/cpc/tape.json `loader`).
 * tools/cpc/matchtape.mjs holds every byte stored and its microsecond
 * against the original's loader run in a simulator over the whole tape.
 * ? The line is read in the microsecond `IN A,(C)` starts in, as the
 * simulator does it; the machine reads it less than three later.
 */
export class TurboLoader {

  /**
   * @param {Object} params - data/cpc/tape.json `loader` (or `program`).
   * @param {Function} tape - Called for the width of the tape's next pulse,
   *        in 1/7 µs; Infinity when the tape is over.
   */
  constructor(params, tape) {
    this.params = params;
    this.tape = tape;
    this.reset(0);
  } // constructor

  /**
   * The loader starts (`$100E`).
   * @param {number} level - The level of the cassette line then, 0 or 1.
   */
  reset(level) {
    var p = this.params;
    // the microseconds since `$100E`
    this.us = 0;
    // 'search', 'pilot', 'sync', 'data', 'sum', then 'done' or 'failed'
    this.phase = 'search';
    this.b = 0;
    this.level = level;
    // the time of the tape's next edge in 1/7 µs, once the motor runs
    this.nextEdge = Infinity;
    this.motor = false;
    this.motorUs = false;
    this.bytes = new Uint8Array(p.count);
    this.storeUs = new Float64Array(p.count);
    this.stored = 0;
    // when each phase was first reached: pilot, sync, data, sum, failed
    this.marks = {};
    // the time the loader got to `$2000`, the phase says how
    this.endUs = false;
    this.sumOk = false;
    this.process = this.main();
  } // reset

  /**
   * Runs the loader up to a time.
   * @param {number} us - Microseconds since `$100E`.
   */
  run(us) {
    while (this.endUs === false && this.us < us) {
      this.process.next();
    }
  } // run

  /** Runs the loader to its end. */
  finish() {
    while (this.endUs === false) {
      this.process.next();
    }
  } // finish

  mark(name) {
    if (!(name in this.marks)) {
      this.marks[name] = this.us;
    }
  } // mark

  /**
   * The level of the cassette line at a time.
   * @param {number} us
   * @returns {number} 0 or 1.
   */
  sample(us) {
    var at = us*7;
    while (this.nextEdge <= at) {
      this.level ^= 1;
      this.nextEdge += this.tape();
    }
    return this.level;
  } // sample

  /**
   * ★ `$107F`: waits for the level to change, counting the turns of the
   * loop in B. A turn takes 15 µs.
   * @returns {boolean} The carry: false when B ran over first.
   */
  edge107F() {
    // LD A,n; n times DEC A, JR NZ; AND A
    this.us += 2+4*this.delay-1+1;
    for (;;) {
      // INC B, RET Z
      this.b = (this.b+1) & 0xFF;
      this.us += 1;
      if (this.b == 0) {
        this.us += 4;
        return false;
      }
      // EXX, IN A,(C)
      this.us += 2+1;
      var level = this.sample(this.us);
      // EXX, XOR C, AND $80, JR Z
      this.us += 4+1+1+2;
      if (level != this.c) {
        this.us += 2;
        break;
      }
      this.us += 3;
      // the turns that cannot see the next edge
      var turns = Math.ceil((this.nextEdge-7*(this.us+4))/105);
      turns = Math.min(turns, 0xFF-this.b);
      if (turns > 0) {
        this.b += turns;
        this.us += 15*turns;
      }
    }
    // LD A,C; XOR $FF; LD C,A; SCF; RET
    this.c ^= 1;
    this.us += 1+2+1+1+3;
    return true;
  } // edge107F

  /**
   * ★ `$107B`: two edges.
   * @returns {boolean} The carry.
   */
  edge107B() {
    // CALL $107F, RET NC
    this.us += 5;
    if (!this.edge107F()) {
      this.us += 4;
      return false;
    }
    this.us += 2;
    return this.edge107F();
  } // edge107B

  /**
   * ★ `$100E`: the loader. Yields after every wait for the tape.
   */
  *main() {
    var p = this.params;
    // DI, EXX, EX AF,AF', four PUSH, EXX, EX AF,AF', PUSH IX, LD A,$10, LD B,$F6
    this.us += 1+1+1+16+1+1+5+2+2;
    // OUT (C),A: the motor; B is the port's `$F6` from now on
    this.b = 0xF6;
    this.motor = true;
    this.motorUs = this.us;
    this.nextEdge = this.us*7+this.tape();
    // LD IX, LD DE, LD A, LD (nn),A, LD A, SCF, INC D, EX AF,AF', DEC D, EXX, LD B,$F5
    this.us += 4+4+3+2+4+2+1+1+1+1+1+2;
    this.delay = p.pilotDelay;
    var de = p.count;
    // IN A,(C), AND $80, EXX, LD C,A, CP A
    this.c = this.sample(this.us);
    this.us += 4+2+1+1+1;
    var h = 0, l = 0, ok;

    search: for (;;) {
      // `$103B` CALL $107F, JR NC
      this.us += 5;
      ok = this.edge107F();
      yield;
      if (!ok) {
        this.us += 3;
        continue;
      }
      this.us += 2;
      // `$1040` LD HL,nn; DJNZ; DEC HL; LD A,H; OR L; JR NZ
      this.us += 3+((this.b || 0x100)-1)*4+3+(p.settle-1)*(255*4+3)+p.settle*4+(p.settle-1)*3+2;
      this.b = 0;
      // `$104A` CALL $107B, JR NC
      this.us += 5;
      ok = this.edge107B();
      yield;
      if (!ok) {
        this.us += 3;
        continue;
      }
      this.us += 2;
      h = 0;
      for (;;) {
        // `$104F` LD B,n; CALL $107B; JR NC
        this.mark('pilot');
        this.phase = 'pilot';
        this.b = p.pilotB;
        this.us += 2+5;
        ok = this.edge107B();
        yield;
        if (!ok) {
          this.us += 3;
          continue search;
        }
        // LD A,n; CP B; JR NC
        this.us += 2+2+1;
        if (p.pilotLimit >= this.b) {
          this.us += 3;
          continue search;
        }
        // INC H; JR NZ
        h = (h+1) & 0xFF;
        this.us += 2+1;
        if (h == 0) {
          this.us += 2;
          break;
        }
        this.us += 3;
      }
      for (;;) {
        // `$105E` LD B,n; CALL $107F; JR NC
        this.mark('sync');
        this.phase = 'sync';
        this.b = p.syncB;
        this.us += 2+5;
        ok = this.edge107F();
        yield;
        if (!ok) {
          this.us += 3;
          continue search;
        }
        // LD A,B; CP n; JR NC
        this.us += 2+1+2;
        if (this.b < p.syncLimit) {
          this.us += 2;
          break;
        }
        this.us += 3;
      }
      // `$106A` CALL $107F; JP NC
      this.us += 5;
      ok = this.edge107F();
      yield;
      this.us += 3;
      if (!ok) {
        yield* this.fail10EC();
        return;
      }
      break;
    }

    // `$1070` LD A,n; LD (nn),A; LD H,0; LD B,n; JR
    this.mark('data');
    this.phase = 'data';
    this.delay = p.dataDelay;
    h = 0;
    this.b = p.firstB;
    this.us += 2+4+2+2+3;
    // ★ AF': NZ for the first byte, the flag, which is not stored
    var flag = true;
    for (;;) {
      // `$10AD` LD L,1
      l = 1;
      this.us += 2;
      for (;;) {
        // `$10AF` CALL $107B; JP NC
        this.us += 5;
        ok = this.edge107B();
        yield;
        this.us += 3;
        if (!ok) {
          yield* this.fail10EC();
          return;
        }
        // LD A,n; CP B; RL L; LD B,n; JP NC
        var carry = l >> 7;
        l = ((l << 1) | (p.bitLimit < this.b ? 1 : 0)) & 0xFF;
        this.b = p.nextB;
        this.us += 2+1+2+2+3;
        if (carry) {
          break;
        }
      }
      // `$10BF` LD A,H; XOR L; LD H,A; LD A,D; OR E; JR NZ
      h ^= l;
      this.us += 5;
      if (de == 0) {
        this.us += 2;
        break;
      }
      this.us += 3;
      // `$1096` EX AF,AF'; JR NZ
      this.us += 1;
      if (flag) {
        // `$109E` RR C; XOR A; LD A,C; RLA; LD C,A; INC DE; JR
        flag = false;
        de++;
        this.us += 3+2+1+1+1+1+2+3;
      } else {
        // LD (IX+0),L; JR; INC IX
        this.us += 2;
        this.bytes[this.stored] = l;
        this.storeUs[this.stored] = this.us;
        this.stored++;
        this.us += 5+3+3;
      }
      // `$10A9` DEC DE; EX AF,AF'; LD B,n
      de--;
      this.b = p.bitB;
      this.us += 2+1+2;
    }

    // `$10C6` LD HL,nn; LD BC,nn; LD A,0
    this.mark('sum');
    this.phase = 'sum';
    this.us += 3+3+2;
    var sum = 0;
    for (var i = 0; i < p.sumCount; i++) {
      // ADD A,(HL); LD E,A; INC HL; DEC BC; LD A,B; OR C; LD A,E; JR NZ
      sum = (sum+this.bytes[i]) & 0xFF;
      this.us += 2+1+2+2+1+1+1+(i+1 < p.sumCount ? 3 : 2);
    }
    // CP (HL); JR NZ
    this.sumOk = sum == this.bytes[p.sumCount];
    this.us += 2;
    if (!this.sumOk) {
      this.us += 3;
      yield* this.fail10EC();
      return;
    }
    this.us += 2;
    this.end10DA();
    this.phase = 'done';
  } // main

  /**
   * ★ `$10EC`: an edge did not come, or the sum is wrong — the loader
   * calls the end of its own code as a subroutine and gets to `$2000`
   * with whatever it has read.
   */
  *fail10EC() {
    this.mark('failed');
    // CALL $10DA
    this.us += 5;
    this.end10DA();
    this.phase = 'failed';
  } // fail10EC

  /**
   * ★ `$10DA`: the motor off, the registers back and `JP $2000`.
   */
  end10DA() {
    // XOR A; LD B,$F6; OUT (C),A
    this.us += 1+2;
    this.b = 0xF6;
    this.motor = false;
    // POP IX; EXX; EX AF,AF'; four POP; EXX; EX AF,AF'; JP
    this.us += 4+4+1+1+12+1+1+3;
    this.endUs = this.us;
  } // end10DA

} // TurboLoader
