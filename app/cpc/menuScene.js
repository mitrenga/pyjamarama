// begin code

/**
 * The scene behind the menu of the CPC version (the operator,
 * 2026-12-23, for the menu's new look): the floor and the door in the right
 * wall of room 8, and Wally, who walks from the left edge to the door, gets
 * the boxing glove of the exit's guard there, flies back to the left, sits
 * there for a second, stands up and starts again — for ever.
 *
 * Everything is drawn by the original's own routines over its memory
 * (roomRenderer.js, gameLogic.js): the characters of the floor, the string
 * of the door, Wally's step `$5B54` and the shapes of the glove as the guard
 * `$4023` shows them. ? The flight is the remake's — Wally flies sitting, in
 * the shape he sits in after the guard's push: the original pushes him back
 * a few points and lets him drop.
 *
 * The scene is the same every time round, so it is **played once into a
 * list of frames** ({@link MenuScene.compose}) and the menu shows them one
 * after another ({@link MenuScene.frameAt}).
 *
 * roomRenderer.js and gameLogic.js are classic scripts of the worker
 * (R-001) and cannot be imported here, so {@link MenuScene.loadLogic}
 * fetches their text — they are in the `standalone` list of
 * config/compile.json, where the worker gets them too — and evaluates it;
 * compose() takes the class and the data files and has no DOM, so the tools
 * can call it with the class they load themselves.
 */
export class MenuScene {

  /**
   * The class GameLogic out of the worker's scripts.
   * @param {AbstractApp} app - For `importPath`.
   * @returns {Promise<Function>}
   */
  static async loadLogic(app) {
    var text = '';
    var names = ['cpc/roomRenderer.js', 'cpc/gameLogic.js'];
    for (var i = 0; i < names.length; i++) {
      var response = await fetch(app.importPath+'/'+names[i]+'?ver='+window.srcVersion);
      if (!response.ok) {
        throw new Error('MenuScene: '+names[i]+' '+response.status);
      }
      text += await response.text()+'\n';
    }
    return new Function(text+'return GameLogic;')();
  } // loadLogic

  /**
   * The game's logic over an empty memory with the data files in their
   * places.
   * @param {Function} GameLogic - The class.
   * @param {Object} files - The data files by their keys.
   * @returns {GameLogic}
   */
  static logic(GameLogic, files) {
    var logic = new GameLogic(new Uint8Array(0x10000));
    MenuScene.DATA_FILES.forEach((key) => {
      var file = files[key];
      if (!file || !file.segments) {
        throw new Error('MenuScene: the data file '+key+' is missing');
      }
      logic.load(file.segments);
      // the state the original keeps in the operands of its instructions
      (file.operands || []).concat(file.state || []).forEach((pair) => {
        logic.memory[pair[0]] = pair[1];
      });
    });
    // ? Wally's eyes: the scene is played once, so its chance is fixed
    var seed = 0x2F;
    logic.random = function() {
      seed = (seed*5+1) & 0xFF;
      return seed;
    };
    return logic;
  } // logic

  /**
   * The picture of the scene MenuScene.RAISE character rows higher than the
   * game draws it (the operator, 2026-12-23: the floor 8 pixels up, the
   * remake's line under it). The rows are moved inside the frame, the
   * entity of the scene stays where the game's screen is; the rows that
   * come in at the bottom are empty.
   * @param {Object} frame - {video, …}: the video memory, 25 rows of 80
   *        bytes in each of the eight planes of $800 bytes.
   * @returns {Object} The same frame.
   */
  static raise(frame) {
    var rows = MenuScene.RAISE;
    for (var line = 0; line < 8; line++) {
      var plane = line*0x800;
      frame.video.copyWithin(plane, plane+rows*80, plane+2000);
      frame.video.fill(0, plane+2000-rows*80, plane+2000);
    }
    return frame;
  } // raise

  /**
   * The line Wally is on in the flight: an arc MenuScene.ARC lines high
   * over the line he walks on.
   * @param {number} step - 1 to steps.
   * @param {number} steps - How many steps the flight has.
   * @returns {number} How many lines up.
   */
  static arc(step, steps) {
    var t = step/steps;
    return Math.round(MenuScene.ARC*4*t*(1-t));
  } // arc

  /**
   * The frame to show at a time.
   * @param {Object[]} frames - compose().
   * @param {number} ms - The time since the scene started.
   * @returns {number} The index.
   */
  static frameAt(frames, ms) {
    return Math.floor(ms/MenuScene.TICK_MS)%frames.length;
  } // frameAt

  /**
   * Plays the scene once round.
   * @param {Function} GameLogic - The class.
   * @param {Object} files - The data files by their keys.
   * @returns {Object[]} The frames: `{video, mode, inks, border}`, as the
   *          worker's frames have them (GameAreaEntity.setFrame).
   */
  static compose(GameLogic, files) {
    var logic = MenuScene.logic(GameLogic, files);
    var memory = logic.memory;
    var frames = [];
    // ? Wally — the pens 8 to 15, the game's bright yellow — in the colour of
    // the remake's line under the floor (the operator, 2026-12-23)
    var shoot = () => {
      var inks = logic.inks.slice().fill(MenuScene.WALLY_COLOUR, 8);
      frames.push(MenuScene.raise({video: logic.video(), mode: logic.mode, inks: inks, border: logic.border}));
    };
    // ★ what the program does once after it is loaded: the unpacked
    // character sets, mode 0 and the sixteen pens
    logic.init2000();
    // ★ the two pens the room `$4457` sets before it builds
    logic.setInkBC32(1, 0x18, 0x18);
    logic.setInkBC32(5, 0x12, 0x12);
    // ★ the floor as the frame `$2C5C` draws it: the character 1 of the
    // set `$2C3C`, twenty of them along the line `$B8`
    logic.setWord(0x5E79, 0x2C3C);
    for (var b = 0x14, e = 0; b > 0; b--) {
      logic.char5E5D(1, 0x08, 0xB8, e);
      e = (e+8) & 0xFF;
    }
    // ★ the door as the room `$4457` prints it: a triple x, y, element
    // of the room's list (`$2D4A`), the element a string of `$2CB6`,
    // entered with twice its number as the colour
    var item = (logic.word(0x2D4A+MenuScene.ROOM*2)+1+MenuScene.DOORS*3) & 0xFFFF;
    var c = (memory[item+2]*2) & 0xFF;
    logic.print5F55(logic.word(0x2CB6+c), c, memory[item+1], memory[item]);

    // Wally at the left edge, facing right (`$49AC`), XORed in (`$5815`)
    logic.setWord(0x5873, (MenuScene.LINE << 8) | MenuScene.LEFT);
    logic.enter49AC();
    logic.wally5815();
    var i;
    for (i = 0; i < MenuScene.REST; i++) {
      shoot();
    }
    // ★ the glove of the guard `$4023`: the shapes `$A5`-`$AC` at
    // (`$8C`, `$98`), 16 pixels wide in the mask `$88`, each XORed out as
    // the next one comes
    var glove = (sprite) => {
      logic.width(8);
      memory[0x21E9] = 0x88;
      logic.setWord(0x5C23, 0x988C);
      logic.sprite213F(sprite);
      logic.width(6);
      memory[0x21E9] = 0x82;
    };
    var sprite = 0;
    var punch = () => {
      if (sprite === 0) {
        sprite = 0xA5;
      } else {
        glove(sprite++);
      }
      glove(sprite);
    };
    var reached = () => sprite >= 0xA5+MenuScene.HIT;
    // ★ the walk: the step `$5B54` to the right. The glove starts while he
    // still walks (the operator, 2026-12-23): its shape that reaches him
    // comes with his last step, so he does not stand at the door
    // ? he turns his head — the original's second set of shapes, six steps
    // of it from the first shape of a walk on — at a third and at three
    // quarters of the way, not by chance (the operator, 2026-12-23):
    // the turn starts with the walk's first shape nearest to the place; the
    // counter `($5B0C)` is at nought only there and until the head is back
    var from = 0;
    var pace = 0;
    var turns = MenuScene.TURNS.map((part) => MenuScene.LEFT+(MenuScene.STOP-MenuScene.LEFT)*part);
    var turned = 0;
    while (memory[0x5873] < MenuScene.STOP) {
      from = memory[0x5873];
      if (memory[0x51B9] === 0 && turned === 1) {
        turns.shift();
      }
      turned = memory[0x51B9];
      memory[0x5B0C] = turned === 1 || (turns.length > 0 && from >= turns[0]-4*pace) ? 0 : 0xFF;
      memory[0x51B2] = 1;
      logic.walk5B54();
      pace = pace || memory[0x5873]-from;
      if (pace <= 0 || Math.ceil((MenuScene.STOP-memory[0x5873])/pace) <= MenuScene.HIT) {
        punch();
      }
      shoot();
    }
    while (!reached()) {
      punch();
      shoot();
    }
    // ? the flight back to the left edge; the glove goes on to its last
    // shape, stays out and goes back in
    var steps = Math.ceil((memory[0x5873]-MenuScene.LEFT)/MenuScene.FLIGHT);
    var out = 0;
    for (i = 1; i <= steps || sprite !== 0; i++) {
      if (i <= steps) {
        // `$5C26` takes Wally off the screen
        var hl = logic.wally5C26();
        // ★ he sits, as after the fall `$3FB9`: the shapes `$50` and `$51`
        memory[0x51B8] = 0;
        memory[0x51B9] = 0;
        memory[0x51B4] = 0x50;
        var x = Math.max(MenuScene.LEFT, (hl & 0xFF)-MenuScene.FLIGHT);
        logic.setWord(0x5873, ((MenuScene.LINE-MenuScene.arc(i, steps)) << 8) | x);
        logic.wally5815();
      }
      if (sprite !== 0) {
        if (out === 0 && sprite < 0xAC) {
          glove(sprite);
          glove(++sprite);
        } else if (++out > MenuScene.GLOVE_OUT) {
          glove(sprite);
          sprite = sprite > 0xA5 ? sprite-1 : 0;
          if (sprite !== 0) {
            glove(sprite);
          }
        }
      }
      shoot();
    }
    // he sits at the left edge for MenuScene.SIT_MS from his landing on; the
    // first frame of the next round has him standing again
    for (var sat = i-1-steps; sat*MenuScene.TICK_MS < MenuScene.SIT_MS; sat++) {
      shoot();
    }
    return frames;
  } // compose

} // MenuScene

/** the room the scene is taken from */
MenuScene.ROOM = 8;
/** which item of the room's list is the door in the right wall (after the `$F5` of the frame); item 0 are the four switches of the lift */
MenuScene.DOORS = 5;
/** the data files the routines need */
MenuScene.DATA_FILES = ['cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game'];
/** a frame of the scene, ms: the worker's tick of the game */
MenuScene.TICK_MS = 60;
/** where Wally starts, where he stops at the door, and the line he walks on */
MenuScene.LEFT = 0x04;
MenuScene.STOP = 0x88;
MenuScene.LINE = 0x98;
/** Wally's colour: white (13 of the 27), as the remake's line of the menu */
MenuScene.WALLY_COLOUR = 13;
/** ? where on his way Wally turns his head: parts of the way */
MenuScene.TURNS = [1/3, 0.75];
/** the glove's shape that reaches Wally: he stands until it is shown (0 = the first, 7 = the last) */
MenuScene.HIT = 5;
/** ? the flight: points a frame and the height of the arc, lines */
MenuScene.FLIGHT = 6;
MenuScene.ARC = 12;
/** how many character rows higher than in the game the scene is shown */
MenuScene.RAISE = 1;
/** ? how long Wally sits at the left edge after the flight, ms */
MenuScene.SIT_MS = 1000;
/** ? frames Wally stands for at the left edge and frames the glove stays out for */
MenuScene.REST = 12;
MenuScene.GLOVE_OUT = 6;

export default MenuScene;
