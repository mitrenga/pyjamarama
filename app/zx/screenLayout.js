// begin code

/**
 * Geometry and timing of the Pyjamarama screen on the ZX Spectrum, read out
 * of the original's own code (sources/docs/screen_layout.md, hw_notes.md).
 *
 * The screen is the plain ZX Spectrum one: 256x192 pixels, attributes in 8x8
 * cells. The game draws straight into video memory.
 */
export const ScreenLayout = {

  WIDTH: 256,
  HEIGHT: 192,

  CELL: 8,
  COLS: 32,
  ROWS: 24,

  // ★ rows 0-3: the panel (LIFE, SNOOZE ENERGY and the glass of milk, the
  // two objects carried); rows 4-23: the room, the floor on row 23
  PANEL_ROW: 0,
  PANEL_ROWS: 4,
  ROOM_ROW: 4,
  ROOM_ROWS: 20,

  // the attributes follow the 6144 bytes of the bitmap
  ATTRIBUTES: 6144,

  // ★ `$AEF8`: the cells under Wally are made `$46`, bright yellow on black
  WALLY_ATTRIBUTE: 0x46,
  // ? the ink of Wally's silhouette (GameAreaEntity.silhouette): black
  SILHOUETTE_ATTRIBUTE: 0x00,

  // ★ `$E746`, the magnetic lock of room 29: bars of `$2C` in six columns
  // from column 17 (the table `$906B` starts at column 2), from the line
  // `$30` down; bright yellow where nothing
  // else is in their cells
  LOCK_FIRST_LINE: 0x30,
  LOCK_COLUMN: 17,
  LOCK_OFFSETS: [0, 1, 3, 6, 8, 9],
  LOCK_BITS: 0x2C,
  LOCK_ATTRIBUTE: 0x46,

  // ? the colour of the enemies and devices: their own, always the same
  // (GameLogic.SPRITE_COLOURS, the operator 2026-12-19). A sprite that
  // table does not know is coloured as in the original — every point in
  // the ink and BRIGHT of the cell it is in — except in the rooms listed
  // here, where it has the colour most of the cells under it have right
  // now. The numbers are decimal, as the readout in the border shows them.
  // ★ Room 29: the bars of the magnetic lock are no sprites — the original
  // XORs them line by line into the bitmap (`$E746`) and they go green
  // where they cross the steps. Listed here, they keep their yellow.
  SINGLE_COLOUR_ROOMS: [1, 7, 25, 29],

  // ★ the ZX Spectrum 48K: 69 888 T states a frame at 3.5 MHz, 50.08 Hz
  FRAME_TSTATES: 69888,
  CLOCK: 3500000,

  // ★ The original runs with the interrupts off and its main loop (`$B33F`)
  // waits for nothing: a pass takes 100 922 to 129 272 T states, 103 919 T =
  // 29.69 ms on average, most of it the delay loop `$AC3C`
  // (tools/tracecadence.py). With the enemies of the rooms a pass takes
  // 36.5 ms when Wally walks and 32.1 ms when he stands (tools/tracesound.py).
  // The remake ticks steadily every 40 ms (the operator, 2026-12-14; 30 ms
  // before; ZADANI chap. 10/5).
  PASS_MS: 40

}; // ScreenLayout

export default ScreenLayout;
