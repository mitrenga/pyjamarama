const { SceneryModel } = await import('./sceneryModel.js?ver='+window.srcVersion);
const { MenuModel } = await import('./menuModel.js?ver='+window.srcVersion);
const { MenuEntity } = await import('../svision/js/platform/canvas2D/menuEntity.js?ver='+window.srcVersion);
const { DialogTheme } = await import('../svision/js/platform/canvas2D/dialogs/dialogTheme.js?ver='+window.srcVersion);
const { MachineIcons } = await import('../machineIcons.js?ver='+window.srcVersion);
const { CPCColor } = await import('../svision/js/platform/canvas2D/cpc/cpcColor.js?ver='+window.srcVersion);
// begin code

/**
 * SWITCH TO of the CPC version as a screen of its own on the background of SceneryModel (the
 * operator, 2026-12-25; a submenu in the menu's place before): the heading
 * in the colour SETTINGS has, under it a menu with the other versions of
 * the game by their full names, and at the bottom CANCEL and OK where
 * PLAYER NAME has them. Between the menu and the buttons is the picture of
 * the machine under the bar (machineIcons.js), in the middle of the panel.
 *
 * The menu only chooses: the arrows, a click and a touch move its bar. OK
 * (Enter, GamepadOK) switches to the version under the bar — the cookie is
 * written and the page restarts on it (AbstractApp.switchPlatform, R-065);
 * CANCEL (Escape, GamepadExit) goes back to the menu, the cursor on
 * SWITCH TO.
 */
export class SwitchModel extends SceneryModel {

  constructor(app) {
    super(app);
    this.id = 'SwitchModel';

    this.menuEntity = null;
    // the pictures of the machines, one an item (or null), and the item whose picture shows
    this.iconEntities = [];
    this.shownIcon = -1;
    // the other versions, in the server's order
    var platforms = Array.isArray(window.appPlatforms) ? window.appPlatforms : [];
    this.items = platforms.filter((platform) => platform !== window.appPlatformName).map((platform) => {
      return {t1: MenuModel.PLATFORM_NAMES[platform] || String(platform).toUpperCase(), platform: platform};
    });
  } // constructor

  initPanel(panel, w, h) {
    var fonts = this.panelFonts();
    this.addTitle(['SWITCH TO'], false, {penColor: SceneryModel.CHOICE_COLOR});
    // the rows as the menu has them with seven items; the bar in the
    // heading's colour, the text black on it
    var options = {
      fonts: fonts,
      leftMargin: 4,
      rightMargin: 4,
      topMargin: 0,
      itemHeight: 14,
      itemPitch: SwitchModel.PITCH,
      t1LeftMargin: 3,
      t1TopMargin: 3,
      textColor: CPCColor.brightWhite,
      selectionTextColor: CPCColor.black,
      selectionBarColor: SceneryModel.CHOICE_COLOR,
      hoverColor: '#404040ff',
      selectionHoverColor: false,
      clickColor: '#606060ff',
      selectionClickColor: false,
      selection: 0
    };
    this.menuEntity = new MenuEntity(panel, 0, SceneryModel.TOP, w, this.items.length*SwitchModel.PITCH, false, options, this, this.getMenuData);
    panel.addEntity(this.menuEntity);

    // the pictures of the machines in the middle of the space between the
    // menu and the buttons; only the one of the row under the bar shows
    // (the buttons here sit at the bottom edge of the desktop, not a row
    // over it as on the other screens)
    var top = SceneryModel.TOP+this.items.length*SwitchModel.PITCH;
    var bottom = h-SwitchModel.BUTTONS_FOOT-(fonts.charsHeight+8);
    this.iconEntities = this.items.map((item) => {
      if (!MachineIcons.has(item.platform)) {
        return null;
      }
      var size = MachineIcons.size(item.platform);
      var icon = MachineIcons.entity(panel, item.platform, Math.floor((w-size.width)/2), top+Math.floor((bottom-top-size.height)/2), SwitchModel.DRAWING);
      icon.hide = true;
      panel.addEntity(icon);
      return icon;
    });
    this.showIcon();

    // CANCEL and OK as PLAYER NAME has them: as wide as CANCEL plus 15, OK
    // 3 px from the right edge, CANCEL 2 px left of it. OK has no keys of
    // its own — Enter is the model's (handleEvent), or the menu would take it
    var width = DialogTheme.textWidth(fonts, 'CANCEL')+15;
    var theme = this.app.dialogProperties.theme;
    [this.addButton(-(3+width+2), width, 'CANCEL', {id: 'closeSwitch'}, ['Escape', 'GamepadExit'], theme.dangerButtonColor, theme.buttonPenColor),
     this.addButton(-3, width, 'OK', {id: 'switchOK'}, [], theme.okButtonColor, theme.buttonPenColor)].forEach((button) => {
      button.y = h-SwitchModel.BUTTONS_FOOT-button.height;
    });
  } // initPanel

  /**
   * Shows the picture of the machine under the menu's bar, hides the others.
   */
  showIcon() {
    var selection = this.menuEntity ? this.menuEntity.selection : 0;
    if (selection === this.shownIcon) {
      return;
    }
    this.shownIcon = selection;
    this.iconEntities.forEach((icon, row) => {
      if (icon) {
        icon.hide = row !== selection;
      }
    });
  } // showIcon

  loopScreen(timestamp) {
    // the menu moves its bar by itself (keys, mouse, touch): the picture follows
    this.showIcon();
  } // loopScreen

  getMenuData(self, key, row) {
    switch (key) {
      case 'numberOfItems':
        return self.items.length;
      case 't1':
        return self.items[row].t1;
      case 't2':
        return '';
      case 'penColor':
        return false;
      case 'event':
        // a click on a row only chooses it
        return {id: 'chooseVersion'};
    }
    return false;
  } // getMenuData

  handleEvent(event) {
    // Enter is OK, whatever the menu would do with it
    if (event.id == 'keyPress' && (event.key == 'Enter' || event.key == 'GamepadOK')) {
      return this.handleEvent({id: 'switchOK'});
    }
    if (super.handleEvent(event)) {
      return true;
    }

    switch (event.id) {
      case 'chooseVersion':
        return true;

      case 'switchOK':
        // the version under the bar; the page restarts and boots on it
        var item = this.items[this.menuEntity ? this.menuEntity.selection : 0];
        if (item) {
          this.app.switchPlatform(item.platform);
        }
        return true;

      case 'closeSwitch':
        this.app.setModel('MenuModel');
        return true;
    }

    return false;
  } // handleEvent

} // SwitchModel

/** the colours of a machine's line drawing (machineIcons.js): its lines, its grey areas and the four stripes of the ZX Spectrum */
SwitchModel.DRAWING = {line: CPCColor.brightWhite, fill: CPCColor.white, red: CPCColor.brightRed, yellow: CPCColor.brightYellow, green: CPCColor.brightGreen, cyan: CPCColor.brightCyan, blue: CPCColor.brightBlue};

/** CANCEL and OK are this far over the bottom edge of the desktop */
SwitchModel.BUTTONS_FOOT = 2;

/** the rows of the menu are this far apart */
SwitchModel.PITCH = 15;

export default SwitchModel;
