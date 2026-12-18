const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * Game over of the CPC version: stores the result in the hall of fame on the
 * server and returns to the menu after a countdown.
 *
 * ★ The original's own ends (`$3380` after the last life, `$3399` after
 * the finale of room 20, both followed by the count of steps and the per
 * cent, `$33B0`) are shown by the game itself, in {@link GameModel}; this
 * is the remake's own screen after them. ? The hall of fame keeps the per
 * cent, one table for all the versions (ZADANI chap. 10); a game left
 * through EXIT GAME has no result and stores nothing.
 */
export class GameOverModel extends AbstractModel {

  constructor(app, nextModel) {
    super(app);
    this.id = 'GameOverModel';

    this.nextModel = nextModel;
    this.countdownLength = 8;
    this.buttonEntity = null;
    this.timerEntity = null;
  } // constructor

  init() {
    super.init();

    this.desktopEntity.bkColor = CPCColor.black;
    this.borderEntity.bkColor = CPCColor.black;

    var result = this.app.gameResult;
    this.desktopEntity.addEntity(new TextEntity(this.desktopEntity, this.app.fonts.cpcFonts8x8, 0, 10*8, this.desktopWidth, 8, result && result.won ? 'WALLY IS AWAKE' : 'GAME OVER', CPCColor.brightWhite, false, {align: 'center'}));
    if (result) {
      this.desktopEntity.addEntity(new TextEntity(this.desktopEntity, this.app.fonts.cpcFonts8x8, 0, 13*8, this.desktopWidth, 8, result.percent+' % SOLVED', CPCColor.brightYellow, false, {align: 'center'}));
      this.desktopEntity.addEntity(new TextEntity(this.desktopEntity, this.app.fonts.cpcFonts8x8, 0, 15*8, this.desktopWidth, 8, result.steps+' PACES', CPCColor.brightCyan, false, {align: 'center'}));
    }
    this.buttonEntity = new ButtonEntity(this.desktopEntity, this.app.fonts.cpcFonts8x8, this.desktopWidth/2-35, 22*8-4, 70, 12, 'MENU', {id: this.nextModel}, ['Enter', 'Escape', ' ', 'GamepadOK', 'GamepadExit'], CPCColor.brightWhite, CPCColor.green, {topMargin: 2, align: 'center'});
    this.desktopEntity.addEntity(this.buttonEntity);
    this.timerEntity = new TextEntity(this.buttonEntity, this.app.fonts.fonts5x5, 8, 4, 10, 5, String(this.countdownLength), CPCColor.white, false, {align: 'center'});
    this.buttonEntity.addEntity(this.timerEntity);

    if (this.app.score) {
      this.fetchData('saveGame.db', false, {name: this.app.playerName, score: this.app.score});
    }
  } // init

  shutdown() {
    super.shutdown();
    this.sendEvent(0, {id: 'stopAllAudioBuses'});
  } // shutdown

  setData(data) {
    this.app.hiScore = data.data.hiScore;
  } // setData

  errorData(data) {
  } // errorData

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'MenuModel':
        this.app.setModel('MenuModel');
        return true;
    }

    return false;
  } // handleEvent

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.timer === false) {
      this.timer = timestamp;
    }
    var countdown = this.countdownLength-Math.floor((timestamp-this.timer)/1000);
    if (countdown < 0) {
      this.sendEvent(1, {id: this.nextModel});
    } else {
      this.timerEntity.setText(countdown.toString());
    }

    this.drawModel();
  } // loopModel

} // GameOverModel
