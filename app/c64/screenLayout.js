// begin code

/**
 * Geometry and timing of the Pyjamarama screen on the Commodore 64, read out
 * of the original's own code and registers (sources/docs/, tools/c64/).
 *
 * ★ The game runs in the **hires bitmap mode** all the time: the VIC-II
 * looks at bank 3 (`$C000`-`$FFFF`), the bitmap is at `$E000` and its
 * colours — a cell's two, the set bits in the high nibble — in the matrix
 * at `$CC00` (`$D018` = `$38`, `$D011` = `$3B`). Wally and the other moving
 * things are hardware sprites, their pointers at `$CFF8`.
 */
export const ScreenLayout = {

  WIDTH: 320,
  HEIGHT: 200,

  CELL: 8,
  COLS: 40,
  ROWS: 25,

  // ★ what the VIC-II sees, as offsets into the 16 KB of its bank — the
  // shape the worker's `frame` brings it in (WORKER-PROTOCOL.md)
  BANK: 0xC000,
  BANK_SIZE: 0x4000,
  BITMAP: 0x2000,          // $E000
  BITMAP_SIZE: 8000,
  MATRIX: 0x0C00,          // $CC00
  MATRIX_SIZE: 1000,
  POINTERS: 0x0FF8,        // $CFF8

  // ★ the title picture is the Spectrum's 32 x 24 cells in the middle of the
  // 40 columns: colours `$8F67` to `$CC04`, bitmap `$9267` to `$E020`, the
  // rest of the matrix `$11` — white — and the border white
  PICTURE_COL: 4,
  PICTURE_COLS: 32,
  PICTURE_ROWS: 24,
  // the rows of the title picture with the drawn `Pyjamarama!`
  LOGO_ROW: 13,
  LOGO_ROWS: 8,

  // ★ a PAL machine: 63 cycles a line, 312 lines, 19 656 cycles a frame at
  // 985 248 Hz, 50.12 Hz
  FRAME_CYCLES: 19656,
  CLOCK: 985248,

  // ★ The main loop (`$4B3E`) does not wait for the frame: an idle pass
  // takes 36 495 cycles = 37.04 ms in VICE (tools/c64/tracecadence.py).
  // The remake ticks steadily every 40 ms — 25 passes a second, the same as
  // the ZX version (the operator, 2026-12-14; 38 ms before).
  PASS_MS: 40,

  // ★ The title (`$5076`) waits 200 times two delays `$4260` for a key and
  // then starts the demo: 13 773 172 cycles in VICE (12 959 599 in the
  // simulator, which does not take the VIC-II's cycles away).
  TITLE_WAIT_MS: 13980

  // ★ The demo has a loop of its own (`$50E4`) with a longer delay
  // (`$4274`): a plain pass takes 63 376 cycles = 64.32 ms in VICE (the
  // median of its 1 056 passes; the whole demo is 80.07 s there, with the
  // rooms drawn and the rocket's flights). The remake's demo ticks as the
  // game does, every `PASS_MS` (the operator, 2026-12-25; 64 ms before).
  // tools/c64/tracedemo.py --vice measures both numbers.

}; // ScreenLayout
