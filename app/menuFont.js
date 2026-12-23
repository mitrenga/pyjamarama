const { ZXFonts8x8 } = await import('./svision/js/platform/canvas2D/zx/zxFonts8x8.js?ver='+window.srcVersion);
// begin code

/**
 * The font of the menu of every version (the operator, 2026-12-23, for the
 * menu's new look): the font made for the remake's own screens in Three
 * Weeks in Paradise (its app/zx/menuFont.js and GameApp.menuFont) — the
 * character set of Labyrinth Games (Raxoft - Omikron Software, 1990), from
 * the collection ZXSpectrumVault/zx-fonts: bold capitals and digits, and
 * small letters drawn to go with them.
 *
 * ★ That game keeps pieces of its frames in the characters it does not
 * print (MenuFont.GRAPHICS) — those are taken from the ROM's font made
 * bold, every byte ORed with itself shifted a point to the left, which is
 * what the set's capitals are.
 *
 * Proportional, a point between the letters: the bold letters are nearly
 * all 7 points wide. The same font serves all three versions — a font is a
 * list of rectangles here, whichever machine the menu is of.
 */
export class MenuFont {

  /**
   * The font, made once for the application.
   * @param {AbstractApp} app
   * @returns {ZXFonts8x8}
   */
  static of(app) {
    if (!app.fonts.menuFont) {
      var font = new ZXFonts8x8(app, true);
      var data = '';
      for (var i = 0; i < font.baseCharsCount; i++) {
        if (MenuFont.GRAPHICS.includes(font.fontsChars[i])) {
          var bytes = font.glyphBytes(font.fontsChars[i]);
          for (var line = 0; line < 8; line++) {
            data += (((bytes[line] | (bytes[line] << 1)) & 0xFF)+0x100).toString(16).substring(1).toUpperCase();
          }
        } else {
          data += MenuFont.DATA.substring(i*16, i*16+16);
        }
      }
      font.setFontsData(data);
      font.charsSpacing = 1;
      // the hard space of the about text (`ZX␣Spectrum`)
      font.addSpace('␣', {width: 3, breaking: false, stretch: false});
      app.fonts.menuFont = font;
    }
    return app.fonts.menuFont;
  } // of

} // MenuFont

/** the characters Labyrinth Games has graphics in */
MenuFont.GRAPHICS = '!#$%&\'@\\_';
/** the 96 characters of the base table, 8 bytes each, as ZXFonts8x8.setFontsData takes them */
MenuFont.DATA =
  '0000000000000000FFFFC0DFD0D0D0D00036363600000000FFFF03FB0B0B0B0BD0D0D0D0D0D0D0D0D0D0D0D0DFC0FFFFFFFF00FF000000000B0B0B0BFB03FFFF' +
  '000C181818180C0000180C0C0C0C18000000361C7F1C360000000C0C3F0C0C0000000000000C0C18000000007F00000000000000000C0C000003060C18306000' +
  '003E676F7B733E00001C3C0C0C0C3F00003E63033E607F00003E630E03633E00000E1E36667F0600007F607E03633E00003E607E63633E00007F03060C181800' +
  '003E633E63633E00003E63633F033E0000000C0C000C0C0000000C0C000C0C180000060C180C06000000007F007F00000000180C060C1800003E63060C000C00' +
  '00000000FF00FFFF003E63637F636300007E637E63637E00003E636060633E00007C666363667C00007F607E60607F00007F607E60606000003E63606F633E00' +
  '0063637F63636300003F0C0C0C0C3F000003030363633E0000666C786C6663000060606060607F000063777F6B6363000063737B6F676300003E636363633E00' +
  '007E63637E606000003E63636F6E3B00007E63637E666300003E603E03633E00003F0C0C0C0C0C000063636363633E000063636363361C00006363636B7F3600' +
  '0063361C1C3663000033331E0C0C0C00007F060C18307F00001E181818181E0000E040405B151100001E060606061E00000C1E3F0C0C0C000B0B0B0B0B0B0B0B' +
  '001E337830307F0000003E033F633F000060607E63637E0000003F6060603F000003033F63633F0000003E637E603E00001F303C3030300000003F63633F033E' +
  '0060607E63636300000C001C0C0C3F00000300070303633E0060667C7C6663000030303030301F000000767F6B6B6B0000007E636363630000003E6363633E00' +
  '00007E63637E606000003F63633F030300001F606060600000003E603E037E0000307C3030301F000000636363633E000000636336361C000000636B6B7F3600' +
  '000063361C36630000006363633F033E00007E0C18307F0000070C0C380C0C07000C0C0C0C0C0C0000380C0C070C0C38003B6E0000000000007EC3DBD3DBC37E';

export default MenuFont;
