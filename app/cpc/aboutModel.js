const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * ABOUT GAME of the CPC version as a screen of its own on the background of SceneryModel (the
 * name of the game at the top edge): the heading, the about text and its
 * buttons, in the menu's font — the look Three Weeks in Paradise has (the
 * operator, 2026-12-23). Silent like the menu.
 *
 * The heading keeps the dialog's counter: five clicks on it show the game
 * statistics from the server, five more the system information, five more the
 * text again. CLOSE (Escape, GamepadExit) goes back to the menu, MORE INFO
 * (Enter, GamepadOK) opens the about page.
 */
export class AboutModel extends SceneryModel {

  constructor(app) {
    super(app);
    this.id = 'AboutModel';

    this.aboutText = AboutModel.ABOUT_TEXT;
    this.statsText = 'error:\nstatistics data not available!';
    this.clickCounter = 0;
  } // constructor

  initPanel(panel, w, h) {
    // two empty rows, the heading in magenta, an empty row, the text
    // centred in plain white, the buttons (the operator, 2026-12-23)
    this.addTitle(['ABOUT GAME', 'GAME STATS', 'SYSTEM INFO'], {id: 'clickLabel'}, {member: 'titleBar', y: 2*8, penColor: CPCColor.brightMagenta});
    panel.addEntity(new TextEntity(panel, this.panelFonts(), 0, 4*8, w, h-8*8, this.aboutText, CPCColor.white, false, {align: 'center', textWrap: true, member: 'aboutText'}));
    this.addButton(0, 82, 'MORE INFO', {id: 'openAboutURL'}, ['Enter', 'GamepadOK'], CPCColor.brightGreen, CPCColor.black);
    // CLOSE as the panels of svision have it (GameApp.dialogProperties)
    var theme = this.app.dialogProperties.theme;
    this.addButton('right', 52, 'CLOSE', {id: 'closeAbout'}, ['Escape', 'GamepadExit'], theme.closeButtonColor, theme.buttonPenColor);

    this.fetchData('stats.db', false, {});
  } // initPanel

  setData(data) {
    this.statsText = '';
    Object.entries(data.data).forEach(([periodKey, periodValue]) => {
      this.statsText += periodKey + ': [';
      Object.entries(periodValue).forEach(([key, value]) => {
        this.statsText += key + ':' + value + ', ';
      });
      this.statsText = this.statsText.slice(0, -2) + ']\n';
    });
  } // setData

  errorData(error) {
  } // errorData

  /**
   * Switches the panel between the about text, the statistics and the system
   * information, by the count of clicks on the title bar.
   * @returns {void}
   */
  updateAbout() {
    switch (Math.floor(this.clickCounter/5)) {
      case 1:
        this.sendEvent(0, {id: 'updateEntity', member: 'titleBar', text: 'GAME STATS'});
        this.sendEvent(0, {id: 'updateEntity', member: 'aboutText', text: this.statsText});
        break;
      case 2:
        this.sendEvent(0, {id: 'updateEntity', member: 'titleBar', text: 'SYSTEM INFO'});
        var ipLabelSeparator = ' ';
        if (window.clientIP.indexOf(':') >= 0) {
          ipLabelSeparator = '\n';
        }
        var sysInfoText =
          'version: ' + this.app.version + '\n' +
          'element: ' + this.app.element.clientWidth + ' x ' + this.app.element.clientHeight + '\n' +
          'canvas: ' + this.app.element.width + ' x ' + this.app.element.height + '\n' +
          'ratio: ' + this.app.layout.ratio + '\n' +
          'ip:' + ipLabelSeparator + window.clientIP + '\n';
        this.sendEvent(0, {id: 'updateEntity', member: 'aboutText', text: sysInfoText});
        break;
      default:
        this.sendEvent(0, {id: 'updateEntity', member: 'titleBar', text: 'ABOUT GAME'});
        this.sendEvent(0, {id: 'updateEntity', member: 'aboutText', text: this.aboutText});
        break;
    }
  } // updateAbout

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'closeAbout':
        this.app.setModel('MenuModel');
        return true;

      case 'openAboutURL':
        window.location.href = 'about';
        return true;

      case 'clickLabel':
        if (this.clickCounter < 14) {
          this.clickCounter++;
        } else {
          this.clickCounter = 0;
        }
        if (this.clickCounter%5 == 0) {
          this.updateAbout();
        }
        return true;

      case 'resizeModel':
        if (this.clickCounter > 9) {
          this.updateAbout();
        }
        return false;
    }

    return false;
  } // handleEvent

} // AboutModel

/**
 * The text of the panel: the original and its author, and the story — short
 * enough for the panel in the menu's bold font. Chris Hinsley designed and
 * programmed the game, Graham Campbell worked with him on the ZX Spectrum
 * version; Mikro-Gen published the ZX Spectrum and the Commodore 64
 * versions, Amsoft with Mikro-Gen the Amstrad CPC one (the operator,
 * 2026-12-23; more of it is on the /about page).
 */
AboutModel.ABOUT_TEXT =
  'A remake of the second game of the Wally Week series (1984), designed and written by ' +
  'Chris Hinsley␣- here in the Amstrad␣CPC version published by Amsoft with Mikro-Gen.\n' +
  'Wally has gone to bed without setting his alarm clock. Guide him through his nightmare, ' +
  'find the key that winds the clock and wake him up in time for work␣- before his snooze energy ' +
  'runs out for the third time.';

export default AboutModel;
