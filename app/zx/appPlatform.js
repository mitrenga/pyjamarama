const { ZXPlatform } = await import('../svision/js/platform/canvas2D/zx/zxPlatform.js?ver='+window.srcVersion);
// begin code

/**
 * The ZX version of Pyjamarama runs on the ZX Spectrum platform of svision:
 * a 256x192 desktop with a border, integer scaling and the Spectrum
 * palette — the machine the original was written for (ZADANI chap. 2).
 *
 * The game has a version per machine (R-065): the server picks the platform
 * from the player's cookie and loads the entry point of its directory —
 * this one is app/zx/main.js.
 */
export function appPlatform() {
  return new ZXPlatform();
} // appPlatform
