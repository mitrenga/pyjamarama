const { AbstractModel } = await import('../svision/js/abstractModel.js?ver='+window.srcVersion);
const { BorderEntity } = await import('./borderEntity.js?ver='+window.srcVersion);
const { PauseGameEntity } = await import('./pauseGameEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
const { Tool } = await import('../svision/js/tool.js?ver='+window.srcVersion);
const { GameAreaEntity } = await import('./gameAreaEntity.js?ver='+window.srcVersion);
const { ScreenLayout } = await import('./screenLayout.js?ver='+window.srcVersion);
const { SpriteTool } = await import('../svision/js/spriteTool.js?ver='+window.srcVersion);
// begin code

/**
 * The game screen of the CPC version.
 *
 * The worker (gameWorker.js, WORKER-PROTOCOL.md) keeps the state and ticks,
 * one pass of the original's main loop at a time; this model routes the
 * controls into it and draws what comes back (R-037: on the worker's
 * message, the model's loop being the fallback).
 *
 * **M2: the screen.** The worker has the original's memory map, filled out
 * of data/cpc/rooms.json, sprites.json and panel.json, and the original's
 * screen routines (roomRenderer.js) draw into its video memory; every pass
 * sends those 16 KB with the mode, the sixteen pens and the border, and
 * {@link GameAreaEntity} shows them. ? Wally and the rules come with M3 and M4:
 * until then left and right walk through the rooms. The game is left
 * through the pause panel (EXIT GAME).
 *
 * ★ The original has three controls: left, right and jump. The remake has
 * the same three, on keys chosen in SETTINGS; on a touchscreen one half is
 * a stick (left / right) and the other the jump button.
 */
export class GameModel extends AbstractModel {

  /**
   * @param {Object} app
   * @param {boolean} [demo] - The original's demo (the application's
   *        `DemoModel`): the worker plays the demo's script, the title's
   *        tune plays on, any key starts a game, Escape goes to the menu,
   *        and at the script's end the title comes back.
   */
  constructor(app, demo) {
    super(app);
    this.id = 'GameModel';
    this.demo = !!demo;
    // the demo: the tune the title has left playing (audioManager.js takeTune)
    this.kept = this.demo && app.audioManager.takeTune();
    // the tune goes on with the model that comes next: the bus stays open
    this.carry = false;

    this.gameOver = false;
    // a game plays the firmware's sounds (initData)
    this.sound = false;
    // ★ the three inputs of the original
    this.controlsState = {left: false, right: false, jump: false};
    this.worker = null;
    this.gameAreaEntity = null;
    this.fpsEnabled = false;
    this.fps = {loops: 0, ticks: 0, messageDraws: 0, loopDraws: 0, since: false, lastPass: false, room: false, rates: '0/0/0/0'};
    // ★ The screen is drawn by whichever of the two clocks got there first.
    // A frame from the worker draws straight away and clears this flag; the
    // model loop draws only when the flag survived, so if the worker stops
    // ticking (pause, a modal, a stalled thread) the application goes on
    // drawing at its own rate (R-037, manicminer's CaveModel).
    this.needDraw = true;
    // a touch that is shorter than one pass of the worker has to be held
    this.heldTaps = {};
    // the last control state sent to the worker (sendControls)
    this.sentControls = false;
  } // constructor

  /**
   * The game's own border: the X in its corner opens the pause menu, and on
   * a touchscreen the two halves of the screen are the controls, so the
   * border carries them and their icons.
   * @returns {BorderEntity}
   */
  newBorderEntity() {
    if (this.demo) {
      // no X and no controls: a click or a touch anywhere starts a game
      return new BorderEntity(false, false);
    }
    // the X sends keyPress Escape → pauseGame, for the mouse and the touchscreen
    return new BorderEntity(true, this.app.controls.touchscreen.supported);
  } // newBorderEntity

  init() {
    super.init();

    // the game's border until the first frame says what it is
    this.borderEntity.bkColor = CPCColor.black;
    this.desktopEntity.bkColor = CPCColor.black;

    this.app.stack.flashState = false;
    this.sendEvent(330, {id: 'changeFlashState'});

    this.gameAreaEntity = new GameAreaEntity(this.desktopEntity, 0, 0);
    this.desktopEntity.addEntity(this.gameAreaEntity);

    // R-045: the indicator is in the border, the picture stays the game's
    this.fpsEnabled = typeof this.app.devModeName === 'string';

    this.worker = this.app.worker;
    if (this.demo) {
      this.loadDataFiles(GameModel.DATA_FILES.concat(GameModel.SOUND_FILES), (files, error) => this.initData(files, error));
      return;
    }
    this.showTouchIcons();
    this.app.inputEventsManager.sendEventsActiveKeys('Press');
    // the data the worker fills its memory with: at once from localStorage,
    // or from the server when they are missing there (R-062)
    this.loadDataFiles(GameModel.DATA_FILES.concat(GameModel.SOUND_FILES), (files, error) => this.initData(files, error));
  } // init

  /**
   * The part of init() that needs the data files: starts the worker.
   * @param {Object|null} files - The data files, or null.
   * @param {Error} [error] - Why they are missing.
   */
  initData(files, error) {
    if (this.app.model !== this) {
      return;
    }
    if (!files) {
      this.app.showErrorMessage(error ? error.message : 'Game data could not be loaded.', 'restart');
      return;
    }
    if (this.demo) {
      // ★ the title's tune plays on through the demo: the title has left
      // its bus open and the prepared script goes round by itself
      // (audioManager.js)
      this.sendEvent(0, {id: 'openAudioBus', bus: 'sounds', options: {muted: this.app.muted.sounds}});
      if (!this.kept) {
        this.sendEvent(0, {id: 'playSound', bus: 'sounds', sound: 'titleTune', options: {repeat: true}});
      }
      // the worker gets what the game runs over, not the tune
      var data = {};
      Object.keys(files).forEach((key) => {
        if (key != 'cpc/sound') {
          data[key] = files[key];
        }
      });
      this.app.startWorkerSession({headless: false, seed: Date.now() & 0xFFFF, passMs: ScreenLayout.PASS_MS, demo: true, data: data});
      return;
    }
    // where the remake's randomness starts: the seed of the game's own
    // generator. A fixed seed is what makes a run repeatable — `?devSeed=` in
    // developer mode (R-058)
    var seed = Number(Tool.devParam('devSeed', Date.now() & 0xFFFF)) & 0xFFFF;
    // ? `?devRoom=`: the room the game starts in, 0-29 (developer mode)
    var room = Tool.devParam('devRoom', null);
    // ? `?devImmortal=1`: the glass of milk is emptied after every pass
    var immortal = Tool.devParam('devImmortal', null);
    // ? `?devPoke=29BA:1F,51AE:1`: bytes written into the original's data
    // before the room is built, address:value in hex — the pockets
    // (`$29BA`, `$29BB`), the flags (`$51A7`-`$51B1`) …
    var pokes = String(Tool.devParam('devPoke', '') || '').split(',').map((item) => item.split(':').map((part) => parseInt(part, 16)))
      .filter((pair) => pair.length == 2 && pair[0] >= 0 && pair[1] >= 0);
    // ★ CPC-M6: the game's sound — the firmware's model fed with the blocks
    // the worker's screens make (audioManager.js hearFrame, playGame)
    this.app.audioManager.openGame();
    this.sendEvent(0, {id: 'openAudioBus', bus: 'game', options: {muted: this.app.muted.sounds}});
    this.sound = true;
    // the worker gets what the game runs over, not the envelopes of the sound
    var gameData = {};
    GameModel.DATA_FILES.forEach((key) => {
      gameData[key] = files[key];
    });
    // the test flight (testFlightPage.php): its script sets this.flight —
    // a game of the original played by itself (tools/cpc/mkflight.mjs)
    this.flight = null;
    SpriteTool.scriptedSprite(this, this.app.appIconSprite);
    this.app.startWorkerSession({headless: false, seed: seed, passMs: ScreenLayout.PASS_MS, arcadeMs: ScreenLayout.ARCADE_MS, room: room === null ? null : Number(room), immortal: immortal !== null && immortal != '0', pokes: pokes, flight: this.flight, data: gameData});
    this.sendControls();
  } // initData

  shutdown() {
    super.shutdown();
    this.sendWorkerMessage({id: 'reset'});
    if (!this.carry) {
      this.sendEvent(0, {id: 'closeAllAudioBuses'});
    }
  } // shutdown

  /**
   * The demo's events: Escape goes to the menu, any other key, a click or
   * a touch starts a game (★ `$357E`: a key in the original's demo).
   * @returns {boolean} True when the event was the demo's.
   */
  handleDemoEvent(event) {
    var input = this.app.inputEventsManager;
    switch (event.id) {
      case 'keyPress':
        switch (event.key) {
          case 'Escape':
          case 'GamepadExit':
            this.app.setModel('MenuModel');
            return true;
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            input.keysMap[event.key] = this.borderEntity;
            return true;
          case 'Touch':
            input.touchesMap[event.identifier] = this.borderEntity;
            return true;
        }
        this.app.startGame();
        return true;
      case 'keyRelease':
        switch (event.key) {
          case 'Mouse1':
          case 'Mouse2':
          case 'Mouse4':
            if (input.keysMap[event.key] === this.borderEntity) {
              this.app.startGame();
            }
            return true;
          case 'Touch':
            if (input.touchesMap[event.identifier] === this.borderEntity) {
              this.app.startGame();
            }
            return true;
        }
        return true;
      case 'blurWindow':
      case 'changeFlashState':
        return true;
      case 'errorAudioBus':
        this.app.showErrorMessage(event.error, 'reopen');
        return true;
    }
    return false;
  } // handleDemoEvent

  sendWorkerMessage(event) {
    if (this.worker) {
      this.worker.postMessage(event);
    }
  } // sendWorkerMessage

  /**
   * Sets one control and sends the whole state over when it changed.
   * @param {string} action - The control action.
   * @param {boolean} value - Pressed or released.
   */
  setControl(action, value) {
    if (!(action in this.controlsState)) {
      // loudly, not silently: an action that nobody knows is a dead control
      console.error('GameModel: neznámá akce ovládání "'+action+'"');
      return;
    }
    if (this.controlsState[action] === value) {
      return;
    }
    this.controlsState[action] = value;
    this.sendControls();
  } // setControl

  /**
   * Sends the whole control state to the worker, only when it changed since
   * the last message.
   */
  sendControls() {
    var key = JSON.stringify(this.controlsState);
    if (key === this.sentControls) {
      return;
    }
    this.sentControls = key;
    this.sendWorkerMessage(Object.assign({id: 'controls'}, this.controlsState));
  } // sendControls

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }

    if (this.demo) {
      return this.handleDemoEvent(event);
    }

    switch (event.id) {

      case 'changeFlashState':
        this.app.stack.flashState = !this.app.stack.flashState;
        this.sendEvent(330, {id: 'changeFlashState'});
        return true;

      case 'blurWindow':
        this.pauseGame();
        return true;

      case 'continueGame':
        this.sendWorkerMessage({id: 'continue'});
        this.sendEvent(0, {id: 'continueAllAudioBuses'});
        return true;

      case 'releaseTouchAction':
        if (this.heldTaps[event.action]) {
          this.heldTaps[event.action]--;
        }
        this.releaseTouchAction(event.action);
        return true;

      case 'keyPress':
        var key = event.key;
        if (key.length == 1) {
          key = key.toUpperCase();
        }
        switch (key) {
          // The remake binds Escape to a pause panel, as the sibling remakes
          // do — a browser tab that loses focus has to stop somewhere.
          case 'Escape':
          case 'GamepadExit':
            this.pauseGame();
            return true;
          case 'Touch':
            if (this.borderEntity.leftControlEntity && this.borderEntity.leftControlEntity.pointOnEntity(event)) {
              this.app.inputEventsManager.touchesMap[event.identifier] = this.borderEntity.leftControlEntity;
              this.touchStart(event, 'left', this.borderEntity.leftControlEntity);
              return true;
            }
            if (this.borderEntity.rightControlEntity && this.borderEntity.rightControlEntity.pointOnEntity(event)) {
              this.app.inputEventsManager.touchesMap[event.identifier] = this.borderEntity.rightControlEntity;
              this.touchStart(event, 'right', this.borderEntity.rightControlEntity);
              return true;
            }
            break;
          case 'RetryTouch':
            this.setControl(event.action, true);
            return true;
        }
        var action = this.controlAction(key);
        if (action !== false) {
          this.setControl(action, true);
          return true;
        }
        break;

      case 'keyRelease':
        var releasedKey = event.key;
        if (releasedKey.length == 1) {
          releasedKey = releasedKey.toUpperCase();
        }
        if (releasedKey == 'Touch') {
          this.touchEnd(event);
          return true;
        }
        var releasedAction = this.controlAction(releasedKey);
        if (releasedAction !== false) {
          this.setControl(releasedAction, false);
          return true;
        }
        break;

      case 'keyMove':
        if (event.key == 'Touch') {
          this.touchMove(event);
          return true;
        }
        break;

      case 'errorAudioBus':
        this.app.showErrorMessage(event.error, 'reopen');
        return true;
    }

    return false;
  } // handleEvent

  /** pauses the worker and opens the pause menu */
  pauseGame() {
    if (this.desktopEntity.modalEntity || this.gameOver) {
      return;
    }
    this.sendWorkerMessage({id: 'pause'});
    this.sendEvent(0, {id: 'pauseAllAudioBuses'});
    this.desktopEntity.addModalEntity(new PauseGameEntity(this.desktopEntity, 80, 64, 160, 72, 'PAUSE GAME', 'MenuModel'));
  } // pauseGame

  handleWorkerMessage(event) {
    var data = event.data;
    switch (data.id) {
      case 'frame':
        if (this.fps.lastPass !== false && data.pass > this.fps.lastPass) {
          this.fps.ticks += data.pass-this.fps.lastPass;
        }
        this.fps.lastPass = data.pass;
        // how the game stands, for EXIT GAME of the pause
        if (typeof data.percent === 'number') {
          this.standing = {percent: data.percent, steps: data.paces};
        }
        // the room goes to the readout at once, not with the next second
        if (typeof data.room === 'number' && data.room !== this.fps.room) {
          this.fps.room = data.room;
          this.showFps();
        }
        // ★ CPC-M6: what the screen sounds like goes to the firmware (the
        // demo makes no sound of its own: the tune plays, loopModel)
        if (!this.demo) {
          this.app.audioManager.hearFrame(data);
        }
        if (this.gameAreaEntity) {
          this.gameAreaEntity.setFrame(data);
        }
        this.updateBorder(data.border);
        this.fps.messageDraws++;
        this.drawModel();
        this.needDraw = false;
        break;
      case 'demoEnd':
        // ★ `$FD` of the script: the title again, the tune plays on
        if (this.demo && this.app.model === this) {
          this.carry = true;
          this.app.audioManager.carryTune();
          this.app.setModel('DemoTitleModel');
        }
        break;
      case 'result':
        // the game has just found its end — the last life lost, or the game
        // played to its end: the result goes to the hall of fame at once,
        // before the original's screens of the end (operator 2026-12-26);
        // a test flight stores its result too
        if (!this.resultStored) {
          this.resultStored = true;
          this.app.gameResult = {won: !!data.won, percent: data.percent, steps: data.steps};
          this.app.score = data.percent;
          if (data.percent) {
            this.fetchData('saveGame.db', false, {name: this.app.playerName, score: data.percent, paces: data.steps, completed: data.won ? 1 : 0});
          }
        }
        break;
      case 'gameOver':
        // the original's screens of the end are over: its title with the
        // tune, as the original goes (operator 2026-12-26; the remake has
        // no screen of its own here)
        if (!this.gameOver) {
          this.gameOver = true;
          this.app.setModel('MainModel');
        }
        break;
      case 'error':
        console.error(data.message);
        break;
    }
  } // handleWorkerMessage

  /**
   * EXIT GAME of the pause (PauseGameEntity calls it before it leaves for
   * the menu): the game left unfinished goes to the hall of fame as it
   * stands (operator 2026-12-26).
   */
  leaveGame() {
    if (!this.resultStored && this.standing && this.standing.percent) {
      this.resultStored = true;
      this.fetchData('saveGame.db', false, {name: this.app.playerName, score: this.standing.percent, paces: this.standing.steps, completed: 0});
    }
  } // leaveGame

  /** saveGame.db has stored the result: the best score comes back */
  setData(data) {
    if (data.data && data.data.hiScore !== undefined) {
      this.app.hiScore = data.data.hiScore;
    }
  } // setData

  errorData(error) {
  } // errorData

  /**
   * The border as the worker's frame has it (`SCR SET BORDER`).
   * @param {number} border - The colour of the firmware, 0-26.
   */
  updateBorder(border) {
    var color = CPCColor.color(border || 0);
    if (this.borderEntity.bkColor !== color) {
      this.borderEntity.bkColor = color;
      this.desktopEntity.bkColor = color;
    }
  } // updateBorder

  /**
   * Maps a key or gamepad event onto a control action. The keyboard keys are
   * **only** the configured ones (`app.controls.keyboard` — the arrows
   * and SPACE to jump by default, remapped from SETTINGS) and, when the
   * player has enabled the mouse, its configured buttons;
   * the gamepad keys are the fixed names the library gives its buttons.
   * @param {string} key - The event key.
   * @returns {string|false} The action, or false.
   */
  controlAction(key) {
    // a mouse button, when the mouse is enabled in SETTINGS: only a click
    // that no entity has taken (the X of the border, the pause menu) — the
    // input manager keeps `false` in its map for such a button
    var mouse = this.app.controls.mouse;
    if (mouse.enable && this.app.inputEventsManager.keysMap[key] === false) {
      if (key === mouse.left) { return 'left'; }
      if (key === mouse.right) { return 'right'; }
      if (key === mouse.jump) { return 'jump'; }
    }
    var kb = this.app.controls.keyboard;
    var is = (configured) => configured === key
      || (typeof configured === 'string' && configured.length == 1 && configured.toUpperCase() === key);
    if (is(kb.left) || key == 'GamepadLeft') { return 'left'; }
    if (is(kb.right) || key == 'GamepadRight') { return 'right'; }
    if (is(kb.jump) || key == 'GamepadJump' || key == 'GamepadFire' || key == 'GamepadUp') { return 'jump'; }
    return false;
  } // controlAction

  /**
   * What this half of the screen does: the stick or the buttons
   * (controlsOptions.touchscreen.halves). Which half is which is the
   * left-handed / right-handed choice in SETTINGS.
   * @param {string} side - 'left' or 'right'.
   * @returns {Object} {icon, zones}
   */
  touchHalf(side) {
    var ts = this.app.controlsOptions.touchscreen;
    return ts.halves[ts.types[this.app.controls.touchscreen.type][side].half];
  } // touchHalf

  /**
   * Icons into the border: what each half of the screen does. The border draws
   * them only where there is room for them outside the play area.
   */
  showTouchIcons() {
    if (!this.app.controls.touchscreen.supported || !this.borderEntity) {
      return;
    }
    var icons = this.app.controlsOptions.touchscreen.icons;
    this.borderEntity.setGameControlIcons(icons[this.touchHalf('left').icon],
                                          icons[this.touchHalf('right').icon]);
  } // showTouchIcons

  /**
   * The zone of the layout under the finger. `rect` is a fraction of the half,
   * so it is worked out from where on that half the finger is, not from pixels.
   * @param {Object} event - The touch event (x, y).
   * @param {string} side - 'left' or 'right'.
   * @param {Object} entity - The half of the screen (borderEntity).
   * @returns {Object|false} The zone, or false.
   */
  touchZone(event, side, entity) {
    var half = this.touchHalf(side);
    var width = Math.max(entity.width, 1), height = Math.max(entity.height, 1);
    var rx = (event.x-(entity.parentX+entity.x))/width;
    var ry = (event.y-(entity.parentY+entity.y))/height;
    for (var z = 0; z < half.zones.length; z++) {
      var r = half.zones[z].rect;
      if (rx >= r[0] && rx <= r[0]+r[2] && ry >= r[1] && ry <= r[1]+r[3]) {
        return half.zones[z];
      }
    }
    return false;
  } // touchZone

  /**
   * A new touch on a half of the screen. There can be several at once: each
   * keeps its own record in `touchesGameControls` and the control state is
   * their sum, so walking and jumping go together.
   * @param {Object} event - The touch event.
   * @param {string} side - 'left' or 'right'.
   * @param {Object} entity - The half of the screen.
   */
  touchStart(event, side, entity) {
    var zone = this.touchZone(event, side, entity);
    var control = {side: side, entity: entity, action: false,
                   type: zone === false ? 'none' : zone.type,
                   control: zone === false ? false : zone.control,
                   actions: zone === false ? false : zone.actions,
                   tap: zone !== false && zone.type == 'button' && !!zone.tap,
                   since: this.app.now,
                   origin: {x: event.x, y: event.y},
                   at: {x: event.x, y: event.y}};
    this.app.inputEventsManager.touchesGameControls[event.identifier] = control;
    // A button holds its action from the moment the finger lands; the stick
    // does nothing until the finger moves, so a tap on it sends nothing.
    if (zone !== false && zone.type == 'button') {
      control.action = zone.action;
      this.setControl(zone.action, true);
    }
  } // touchStart

  /**
   * The finger came up. A short tap has to be **held**: the worker reads the
   * controls once per pass of the main loop (38 ms), so a tap shorter than
   * one pass would never be seen at all.
   * @param {Object} event - The touch event.
   */
  touchEnd(event) {
    var controls = this.app.inputEventsManager.touchesGameControls;
    var control = controls[event.identifier];
    if (control === undefined) {
      return;
    }
    delete controls[event.identifier];
    if (control.action === false) {
      return;
    }
    var rest = this.app.controlsOptions.touchscreen.tapHoldTime-(this.app.now-control.since);
    if (control.tap && rest > 0) {
      this.heldTaps[control.action] = (this.heldTaps[control.action] || 0)+1;
      this.sendEvent(rest, {id: 'releaseTouchAction', action: control.action});
      return;
    }
    [].concat(control.action).forEach((action) => this.releaseTouchAction(action));
  } // touchEnd

  /**
   * Releases an action, but only when no other finger is still holding it —
   * two fingers on the same action must not cancel each other.
   * @param {string} action - The control action.
   */
  releaseTouchAction(action) {
    if (this.heldTaps[action]) {
      return;
    }
    var controls = this.app.inputEventsManager.touchesGameControls;
    var held = Object.keys(controls).some((id) => controls[id].action !== false
                                                  && [].concat(controls[id].action).indexOf(action) !== -1);
    if (!held) {
      this.setControl(action, false);
    }
  } // releaseTouchAction

  /**
   * Writes the developer readout into the border: the room the worker is
   * in and the four rates of R-045, for instance `#01 FPS:60/25/25/0`.
   */
  showFps() {
    if (!this.fpsEnabled || !this.borderEntity) {
      return;
    }
    var room = this.fps.room === false ? '--' : (this.fps.room < 10 ? '0' : '')+this.fps.room;
    this.borderEntity.setFps('#'+room+' FPS:'+this.fps.rates);
  } // showFps

  /**
   * The finger moved. The stick is **absolute**: the direction is where the
   * finger has moved to from where it landed, with a dead zone of
   * `joystickStep` in the middle. It holds two directions at once, the
   * diagonals.
   * @param {Object} event - The touch event.
   */
  touchMove(event) {
    var controls = this.app.inputEventsManager.touchesGameControls;
    var control = controls[event.identifier];
    if (control === undefined || control.type != 'joystick') {
      return;
    }
    control.at = {x: event.x, y: event.y};
    var step = this.app.controlsOptions.touchscreen.joystickStep;
    var axis = {x: false, y: false};
    if (control.control == 'horizontal' || control.control == 'both') {
      if (event.x-control.origin.x < -step) { axis.x = control.actions.left; }
      if (event.x-control.origin.x > step) { axis.x = control.actions.right; }
    }
    if (control.control == 'vertical' || control.control == 'both') {
      if (event.y-control.origin.y < -step) { axis.y = control.actions.up; }
      if (event.y-control.origin.y > step) { axis.y = control.actions.down; }
    }
    var next = [axis.x, axis.y].filter((action) => action !== false);
    var previous = control.action === false ? [] : [].concat(control.action);
    if (previous.length == next.length && previous.every((action) => next.indexOf(action) !== -1)) {
      return;
    }
    control.action = next.length == 0 ? false : (next.length == 1 ? next[0] : next);
    previous.forEach((action) => {
      if (next.indexOf(action) === -1) {
        this.releaseTouchAction(action);
      }
    });
    next.forEach((action) => this.setControl(action, true));
  } // touchMove

  updateFps(timestamp) {
    if (!this.fpsEnabled) {
      return;
    }
    this.fps.loops++;
    if (this.fps.since === false) {
      this.fps.since = timestamp;
      return;
    }
    var elapsed = timestamp-this.fps.since;
    if (elapsed >= 1000) {
      this.fps.rates = Math.round(this.fps.loops*1000/elapsed)+'/'+Math.round(this.fps.ticks*1000/elapsed)+'/'+Math.round(this.fps.messageDraws*1000/elapsed)+'/'+Math.round(this.fps.loopDraws*1000/elapsed);
      this.showFps();
      this.fps.loops = 0;
      this.fps.ticks = 0;
      this.fps.messageDraws = 0;
      this.fps.loopDraws = 0;
      this.fps.since = timestamp;
    }
  } // updateFps

  loopModel(timestamp) {
    super.loopModel(timestamp);

    if (this.desktopEntity.modalEntity) {
      this.desktopEntity.modalEntity.loopEntity(timestamp);
    }

    // R-045: counted before the needDraw branch; R-037: the loop draws only
    // when no worker message has drawn since its last pass
    this.updateFps(timestamp);
    // ★ the firmware plays the game's sounds by the model's time; in the
    // pause it stands with the worker
    if (this.sound && !this.desktopEntity.modalEntity) {
      this.app.audioManager.playGame(timestamp);
    }
    // ★ the pens with two colours flash by the machine's frames
    if (this.gameAreaEntity && this.gameAreaEntity.flash(timestamp)) {
      this.needDraw = true;
    }
    if (this.needDraw) {
      this.fps.loopDraws++;
      this.drawModel();
    }
    this.needDraw = true;
  } // loopModel

} // GameModel

/** the data files the worker's memory is filled with (db/appData.php) */
GameModel.DATA_FILES = ['cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game'];
/** the main thread's own: the envelopes and the blocks of the sound, and the demo's tune */
GameModel.SOUND_FILES = ['cpc/sound'];
