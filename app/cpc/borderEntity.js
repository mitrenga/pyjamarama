const { AbstractEntity } = await import('../svision/js/abstractEntity.js?ver='+window.srcVersion);
const { ButtonEntity } = await import('../svision/js/platform/canvas2D/buttonEntity.js?ver='+window.srcVersion);
const { SpriteEntity } = await import('../svision/js/platform/canvas2D/spriteEntity.js?ver='+window.srcVersion);
const { SpriteTool } = await import('../svision/js/spriteTool.js?ver='+window.srcVersion);
const { TextEntity } = await import('../svision/js/platform/canvas2D/textEntity.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * The border of the television around the 320x200 picture of the CPC
 * version: the optional exit (X) button, the two halves used by the touch
 * controls with their icons, the developer-mode banner, the FPS indicator —
 * and the stripes of a tape loader.
 *
 * Its colour is the border ink of the gate array, which the models set
 * through `bkColor`.
 *
 * **The stripes** (`setBorderAnimation`): what a loader does to the border
 * while the tape runs is the loader's own, so the model that plays the tape
 * (tapeLoadingModel.js) says what they look like — the event's `value` is
 * false (none), a name in {@link BorderEntity.STYLES}, or a style of its
 * own: `{colors: [0-26, …], stripeHeight, jitter, random, interval}` — the
 * colours of the firmware (0-26) in the order they alternate (or picked at random),
 * the height of a stripe in pixels, up to how many more a stripe gets at
 * random, and how often the stripes are made anew (50 ms by default). The
 * randomness is decoration outside the simulation, so `Math.random()` is
 * allowed here (METHODOLOGY).
 *
 * ★ **The FPS indicator belongs to the border, not to the picture** (R-045,
 * point 5): the picture is compared with the original byte for byte and
 * text over it would break exactly the gauge the indicator is for.
 *
 * ★ The cross is not a model of its own and knows nothing about pausing:
 * it sends `{id: 'keyPress', key: 'Escape'}`, exactly what the keyboard
 * sends, so the model has **one** way in and the touchscreen has the key a
 * keyboard has not got.
 *
 * The shape is the C64 version's.
 */
export class BorderEntity extends AbstractEntity {

  /**
   * @param {boolean} enableExit - Whether the cross is in the border.
   * @param {boolean} enableGameControls - Whether the two halves of the
   *        touchscreen are there (`controls.touchscreen.supported`).
   */
  constructor(enableExit, enableGameControls) {
    super(null, 0, 0, 0, 0, false, false);
    this.id = 'BorderEntity';

    this.enableExit = enableExit;
    this.enableGameControls = !!enableGameControls;
    this.escapeEntity = null;
    this.escapeScale = 2;
    /**
     * The two halves of the whole television (border included): the model
     * binds a touch to the one it landed on, so that the input manager keeps
     * sending `keyMove` for it — ★ a touch bound to nothing gets no moves at
     * all (`InputEventsManager.eventTouchMove`), and a stick without moves
     * never leaves its centre.
     */
    this.leftControlEntity = null;
    this.rightControlEntity = null;
    /** an icon of what each half does, drawn **in the border only**, never over the picture */
    this.leftIconEntity = null;
    this.rightIconEntity = null;
    this.gameControlIcons = false;
    this.devModeNameEntity = null;
    this.fpsEntity = null;

    /** the style of the loader's stripes, or false (setBorderAnimation) */
    this.animation = false;
    /** the stripes as they are painted: [{y, height, color}], made anew every interval */
    this.stripes = [];
    /** which colour the top stripe starts with; moves on with every interval */
    this.phase = 0;
    /**
     * Stripes given line by line, or false: [{line, height, color}] with
     * `line` counted from the first line of the picture (negative in the top
     * border) and `color` 0-26. They go over the whole width; a model that
     * has the screen off leaves its desktop transparent and they show
     * through (★ the loader of this tape leaves the border alone).
     */
    this.lines = false;
  } // constructor

  init() {
    super.init();

    if (this.enableExit) {
      if (this.app.layout.ratio > 2) {
        this.escapeScale = 1;
      }
      this.escapeEntity = new ButtonEntity(this, this.app.fonts.cpcFonts8x8,
        0, 0, this.escapeScale*8, this.escapeScale*8, 'X',
        {id: 'keyPress', key: 'Escape'}, [], false, false,
        {scale: this.escapeScale, clickColor: '#7a7a7aff'});
      this.addEntity(this.escapeEntity);
    }

    if (this.enableGameControls) {
      this.leftControlEntity = new AbstractEntity(this, 0, 0, 0, 0, false, false);
      this.addEntity(this.leftControlEntity);
      this.rightControlEntity = new AbstractEntity(this, 0, 0, 0, 0, false, false);
      this.addEntity(this.rightControlEntity);

      this.leftIconEntity = new SpriteEntity(this, 0, 0, CPCColor.color(26), false, 0, 0);
      this.leftIconEntity.hide = true;
      this.addEntity(this.leftIconEntity);
      this.rightIconEntity = new SpriteEntity(this, 0, 0, CPCColor.color(26), false, 0, 0);
      this.rightIconEntity.hide = true;
      this.addEntity(this.rightIconEntity);
    }

    // R-045: the indicator is in the border, the picture stays the game's
    if (typeof this.app.devModeName === 'string') {
      this.fpsEntity = new TextEntity(this, this.app.fonts.fonts5x5, 0, 0, 140, 7,
                                      '', CPCColor.color(24), false, {margin: 1});
      this.addEntity(this.fpsEntity);
    }

    // `devModeName` is a string or nothing: `undefined !== false` is true, so
    // the type is checked rather than the value
    if (typeof this.app.devModeName === 'string') {
      this.devModeNameEntity = new TextEntity(this, this.app.fonts.fonts5x5, 0, -7, 100, 7, '', false, false, {margin: 1});
      var cfgLen = this.app.devModeName.indexOf('}');
      this.devModeNameEntity.setText(this.app.devModeName.substring(cfgLen+1));
      var cfg = null;
      try {
        cfg = JSON.parse(this.app.devModeName.substring(1, cfgLen+1));
        Object.keys(cfg).forEach((item) => {
          this.devModeNameEntity[item] = cfg[item];
        });
      } catch (error) {
        console.error(error.message);
      }
      if (!cfg || !('width' in cfg)) {
        this.devModeNameEntity.width = this.devModeNameEntity.lineWidth(this.devModeNameEntity.text)+2;
      }
      this.addEntity(this.devModeNameEntity);
    }
  } // init

  drawEntity() {
    super.drawEntity();
    if (this.escapeEntity) {
      // ★ The cross has to be legible on whatever the border is: white on a
      // dark border, black on a light one. The game's own border is black,
      // the menu's is white — both happen, and the colour is read off the
      // border itself rather than told to it, because every model sets
      // `bkColor` already and none of them knows about crosses.
      var penColor = CPCColor.color(this.lightBorder() ? 0 : 26);
      if (this.escapeEntity.penColor !== penColor) {
        this.escapeEntity.setPenColor(penColor);
      }
      // the icons the same way: legible on whatever the border is
      [this.leftIconEntity, this.rightIconEntity].forEach((icon) => {
        if (icon && icon.penColor !== penColor) { icon.setPenColor(penColor); }
      });
    }
    if (this.animation !== false) {
      if (this.stripes.length == 0) {
        this.makeStripes();
      }
      for (var s = 0; s < this.stripes.length; s++) {
        this.app.layout.paintRect(this.app.stack.ctx, 0, this.stripes[s].y, this.width, this.stripes[s].height, this.stripes[s].color);
      }
    }
    if (this.lines !== false) {
      var top = this.model.borderHeight;
      for (var l = 0; l < this.lines.length; l++) {
        var from = Math.max(0, top+this.lines[l].line);
        var to = Math.min(this.height, top+this.lines[l].line+this.lines[l].height);
        if (to > from) {
          this.app.layout.paintRect(this.app.stack.ctx, 0, from, this.width, to-from, CPCColor.color(this.lines[l].color));
        }
      }
    }
    this.drawSubEntities();
  } // drawEntity

  /**
   * The stripes of the loader over the whole height of the border, by the
   * style in `animation`.
   */
  makeStripes() {
    var style = this.animation;
    var colors = style.colors;
    var pick = () => Math.floor(Math.random()*colors.length);
    var color = style.random ? pick() : this.phase%colors.length;
    var y = 0;
    this.stripes = [];
    while (y < this.height) {
      var height = Math.max(1, style.stripeHeight || 1);
      if (style.jitter) {
        height += Math.round(Math.random()*style.jitter);
      }
      height = Math.min(height, this.height-y);
      this.stripes.push({y: y, height: height, color: CPCColor.color(colors[color])});
      y += height;
      color = style.random ? pick() : (color+1)%colors.length;
    }
  } // makeStripes

  /**
   * The style an event asks for: an object as it is, a name out of
   * {@link BorderEntity.STYLES}, anything else none.
   * @param {Object|string|false} value - The event's value.
   * @returns {Object|false} The style, or false.
   */
  static style(value) {
    if (typeof value === 'string') {
      value = BorderEntity.STYLES[value];
    }
    return (value && Array.isArray(value.colors) && value.colors.length) ? value : false;
  } // style

  /**
   * The touch-control icons of the two halves of the screen
   * (`controlsOptions.touchscreen.icons`, `GameModel.showTouchIcons`).
   * @param {Object|false} left - The left half's icon.
   * @param {Object|false} right - The right half's icon.
   */
  setGameControlIcons(left, right) {
    if (!this.enableGameControls) { return; }
    this.gameControlIcons = !!(left && right);
    [{entity: this.leftIconEntity, icon: left},
     {entity: this.rightIconEntity, icon: right}].forEach((item) => {
      if (item.icon) {
        item.entity.setGraphicsData('compressedSpriteData' in item.icon
                                    ? SpriteTool.decode(item.icon.compressedSpriteData)
                                    : item.icon);
      }
    });
    this.layoutGameControlIcons();
  } // setGameControlIcons

  /**
   * Places the icons in the border: when the side border is
   * wide enough (a phone on its side), each goes beside its half; when the
   * bottom one is tall enough (a phone upright), both go under the picture.
   * Otherwise they are not drawn — never over the game.
   */
  layoutGameControlIcons() {
    if (!this.enableGameControls || !this.leftIconEntity || this.model == null) { return; }
    var icons = [this.leftIconEntity, this.rightIconEntity];
    if (!this.gameControlIcons || icons.some((icon) => icon.width == 0)) {
      icons.forEach((icon) => { icon.hide = true; });
      return;
    }
    var margin = 2;
    var beside = Math.max(...icons.map((icon) => icon.width))+2*margin;
    var below = Math.max(...icons.map((icon) => icon.height))+2*margin;
    if (this.model.borderWidth >= beside) {
      icons.forEach((icon, i) => {
        icon.x = (i == 0 ? 0 : this.width-this.model.borderWidth)
                 +Math.floor((this.model.borderWidth-icon.width)/2);
        icon.y = Math.floor((this.height-icon.height)/2);
        icon.hide = false;
      });
    } else if (this.model.borderHeight >= below) {
      var top = this.height-this.model.borderHeight;
      icons.forEach((icon, i) => {
        icon.x = Math.floor(this.width*(1+2*i)/4-icon.width/2);
        icon.y = top+Math.floor((this.model.borderHeight-icon.height)/2);
        icon.hide = false;
      });
    } else {
      icons.forEach((icon) => { icon.hide = true; });
    }
  } // layoutGameControlIcons

  /**
   * What the dev-mode indicator says: how many frames a second the model
   * **draws**, and how many `frame` messages a second come from the worker.
   * ★ Without it there is no telling whether the picture keeps step with
   * the world or is redrawn for nothing (R-037).
   * @param {string} text - For instance `#01 FPS:60/50/50/10`.
   */
  setFps(text) {
    // `setText` notices by itself that nothing changed and keeps the cache
    if (this.fpsEntity) { this.fpsEntity.setText(text); }
  } // setFps

  /**
   * Whether the border is one of the light colours, out of the hex the
   * library paints the border with.
   * @returns {boolean} True when black is the legible pen on it.
   */
  lightBorder() {
    var hex = typeof this.bkColor === 'string' ? this.bkColor.replace('#', '') : '';
    if (hex.length < 6) { return false; }
    var r = parseInt(hex.substring(0, 2), 16),
        g = parseInt(hex.substring(2, 4), 16),
        b = parseInt(hex.substring(4, 6), 16);
    return (0.299*r + 0.587*g + 0.114*b) >= 128;
  } // lightBorder

  handleEvent(event) {
    if (super.handleEvent(event)) {
      return true;
    }
    switch (event.id) {
      case 'setBorderAnimation':
        var running = this.animation !== false;
        this.animation = BorderEntity.style(event.value);
        this.stripes = [];
        if (this.animation !== false && !running) {
          this.sendEvent(0, this.animation.interval || 50, {id: 'moveStripes'});
        }
        return true;
      case 'moveStripes':
        // the stripes are made anew in drawEntity(); the clock stops with the animation
        this.stripes = [];
        if (this.animation !== false) {
          this.phase++;
          this.sendEvent(0, this.animation.interval || 50, {id: 'moveStripes'});
        }
        return true;
      case 'resizeModel':
        this.stripes = [];
        if (this.escapeEntity) {
          // in the bottom border when there is one, otherwise just outside
          // the picture's top right corner
          if (this.model.borderHeight < this.escapeScale*8) {
            this.escapeEntity.x = this.model.borderWidth+this.model.desktopEntity.width;
            this.escapeEntity.y = this.model.borderHeight;
          } else {
            this.escapeEntity.x = this.model.borderWidth+this.model.desktopEntity.width-this.escapeScale*8;
            this.escapeEntity.y = this.model.borderHeight-this.escapeScale*8;
          }
        }
        if (this.enableGameControls) {
          var w = Math.floor(this.width/2);
          this.leftControlEntity.x = 0;
          this.leftControlEntity.y = 0;
          this.leftControlEntity.width = w;
          this.leftControlEntity.height = this.height;
          this.rightControlEntity.x = this.width-w;
          this.rightControlEntity.y = 0;
          this.rightControlEntity.width = w;
          this.rightControlEntity.height = this.height;
          this.layoutGameControlIcons();
        }
        if (this.fpsEntity) {
          // bottom left in the border, under the picture; at the top when there is no room below
          this.fpsEntity.x = 1;
          this.fpsEntity.y = this.model.borderHeight >= 7
            ? this.height-this.model.borderHeight : 0;
        }
        if (this.devModeNameEntity) {
          this.devModeNameEntity.x = Math.floor((this.width-this.devModeNameEntity.width)/2);
          this.devModeNameEntity.y = Math.max(Math.floor((this.app.model.borderHeight-this.devModeNameEntity.height)/2), 0);
        }
        break;
    }
    return false;
  } // handleEvent

} // BorderEntity

/**
 * Styles of the loader's stripes by name; a model may pass a style of its
 * own instead (see the class comment).
 */
BorderEntity.STYLES = {
  // ★ the firmware's own cassette routines flash nothing and neither does the tape's loader; the
  // style is here for a model that wants stripes all the same: blue and yellow, as the Spectrum's
  noise: {colors: [1, 24], stripeHeight: 1, jitter: 5, random: true}
};
