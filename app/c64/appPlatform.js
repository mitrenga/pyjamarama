const { C64Platform } = await import('../svision/js/platform/canvas2D/c64/c64Platform.js?ver='+window.srcVersion);
// begin code

/**
 * The C64 version of Pyjamarama runs on the Commodore 64 platform of
 * svision: the 320x200 picture of a PAL machine with square pixels (R-038)
 * and a border of at least 24 pixels the models recolour through `$D020`.
 *
 * The game has a version per machine (R-065): the server picks the platform
 * from the player's cookie and loads the entry point of its directory —
 * this one is app/c64/main.js.
 */
export function appPlatform() {
  return new C64Platform({
    width: 320,
    height: 200,
    pixelAspect: 1,
    minimalBorder: 24
  });
} // appPlatform
