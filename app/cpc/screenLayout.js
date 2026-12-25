// begin code

/**
 * Geometry and timing of the Pyjamarama screen on the Amstrad CPC, read out
 * of the original's own code and of the machine (sources/docs/cpc/,
 * tools/cpc/).
 *
 * ★ The game runs in **mode 0** all the time: 160 x 200 pixels of sixteen
 * pens, two pixels a byte, the 16 KB of video memory at `$C000` with the
 * lines of the raster `$800` apart. Everything — Wally included — is drawn
 * into that memory; the machine has no sprites. The pens are colours of the
 * firmware (0-26) the program sets through `SCR SET INK`.
 */
export const ScreenLayout = {

  // the picture in svision's logical pixels (a pixel of mode 1; a pixel of
  // mode 0 is two of them wide)
  WIDTH: 320,
  HEIGHT: 200,

  // ★ what the CRTC shows: the 16 KB from `$C000` (R12 = `$30`, R13 = 0)
  VIDEO: 0xC000,
  VIDEO_SIZE: 0x4000,
  // bytes a line, lines
  LINE_BYTES: 80,
  LINES: 200,

  // ★ the drawn `Pyjamarama!` of the title: its lines 1-71
  LOGO_LINES: 72,

  // ★ a frame of the machine: 312 lines of 64 µs = 19 968 µs, 50.08 Hz
  FRAME_US: 19968,
  LINE_US: 64,

  // ★ The main loop (`$341F`) waits for the frame flyback (`$5FB7`, and
  // once more before Wally is drawn): a pass is a whole number of frames —
  // three at its median (59.9 ms; the mean is 64.8 ms), two and three
  // without the enemies (tools/cpc/tracerules.py). ? The remake ticks
  // every 60 ms.
  PASS_MS: 60,

  // ★ A pass of the loop of the game within the game (`$55B6`) is five
  // frames, 99.8 ms. The remake ticks there as in the game (the operator,
  // 2026-12-25; 100 ms before).
  ARCADE_MS: 60,

  // ★ The title (`$34FE`) looks at the keyboard 32 000 times (`KM READ
  // KEY`) and then the demo starts: 6.95 s in the simulator
  // (tools/cpc/tracedemo.py). The tune does not matter to it — it plays on
  // through the demo.
  TITLE_WAIT_MS: 6950

  // ★ A pass of the demo (`$353B`) is a whole number of frames, three to
  // five most of the time: the median is four, 79.9 ms. The remake's demo
  // ticks as the game does, every `PASS_MS` (the operator, 2026-12-25;
  // 80 ms before).

}; // ScreenLayout
