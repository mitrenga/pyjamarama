// begin code

/**
 * The scene behind the menu of the ZX version (the operator,
 * 2026-12-23, for the menu's new look): the floor and the door in the right
 * wall of room 8, and Wally, who walks from the left edge to the door, gets
 * the boxing glove of the exit's guard there, flies back to the left, sits
 * there for a second, stands up and starts again — for ever.
 *
 * Everything is drawn by the original's own routines over its memory
 * (roomRenderer.js, gameLogic.js): the characters of the floor, the string
 * of the door, Wally's step `$ADBE` and the shapes of the glove as the guard
 * `$BF5D` shows them. ? The flight is the remake's — Wally flies sitting, in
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
    var names = ['zx/roomRenderer.js', 'zx/gameLogic.js'];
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
   * @param {Uint8Array} screen - 6912 bytes of the video memory.
   * @returns {Uint8Array} The same array.
   */
  static raise(screen) {
    var at = (row, line) => ((row & 0x18) << 8) | (line << 8) | ((row & 7) << 5);
    for (var row = 0; row < 24; row++) {
      var from = row+MenuScene.RAISE;
      for (var line = 0; line < 8; line++) {
        if (from < 24) {
          screen.copyWithin(at(row, line), at(from, line), at(from, line)+32);
        } else {
          screen.fill(0, at(row, line), at(row, line)+32);
        }
      }
      if (from < 24) {
        screen.copyWithin(0x1800+row*32, 0x1800+from*32, 0x1800+from*32+32);
      } else {
        screen.fill(0, 0x1800+row*32, 0x1800+row*32+32);
      }
    }
    return screen;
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
   * @returns {Object[]} The frames: `screen` — the video memory of the
   *   scenery, 6912 bytes, the same array in all of them — and `layers`,
   *   what is laid over it in this order: `colour` (an attribute) and
   *   `bytes` ({offset, bits} into the bitmap).
   */
  static compose(GameLogic, files) {
    var logic = MenuScene.logic(GameLogic, files);
    var memory = logic.memory;
    var frames = [];
    // ★ no attribute effects (the operator, 2026-12-23): a frame is the
    // scenery — the same video memory in every frame — and what is laid
    // over it through the ink plane, each in a colour of its own: Wally
    // white, the glove bright red over him. The original XORs both into the
    // video memory, so the screen without the glove against the scenery is
    // Wally and the screen with the glove against the one without is the glove
    var scenery = null;
    var bytes = (screen, without) => {
      var result = [];
      for (var offset = 0; offset < 0x1800; offset++) {
        if (screen[offset] !== without[offset]) {
          result.push({offset: offset, bits: screen[offset] ^ without[offset]});
        }
      }
      return result;
    };
    var shoot = () => {
      var screen = MenuScene.raise(logic.screen());
      var bare = screen;
      if (sprite) {
        glove(sprite);
        bare = MenuScene.raise(logic.screen());
        glove(sprite);
      }
      frames.push({screen: scenery, layers: [
        {colour: MenuScene.WALLY_COLOUR, bytes: bytes(bare, scenery)},
        {colour: MenuScene.GLOVE_COLOUR, bytes: bytes(screen, bare)}
      ]});
    };
    // ★ the original's demo: a step takes no energy (`$FC62`)
    memory[0x8210] = 1;
    // ★ the colour of the room, as the wipe `$E21B` gives it to the rows
    // 5-23 (`$E1F5`): what is XORed in — the glove — has the ink of its cells
    memory.fill(memory[0xE1F5+MenuScene.ROOM], 0x58A0, 0x58A0+0x260);
    // ★ the floor as the frame `$8C65` draws it: the character 1 of the
    // set `$8C4D` along row 23, bright cyan
    logic.setWord(0xC131, 0x8C4D);
    for (var col = 0; col < 0x20; col++) {
      logic.charC100(1, 0x17, col, 0x45);
    }
    // ★ the door as the room `$E539` prints it: a triple x, y, element
    // of the room's list (`$8D2E`), the element a string of `$8CAA`
    var item = (logic.word(0x8D2E+MenuScene.ROOM*2)+1+MenuScene.DOORS*3) & 0xFFFF;
    logic.printE18F(logic.word(0x8CAA+memory[item+2]*2), memory[item+1], memory[item]);

    scenery = MenuScene.raise(logic.screen());

    // Wally at the left edge, facing right (`$EA22`)
    memory[0xAB7A] = MenuScene.LEFT;
    memory[0xAB7B] = MenuScene.LINE;
    logic.standEA22();
    logic.drawAEF8();
    var i;
    for (i = 0; i < MenuScene.REST; i++) {
      shoot();
    }
    // ★ the glove of the guard `$BF5D`: the sprites `$A5`-`$AC` at
    // (`$E8`, `$98`), each XORed out as the next one comes
    var glove = (sprite) => {
      logic.setWord(0xAAEB, (MenuScene.LINE << 8) | MenuScene.GLOVE_X);
      logic.spriteAAF2(sprite);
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
    // ★ the walk: the step `$ADBE` to the right. The glove starts while he
    // still walks (the operator, 2026-12-23): its shape that reaches him
    // comes with his last step, so he does not stand at the door
    // ? he turns his head — the original's second set of shapes, six steps
    // of it from the first shape of a walk on — at a third and at three
    // quarters of the way, not by chance (the operator, 2026-12-23):
    // the turn starts with the walk's first shape nearest to the place; the
    // counter `($AD80)` is at nought only there and until the head is back
    var from = 0;
    var pace = 0;
    var turns = MenuScene.TURNS.map((part) => MenuScene.LEFT+(MenuScene.STOP-MenuScene.LEFT)*part);
    var turned = 0;
    while (memory[0xAB7A] < MenuScene.STOP) {
      from = memory[0xAB7A];
      if (memory[0xF174] === 0 && turned === 1) {
        turns.shift();
      }
      turned = memory[0xF174];
      memory[0xAD80] = turned === 1 || (turns.length > 0 && from >= turns[0]-4*pace) ? 0 : 0xFF;
      memory[0xF16D] = 0x01;
      logic.stepADBE();
      pace = pace || memory[0xAB7A]-from;
      if (pace <= 0 || Math.ceil((MenuScene.STOP-memory[0xAB7A])/pace) <= MenuScene.HIT) {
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
    var steps = Math.ceil((memory[0xAB7A]-MenuScene.LEFT)/MenuScene.FLIGHT);
    var out = 0;
    for (i = 1; i <= steps || sprite !== 0; i++) {
      if (i <= steps) {
        logic.eraseAE3B();
        // ★ he sits, as after the fall `$BEF3`: the sprites `$9D` and `$9E`
        memory[0xF173] = 0;
        memory[0xF174] = 0;
        memory[0xF16F] = 0x9D;
        memory[0xAB7A] = Math.max(MenuScene.LEFT, memory[0xAB7A]-MenuScene.FLIGHT);
        memory[0xAB7B] = MenuScene.LINE-MenuScene.arc(i, steps);
        logic.drawAEF8();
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
MenuScene.DATA_FILES = ['zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game'];
/** a frame of the scene, ms: the worker's tick of the game */
MenuScene.TICK_MS = 40;
/** where Wally starts, where he stops at the door, and the line he walks on */
MenuScene.LEFT = 0x08;
MenuScene.STOP = 0xE0;
MenuScene.LINE = 0x98;
/** where the glove is, and its colour: bright red on black */
MenuScene.GLOVE_X = 0xE8;
MenuScene.GLOVE_COLOUR = 0x42;
/** Wally's colour: white on black, not bright */
MenuScene.WALLY_COLOUR = 0x07;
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
