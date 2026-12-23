// begin code

/**
 * The scene behind the menu of the C64 version (the operator,
 * 2026-12-23, for the menu's new look): the floor and the door in the right
 * wall of room 8, and Wally, who walks from the left edge to the door, gets
 * the boxing glove of the exit's guard there, flies back to the left, sits
 * there for a second, stands up and starts again — for ever.
 *
 * Everything is drawn by the original's own routines over its memory
 * (roomRenderer.js, gameLogic.js): the characters of the floor, the string
 * of the door, Wally's step `$47CA` and the shapes of the glove as the guard
 * `$8167` shows them. ? The flight is the remake's — Wally flies sitting, in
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
    var names = ['c64/roomRenderer.js', 'c64/gameLogic.js'];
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
   * @param {Object} frame - {bank, vic}: the VIC bank (the bitmap at $2000,
   *        its colours at $0C00) and the registers with the sprites' lines.
   * @returns {Object} The same frame.
   */
  static raise(frame) {
    var rows = MenuScene.RAISE;
    frame.bank.copyWithin(0x2000, 0x2000+rows*320, 0x2000+8000);
    frame.bank.fill(0, 0x2000+8000-rows*320, 0x2000+8000);
    frame.bank.copyWithin(0x0C00, 0x0C00+rows*40, 0x0C00+1000);
    frame.bank.fill(0, 0x0C00+1000-rows*40, 0x0C00+1000);
    for (var sprite = 0; sprite < 8; sprite++) {
      frame.vic[sprite*2+1] = (frame.vic[sprite*2+1]-rows*8) & 0xFF;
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
   * @returns {Object[]} The frames: `{bank, vic}` — the bank of the VIC-II
   *          and its registers, as the worker's frames have them
   *          (GameAreaEntity.setFrame).
   */
  static compose(GameLogic, files) {
    var logic = MenuScene.logic(GameLogic, files);
    var memory = logic.memory, vic = logic.vic;
    var frames = [];
    // ? Wally — the sprites 5 and 6 — in the colour of the remake's line
    // under the floor, not in the game's yellow (the operator, 2026-12-23)
    var shoot = () => {
      vic[0x2C] = MenuScene.WALLY_COLOUR;
      vic[0x2D] = MenuScene.WALLY_COLOUR;
      frames.push(MenuScene.raise({bank: memory.slice(0xC000, 0x10000), vic: vic.slice()}));
    };
    // ★ what the program does once after it is loaded: the bitmap mode, the
    // cleared bitmap, the sprites and the shapes that stay in their blocks
    // (the glove's eight in the blocks from 10)
    logic.init0A02();
    // the border of the menu
    vic[0x20] = 0x00;
    // ★ the floor as the frame `$5938` draws it: the character 1 of the
    // set `$667E` along row 23, the colours `$30`
    memory[0x584F] = 0x7E;
    memory[0x5856] = 0x66;
    memory[0x0F] = 0x30;
    for (var x = 0; x < 0x28; x++) {
      logic.char5834(1, x, 0x17);
    }
    // ★ the door as the room `$1F18` prints it: a triple column, row,
    // element of the room's list, the element a string of `$1E3A` / `$1E7C`
    var item = ((memory[0x1EBE+MenuScene.ROOM] | (memory[0x1EDC+MenuScene.ROOM] << 8))+1+MenuScene.DOORS*3) & 0xFFFF;
    var element = memory[item+2];
    memory[0x0B] = memory[0x1E3A+element];
    memory[0x0C] = memory[0x1E7C+element];
    logic.print3D37(memory[item], memory[item+1]);

    // Wally at the left edge, facing right: sprites 5 and 6 (`$42E4`)
    memory[0x4349] = 0x13;
    memory[0x12] = 0x10;
    memory[0x13] = MenuScene.LEFT;
    memory[0x14] = MenuScene.LINE;
    memory[0x8A81] = 0x00;
    logic.wally42E4(0);
    var i;
    for (i = 0; i < MenuScene.REST; i++) {
      shoot();
    }
    // ★ the glove of the guard `$8167`: sprite 4 at (`$E8`, `$98`), red,
    // its shapes in the blocks 10-17
    var block = 0;
    var punch = () => {
      if (block === 0) {
        block = 0x0A;
        logic.position3DF6(0x04, 0xE8, 0x98);
        vic[0x2B] = 0x02;
        vic[0x15] |= 0x10;
      } else {
        block++;
      }
      memory[0xCFFC] = block;
    };
    var reached = () => block >= 0x0A+MenuScene.HIT;
    // ★ the walk: the step `$47CA` to the right. The glove starts while he
    // still walks (the operator, 2026-12-23): its shape that reaches him
    // comes with his last step, so he does not stand at the door
    // ? he turns his head — the original's second set of shapes, six steps
    // of it from the first shape of a walk on — at a third and at three
    // quarters of the way, not by chance (the operator, 2026-12-23):
    // the turn starts with the walk's first shape nearest to the place; the
    // counter `($4788)` is at nought only there and until the head is back
    var from = 0;
    var pace = 0;
    var turns = MenuScene.TURNS.map((part) => MenuScene.LEFT+(MenuScene.STOP-MenuScene.LEFT)*part);
    var turned = 0;
    while (memory[0x13] < MenuScene.STOP) {
      from = memory[0x13];
      if (memory[0x8A81] === 0 && turned === 1) {
        turns.shift();
      }
      turned = memory[0x8A81];
      memory[0x4788] = turned === 1 || (turns.length > 0 && from >= turns[0]-4*pace) ? 0 : 0xFF;
      memory[0x8A7B] = 0x01;
      logic.step47CA();
      pace = pace || memory[0x13]-from;
      if (pace <= 0 || Math.ceil((MenuScene.STOP-memory[0x13])/pace) <= MenuScene.HIT) {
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
    var steps = Math.ceil((memory[0x13]-MenuScene.LEFT)/MenuScene.FLIGHT);
    var out = 0;
    for (i = 1; i <= steps || block !== 0; i++) {
      if (i <= steps) {
        memory[0x13] = Math.max(MenuScene.LEFT, memory[0x13]-MenuScene.FLIGHT);
        memory[0x14] = MenuScene.LINE-MenuScene.arc(i, steps);
        // ★ he sits, as after the fall `$4487`: the blocks 29 and 30
        logic.position3DF6(0x05, memory[0x13], memory[0x14]);
        logic.position3DF6(0x06, memory[0x13], (memory[0x14]+0x10) & 0xFF);
        memory[0xCFFD] = 0x1D;
        memory[0xCFFE] = 0x1E;
      }
      if (block !== 0) {
        if (out === 0 && block < 0x11) {
          memory[0xCFFC] = ++block;
        } else if (++out > MenuScene.GLOVE_OUT) {
          block = block > 0x0A ? block-1 : 0;
          if (block !== 0) {
            memory[0xCFFC] = block;
          } else {
            vic[0x15] &= 0xEF;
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
MenuScene.DATA_FILES = ['c64/rooms', 'c64/sprites', 'c64/panel', 'c64/game'];
/** a frame of the scene, ms: the worker's tick of the game */
MenuScene.TICK_MS = 40;
/** where Wally starts, where he stops at the door, and the line he walks on */
MenuScene.LEFT = 0x07;
MenuScene.STOP = 0xE1;
MenuScene.LINE = 0x98;
/** Wally's colour: light grey, as the remake's line of the menu */
MenuScene.WALLY_COLOUR = 0x0F;
/** ? where on his way Wally turns his head: parts of the way */
MenuScene.TURNS = [1/3, 0.75];
/** the glove's shape that reaches Wally: he stands until it is shown (0 = the first, 7 = the last) */
MenuScene.HIT = 6;
/** ? the flight: points a frame and the height of the arc, lines */
MenuScene.FLIGHT = 8;
MenuScene.ARC = 12;
/** how many character rows higher than in the game the scene is shown */
MenuScene.RAISE = 1;
/** ? how long Wally sits at the left edge after the flight, ms */
MenuScene.SIT_MS = 1000;
/** ? frames Wally stands for at the left edge and frames the glove stays out for */
MenuScene.REST = 12;
MenuScene.GLOVE_OUT = 6;

export default MenuScene;
