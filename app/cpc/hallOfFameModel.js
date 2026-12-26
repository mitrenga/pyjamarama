const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { SlidingTextEntity } = await import('../svision/js/platform/canvas2D/slidingTextEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * HALL OF FAME of the CPC version as a screen of its own on the background of SceneryModel (the
 * name of the game at the top edge; the operator, 2026-12-23), the way ABOUT
 * GAME is: the heading on the panel's row 2, ten places from its row 4 and
 * CLOSE on the panel's row of buttons, in the menu's font. Silent like the
 * menu.
 *
 * ★ **The original has no hall of fame**: it ends with the count of steps
 * and a percentage. ? The remake's table keeps the percentage (M4, ZADANI
 * chap. 10). The table on the server
 * is the remake's own, as with its siblings, so there is no table of the
 * original to fall back on: with no scores yet, or offline, the places stay
 * empty and a note says why. A name too long for its column ping-pongs
 * (SlidingTextEntity), the way the player's name does in the menu.
 *
 * CLOSE (Enter, Escape, space, GamepadOK, GamepadExit) goes back to the menu.
 */
export class HallOfFameModel extends SceneryModel {

  constructor(app) {
    super(app);
    this.id = 'HallOfFameModel';

    this.rowEntities = [];
    // the names, ticked from loopScreen(): a name too long for its column ping-pongs
    this.nameEntities = [];

    // ten places; db/hallOfFame.php returns as many
    this.places = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH', '9TH', '10TH'];
  } // constructor

  initPanel(panel, w, h) {
    this.addTitle(['HALL OF FAME'], false, {penColor: SceneryModel.GAME_COLOR});
    // CLOSE as the panels of svision have it (GameApp.dialogProperties)
    var theme = this.app.dialogProperties.theme;
    this.addButton('right', 52, 'CLOSE', {id: 'closeHallOfFame'}, ['Enter', 'Escape', ' ', 'GamepadOK', 'GamepadExit'], theme.closeButtonColor, theme.buttonPenColor);

    if (navigator.onLine) {
      this.fetchData('hallOfFame.db', false, {});
    } else {
      this.showTable(this.defaultTable(), true);
    }
  } // initPanel

  /**
   * What the table shows without the server: nothing, since the original has
   * no table of its own (see the class comment).
   * @returns {Array} [{name, score}], empty.
   */
  defaultTable() {
    return [];
  } // defaultTable

  setData(data) {
    var rows = Object.keys(data.data).map((key) => data.data[key]);
    if (!rows.length) {
      // nobody has played yet: the places stay empty
      this.showTable(this.defaultTable(), true);
      return;
    }
    this.showTable(rows, false);
    if (rows[0]) {
      this.app.hiScore = Number(rows[0].score);
    }
  } // setData

  errorData(error) {
    this.showTable(this.defaultTable(), true);
  } // errorData

  /**
   * Draws the ten places.
   * @param {Array} rows - [{name, score, paces, completed}] in the order of the table.
   * @param {boolean} original - True when there are no scores from the server
   *        to show (nobody has played yet, or offline).
   */
  showTable(rows, original) {
    var panel = this.panelEntity;
    if (!panel) {
      return;
    }
    this.rowEntities.forEach((entity) => entity.destroy());
    this.rowEntities = [];
    this.nameEntities = [];
    var w = this.panelWidth, h = this.panelHeight;
    var fonts = this.panelFonts();
    // the places in pairs, from the top down bright white, yellow, cyan —
    // and 7TH to 10TH in plain white; 4 px between the rows, from the row 4
    var colors = HallOfFameModel.COLORS;
    // what the two columns of numbers are: small, on the empty row under the heading
    [['SOLVED', 32, 76], ['PACES', 108, 48]].forEach(([text, x, width]) => {
      var label = new TextEntity(panel, this.app.fonts.fonts5x5, x, HallOfFameModel.TOP-7, width, 5, text, HallOfFameModel.COLORS[9], false, {align: 'right'});
      panel.addEntity(label);
      this.rowEntities.push(label);
    });
    for (var i = 0; i < this.places.length; i++) {
      var y = HallOfFameModel.TOP+i*12;
      var row = rows[i];
      var color = colors[i];
      // place right-aligned in 32 px; in the next 76 px the percentage, or
      // COMPLETED in its own colour for a game played to its end (operator
      // 2026-12-26, as Jet Set Willy has it); the paces in the
      // 48 px after it (the fewer the better); the name flush right in what
      // is left of the width
      var place = new TextEntity(panel, fonts, 0, y, 32, 8, this.places[i], color, false, {align: 'right'});
      panel.addEntity(place);
      this.rowEntities.push(place);
      var completed = row && Number(row.completed) != 0;
      var score = new TextEntity(panel, fonts, 32, y, 76, 8, row ? (completed ? 'COMPLETED' : String(row.score)+' %') : '', completed ? HallOfFameModel.COMPLETED_COLOR : color, false, {align: 'right'});
      panel.addEntity(score);
      this.rowEntities.push(score);
      var paces = new TextEntity(panel, fonts, 108, y, 48, 8, row ? String(row.paces) : '', color, false, {align: 'right'});
      panel.addEntity(paces);
      this.rowEntities.push(paces);
      var name = new SlidingTextEntity(panel, fonts, 164, y, w-164, 8, row ? String(row.name) : '', color, false, {align: 'right', animation: 'pingPong', speed: 30});
      panel.addEntity(name);
      this.rowEntities.push(name);
      this.nameEntities.push(name);
    }
    if (original) {
      // on the line of the CLOSE text: the button is the font's height plus
      // 8, its text 4 px down (SceneryModel.addButton)
      var note = new TextEntity(panel, fonts, 0, h-fonts.charsHeight-8-2-SceneryModel.FOOT+4, w-60, 8,
        navigator.onLine ? 'NOBODY HAS PLAYED YET' : 'SYSTEM OFFLINE',
        SceneryModel.NOTE_COLOR, false, {});
      panel.addEntity(note);
      this.rowEntities.push(note);
    }
  } // showTable

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'closeHallOfFame':
        this.app.setModel('MenuModel');
        return true;
    }

    return false;
  } // handleEvent

  loopScreen(timestamp) {
    // entities are not ticked on their own: the long names ping-pong only
    // when the model advances them, as the menu does with the player's name
    this.nameEntities.forEach((entity) => entity.loopEntity(timestamp));
  } // loopScreen

} // HallOfFameModel

/** the first place: the panel's row 4, an empty row under the heading */
HallOfFameModel.TOP = SceneryModel.TOP;

/** the colours of the ten places */
HallOfFameModel.COLORS = [CPCColor.brightWhite, CPCColor.brightWhite, CPCColor.brightYellow, CPCColor.brightYellow,
                          CPCColor.brightCyan, CPCColor.brightCyan, CPCColor.white, CPCColor.white, CPCColor.white, CPCColor.white];

/** the colour of COMPLETED, a game played to its end */
HallOfFameModel.COMPLETED_COLOR = CPCColor.brightGreen;

export default HallOfFameModel;
