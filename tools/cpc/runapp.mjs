#!/usr/bin/env node
/**
 * Kostra aplikace verze CPC bez prohlížeče: modely se postaví, menu má
 * položku PLATFORM, dialogy se otevřou a zavřou, LOAD TAPE projde celý.
 *
 *   ./tools/cpc/runapp.mjs
 *
 * `app/cpc/*.js` se načtou v Node s atrapami prohlížeče (`localStorage`,
 * `document`, `Worker`, plátno) a aplikace se krokuje ručně. **Metody
 * svision se nenahrazují** – běží knihovna, jak je. Kontroluje se:
 *
 * - start: `CPCBootModel`, bez dat chybový panel, s daty `MenuModel`
 * - menu: osm položek, šestá `SWITCH TO` s hodnotou `ZX OR C64`, další
 *   platforma v pořadí serveru (ZX → C64 → CPC → ZX); texty vlevo nahoře
 * - scéna za menu (`menuScene.js`): snímky proti scéně přehrané třídami,
 *   které si nástroj načte sám, podlaha, menu ukazuje snímek podle času
 *   dokola, pod dialogem scéna stojí
 * - dialogy SOUNDS / SETTINGS / PLAYER NAME, okno gesta pro zvuk, ABOUT,
 *   HALL OF FAME, GAME OVER
 * - **START GAME**: titulka originálu s hudbou (`mainModel.js`) – obraz ze
 *   `screenComposer.js`, hudba po setinách (`audioManager.js` `playTune` proti
 *   `titleTune.js`), po `TITLE_WAIT_MS` ukázková hra (`GameModel` s `demo`),
 *   hudba přechází mezi modely, po `demoEnd` zase titulka, klávesa → hra
 * - hra: `init` workeru (semínko, `passMs`, data), snímek do `GameAreaEntity`
 *   (videopaměť, režim, pera, rámeček), ovládání, pauza
 * - zvuk: ukázka hlasitosti = začátek hudby jako skript čipu, převod
 *   mikrosekund na vzorky; pruhy rámečku
 * - **LOAD TAPE** (`tapeLoadingModel.js` + `firmwareScreens.js` +
 *   `turboLoader.js`): obrazovky firmwaru a BASICu v pořadí originálu, oba
 *   bloky zavaděčem originálu nad páskou remaku až do konce se správným
 *   součtem, nahrávací obrazovka ze `screenComposer.js`, na konci titulka
 *   s hudbou (`TapeTitleModel`) – hudba jednou dokola nebo klávesa a menu
 *
 * Nic se nekreslí na skutečné plátno – jak to vypadá, tenhle nástroj neví.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const ROOT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '../..')+'/';
await import(ROOT+'app/svision/tools/nodeEnv.mjs');
let checks = 0, diffs = 0;
const check = (ok, what) => { checks++; if (!ok) { diffs++; console.log('  DIFF: '+what); } };

// --- browser stand-ins
const store = {};
globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
globalThis.document = {cookie: '', documentElement: {style: {setProperty() {}}}};
Object.defineProperty(globalThis, 'navigator', {value: {onLine: false, getGamepads: () => []}, configurable: true});
const posted = [];
// fetch of the application's own sources (the menu's scene takes the worker's classic scripts as text)
globalThis.fetch = async (address) => {
  const file = ROOT+String(address).split('?')[0];
  return fs.existsSync(file) ? {ok: true, status: 200, text: async () => fs.readFileSync(file, 'utf8')} : {ok: false, status: 404, text: async () => ''};
};
globalThis.Worker = class { constructor(url) { this.url = url; } postMessage(m) { posted.push(m); } };
Object.assign(window, {appPrefix: 'pj', appPlatforms: ['zx', 'c64', 'cpc'], appPlatformName: 'cpc', appName: 'PYJAMARAMA', clientIP: '127.0.0.1', innerHeight: 600,
                       addEventListener() {}, location: {href: ''}});
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));

const dir = url.pathToFileURL(ROOT+'app/cpc/');
const { appPlatform } = await import(new URL('appPlatform.js', dir));
const { GameApp } = await import(new URL('gameApp.js', dir));
const { MenuModel } = await import(new URL('menuModel.js', dir));
const { SceneryModel } = await import(new URL('sceneryModel.js', dir));
const { MenuScene } = await import(new URL('menuScene.js', dir));
const { MenuTitle } = await import(ROOT+'app/menuTitle.js');
const { ScreenComposer } = await import(new URL('screenComposer.js', dir));
const { ScreenLayout } = await import(new URL('screenLayout.js', dir));
const { AudioManager } = await import(new URL('audioManager.js', dir));
const { BorderEntity } = await import(new URL('borderEntity.js', dir));
const { GameAreaEntity } = await import(new URL('gameAreaEntity.js', dir));
const { CPCColor } = await import(ROOT+'app/svision/js/platform/canvas2D/cpc/cpcColor.js');
const { CPCFonts8x8 } = await import(ROOT+'app/svision/js/platform/canvas2D/cpc/cpcFonts8x8.js');

// --- the platform without a canvas
const platform = appPlatform();
check(platform.desktop({}).width == 320 && platform.desktop({}).height == 200, 'desktop 320x200');
platform.initCanvasElement = function (app) { app.element = {clientWidth: 800, clientHeight: 600, width: 800, height: 600}; app.stack.ctx = null; };
const painted = [];
const cacheStub = () => new Proxy({}, {get: (t, k) => (k in t ? t[k] : (t[k] = () => false))});
platform.newLayout = () => new Proxy({ratio: 2, paintRect(ctx, x, y, w, h, c) { painted.push([x, y, w, h, c]); }, newDrawingCache(entity, i) { entity.drawingCache = entity.drawingCache || []; entity.drawingCache[i] = cacheStub(); return entity.drawingCache[i]; }},
  {get: (t, k) => (k in t ? t[k] : (typeof k === 'string' ? (t[k] = () => false) : undefined))});

const app = new GameApp(platform, 'app', '', '{{}}DEV', false);
app.resizeApp = () => {};
check(app.model && app.model.id == 'CPCBootModel', 'boot model first: '+(app.model && app.model.id));
check(posted.length == 0, 'nothing posted to the worker at start');
check(app.worker.url.indexOf('app/cpc/gameWorker.js') == 0, 'worker url '+app.worker.url);

// --- the boot without data: an error, no menu
const errors = console.error; let logged = [];
console.error = (...a) => logged.push(a.join(' '));
app.bootDone();
console.error = errors;
check(app.model.id == 'CPCBootModel' && app.model.desktopEntity.modalEntity && app.model.desktopEntity.modalEntity.id == 'ZXErrorEntity', 'error panel over the boot without data');
check(logged.some((l) => /could not be loaded/.test(l)), 'the error is logged');

// --- with data: the menu
const screen = JSON.parse(fs.readFileSync(ROOT+'data/cpc/screen.json', 'utf8'));
store['pj.global'] = fs.readFileSync(ROOT+'data/global.json', 'utf8');
store['pj.cpc/screen'] = JSON.stringify(screen);
// the menu's scene is played by the game's routines over the game's data
for (const key of MenuScene.DATA_FILES) { store['pj.'+key] = fs.readFileSync(ROOT+'data/'+key+'.json', 'utf8'); }
app.loadDataFiles = (keys, cb) => { const f = {}; keys.forEach((k) => { f[k] = store['pj.'+k] ? JSON.parse(store['pj.'+k]) : {}; }); cb(f, undefined, 'storage'); };
app.fetchData = () => '';
app.bootDone();
let menu = app.model;
check(menu.id == 'MenuModel', 'menu after the boot: '+menu.id);
check(menu.menuItems.length == 8 && menu.menuItems[5].event.id == 'switchPlatform' && menu.menuItems[5].t1 == 'SWITCH TO', 'SWITCH TO is the sixth item of eight');
check(menu.getMenuData(menu, 't2', 5) == 'ZX OR C64' && menu.menuEntity.menuEntities[5][1].text == 'ZX OR C64', 'its value is the other versions: '+menu.getMenuData(menu, 't2', 5));
check(MenuModel.switchLabel(['zx', 'c64', 'cpc'], 'zx') == 'C64 OR CPC' && MenuModel.switchLabel(['zx', 'c64', 'cpc'], 'c64') == 'ZX OR CPC' && MenuModel.switchLabel(['zx', 'c64', 'cpc'], 'cpc') == 'ZX OR C64', 'with three versions: the other two in the server\'s order');
check(menu.getMenuData(menu, 'numberOfItems') == 8, 'numberOfItems');
check(menu.sceneEntity && menu.sceneEntity.id == 'GameAreaEntity' && menu.sceneEntity.x == 0 && menu.sceneEntity.y == 0 && MenuScene.RAISE == 1, 'the scene is the game\'s entity');
check(menu.titleEntity && menu.titleEntity.id == 'SpriteEntity' && menu.titleEntity.spriteWidth == 158 && MenuTitle.WIDTH == 158 && menu.titleEntity.spriteHeight == 16 && menu.titleEntity.y == 0 && menu.titleEntity.x == (320-158)/2, 'the name of the game is a sprite centred at the top edge');
{
  // the picture: the font's size made twice as big, the steps smoothed
  const grid = MenuTitle.grid(), big = MenuTitle.scale2x(grid);
  check(grid.length == 8 && grid.every((row) => row.length == 79) && big.length == 16 && big.every((row) => row.length == 158), 'its picture is 79 x 8 points made 158 x 16');
  let kept = 0, smoothed = 0, points = 0;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 158; x++) {
      const same = big[y][x] == grid[y >> 1][x >> 1];
      kept += same ? 1 : 0;
      smoothed += same ? 0 : 1;
      points += big[y][x] != '.' ? 1 : 0;
    }
  }
  check(smoothed > 50 && smoothed < kept/10, 'the steps are smoothed and nothing else is changed: '+smoothed+' of '+(kept+smoothed));
  check(points > 800, 'the picture is not empty: '+points);
  const used = new Set(big.join('').replace(/\./g, ''));
  check(used.size == 4 && ['m', 'r', 'g', 'b'].every((key) => used.has(key) && typeof menu.titleEntity.sharedPalette[key] == 'string'), 'four colours, each in the palette');
  // the first letter is magenta and the last one blue, as in the original's drawn title
  check(big.every((row) => /^[.m]*$/.test(row.substring(0, 14))) && big.every((row) => /^[.b]*$/.test(row.substring(138, 152))), 'P magenta, the last a blue');
  // the exclamation mark as in the loading picture: the stroke magenta, the dot red
  const mark = big.map((row) => row.substring(154));
  check(mark.slice(1, 9).every((row) => row == 'mmmm') && mark[0] == '.mm.' && mark[9] == '.mm.' && mark.slice(12, 14).every((row) => row == 'rrrr') && [10, 11, 14, 15].every((y) => mark[y] == '....') && big.every((row) => row.substring(152, 154) == '..'), 'the exclamation mark: a magenta stroke with rounded ends and a red dot');
}
check(menu.menuEntity.width == 320-2*MenuModel.MENU_X && menu.menuEntity.x+menu.menuEntity.width/2 == 160, 'the items centred on the desktop: '+menu.menuEntity.width);
check(menu.menuEntity.menuEntities.length == 8, 'eight rows built');
check(app.fonts.menuFont && menu.menuOptions.fonts === app.fonts.menuFont && app.fonts.menuFont.proportional === true && app.fonts.menuFont.charsSpacing == 1, 'the menu, the version and the remake\'s line in the menu font');
check(app.fonts.menuFont.glyphBytes('A').join() == '0,62,99,99,127,99,99,0' && app.fonts.menuFont.glyphBytes('a').join() == '0,0,62,3,63,99,63,0' && app.fonts.menuFont.glyphBytes('!').join() == '0,48,48,48,48,0,48,0', 'its letters are the set\'s, its ! the ROM\'s made bold');
const lastY = menu.menuEntity.y+menu.menuEntity.itemY(7)+menu.menuEntity.options.itemHeight;
check(menu.menuEntity.x == MenuModel.MENU_X && menu.menuEntity.y == MenuModel.MENU_Y && MenuModel.MENU_Y >= MenuTitle.HEIGHT, 'the items on the left, under the name');
check(lastY <= 152-8*MenuScene.RAISE-MenuScene.ARC && menu.versionEntity === undefined, 'the items end above the flying Wally, no version line: '+lastY);
{
  // the remake's line: a sprite under the floor of the scene, exactly as wide as the floor
  const line = menu.remakeEntity, grid = MenuTitle.remakeGrid(app.fonts.fonts5x5, MenuTitle.REMAKE, 320);
  check(line.id == 'SpriteEntity' && line.x == 0 && line.y == MenuModel.REMAKE_Y && line.spriteWidth == 320 && line.spriteHeight == MenuTitle.REMAKE_HEIGHT, 'the remake\'s line is a sprite across the desktop');
  check(MenuModel.REMAKE_Y > 191-8*MenuScene.RAISE && MenuModel.REMAKE_Y+MenuTitle.REMAKE_HEIGHT <= 200, 'under the floor of the scene: '+MenuModel.REMAKE_Y);
  check(MenuTitle.REMAKE == 'REMAKE BY LIBOR MITRENGA, CC BY-NC-SA 4.0', 'its text');
  check(grid.length == 6 && grid.every((row) => row.length == 320) && grid.some((row) => row[0] == '#') && grid.some((row) => row[319] == '#'), 'it starts and ends at the edges of the floor');
  // the gaps: the empty columns between the glyphs – one width between letters, a wider one between words
  const gaps = [];
  let run = 0;
  for (let x = 0; x < 320; x++) {
    if (grid.every((row) => row[x] == '.')) {
      run++;
    } else if (run) {
      gaps.push(run);
      run = 0;
    }
  }
  const letter = Math.min(...gaps), wide = gaps.filter((gap) => gap > letter+1);
  // (a glyph with an empty column of its own makes a gap a point wider: none here but checked loosely)
  check(gaps.length == 34 && wide.length == 6 && gaps.filter((gap) => gap == letter).length == 28, 'the same gap between letters ('+letter+'), six wider between words: '+wide.join(' '));
  check(Math.max(...wide)-Math.min(...wide) <= 1 && Math.min(...wide) >= MenuTitle.WORD_GAP*letter, 'the gaps between words even, and wide enough');
  check(typeof line.sharedPalette['#'] == 'string' && line.sharedPalette['#'] !== menu.titleEntity.sharedPalette.m, 'in its own colour');
}

const pump = () => { app.now += 10; app.model.loopModel(app.now); };
// --- the scene behind the menu (menuScene.js): the floor and the door of room 8, Wally and the guard's glove
// the classes come by fetch, so the frames are there a moment after the menu
for (let n = 0; n < 100 && !menu.sceneFrames; n++) { await new Promise((done) => setTimeout(done, 0)); }
const frames = menu.sceneFrames;
check(Array.isArray(frames) && frames.length > 0, 'the scene is played into its frames');
{
  // the same scene out of the classes the tools load themselves
  const { createRequire } = await import('node:module');
  const loadClassicScript = createRequire(import.meta.url)(ROOT+'app/svision/tools/classicScript.cjs');
  globalThis.RoomRenderer = loadClassicScript(ROOT+'app/cpc/roomRenderer.js');
  const GameLogic = loadClassicScript(ROOT+'app/cpc/gameLogic.js');
  const files = {};
  for (const key of MenuScene.DATA_FILES) { files[key] = JSON.parse(store['pj.'+key]); }
  const own = MenuScene.compose(GameLogic, files);
  check(own.length == frames.length, 'the scene has '+own.length+' frames: '+frames.length);
  const same = (a, b) => Buffer.compare(Buffer.from(a.video), Buffer.from(b.video)) == 0 && a.inks.join() == b.inks.join() && a.mode == b.mode && a.border == b.border;
  for (let n = 0; n < Math.min(own.length, frames.length); n++) { check(same(own[n], frames[n]), 'scene frame '+n); }
  const ms = frames.length*MenuScene.TICK_MS;
  check(ms > 5000 && ms < 10000, 'a round of the scene takes '+ms+' ms');
  check(MenuScene.TICK_MS == ScreenLayout.PASS_MS, 'a frame of the scene is a tick of the game');
  // the floor is in every frame, and the picture moves
  let changes = 0;
  for (let n = 0; n < frames.length; n++) {
    const frame = frames[n];
    // a character row higher than the game draws it (MenuScene.RAISE), and nothing under it
    let ink = 0, under = 0;
    for (let l = 0; l < 8; l++) { for (let x = 0; x < 80; x++) { ink += frame.video[(23-MenuScene.RAISE)*80+l*0x800+x] ? 1 : 0; under += frame.video[23*80+l*0x800+x] ? 1 : 0; } }
    check(ink > 300 && under == 0, 'scene frame '+n+': the floor '+ink+', under it '+under);
    changes += n > 0 && !same(frames[n-1], frame) ? 1 : 0;
  }
  check(changes > frames.length/2, 'the scene moves: '+changes+' of '+frames.length);

  // the menu shows the frame that belongs to the time, round and round
  const seen = new Set();
  let wrong = 0, wrapped = false, last = -1;
  for (let n = 0; n < Math.ceil(ms*1.2/10); n++) {
    pump();
    const index = MenuScene.frameAt(frames, app.now-menu.sceneStart);
    const frame = frames[index];
    wrong += menu.sceneIndex == index && menu.sceneEntity.videoRAM.memory === frame.video && menu.sceneEntity.videoRAM.mode == 0 && menu.sceneEntity.videoRAM.pens.join() == frame.inks.join() ? 0 : 1;
    wrapped = wrapped || index < last;
    last = index;
    seen.add(index);
  }
  check(wrong == 0, 'the menu shows the scene\'s frame of the time: '+wrong+' wrong');
  check(seen.size == frames.length && wrapped, 'every frame is shown and the scene starts again: '+seen.size);
}

// --- SOUNDS, SETTINGS and PLAYER NAME are screens of their own on SceneryModel
const screens = [['setSounds', 'SoundsModel', 'volumeEntity', 'CPCVolumeEntity', 'SOUNDS'], ['setSettings', 'SettingsModel', 'settingsEntity', 'CPCSettingsEntity', 'SETTINGS'], ['setPlayerName', 'PlayerNameModel', 'playerNameEntity', 'CPCPlayerNameEntity', 'PLAYER NAME']];
const sceneryChecks = (m, what) => {
  const texts = [];
  const walk = (entity) => { if (typeof entity.text == 'string') { texts.push(entity.text); } (entity.entities || []).forEach(walk); };
  walk(m.desktopEntity);
  check(m.titleEntity && m.titleEntity.id == 'SpriteEntity' && m.titleEntity.spriteWidth == MenuTitle.WIDTH && m.titleEntity.y == 0 && m.titleEntity.x == (320-MenuTitle.WIDTH)/2, what+': the name of the game as the menu has it');
  check(m.panelEntity && m.panelEntity.x == 16 && m.panelEntity.y == MenuTitle.HEIGHT && m.panelEntity.width == 288 && m.panelEntity.y+m.panelEntity.height == 200, what+': the panel under it, down to the bottom edge');
  check(!texts.some((text) => /P Y J A M A R A M A|MIKRO-GEN|Mikro-Gen$/.test(text)), what+': no spaced title and no copyright line');
  return texts;
};
for (const [event, model, member, id, heading] of screens) {
  let failed = false;
  try { app.model.handleEvent({id: event}); } catch (e) { failed = e; }
  const m = app.model;
  check(!failed && m.id == model && m[member] && m[member].id == id && m[member].parentEntity === m.panelEntity, event+' -> '+m.id+' with '+id+(failed ? ': '+failed.stack.split('\n').slice(0, 3).join(' | ') : ''));
  if (m.id == model) {
    const texts = sceneryChecks(m, model);
    check(texts.includes(heading) && m.panelFonts() === app.fonts.menuFont, model+': the heading '+heading+' in the menu font');
    for (let n = 0; n < 5; n++) { pump(); }
    m.handleEvent({id: 'destroy', entity: m[member]});
  }
  check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == event, model+' back to the menu on its item');
}
menu = app.model;
// the version is the value of the ABOUT GAME row; a newer one on the server turns the row into UPGRADE !
{
  const rows = menu.menuItems, about = rows.findIndex((item) => item.event.id == 'showAbout'), tape = rows.findIndex((item) => item.event.id == 'startTapeLoading');
  const ask = (key, row) => menu.getMenuData(menu, key, row);
  check(about == 7 && ask('t1', about) == 'ABOUT GAME' && ask('t2', about) == 'v'+app.version && menu.menuEntity.menuEntities[about][1].text == 'v'+app.version, 'ABOUT GAME has the version as its value: '+ask('t2', about));
  check(ask('penColor', tape) && ask('penColor', tape) === ask('penColor', about) && ask('penColor', tape) !== ask('penColor', tape-1), 'LOAD TAPE in the colour of ABOUT GAME');
  check(rows.every((item, row) => ask('t1', row) === item.t1 && ask('penColor', row) === item.penColor), 'every row with its own text and colour');
  const was = ask('penColor', about), upgradeApp = app.upgradeApp;
  let upgrades = 0;
  app.upgradeApp = () => { upgrades++; };
  menu.newVersionAvailable = true;
  menu.menuEntity.refreshMenu();
  check(ask('t1', about) == 'UPGRADE !' && ask('t2', about) === '' && ask('penColor', about) === MenuModel.UPGRADE_COLOR && MenuModel.UPGRADE_COLOR !== was, 'a newer version: the row reads UPGRADE ! in its own colour');
  check(menu.menuEntity.menuEntities[about][0].text == 'UPGRADE !' && menu.menuEntity.menuEntities[about][1].text === '', 'and the menu shows it');
  check(rows.every((item, row) => row == about || (ask('t1', row) === item.t1 && ask('penColor', row) === item.penColor)), 'the other rows are as they were');
  menu.handleEvent({id: 'showAbout'});
  check(upgrades == 1 && app.model === menu, 'UPGRADE ! upgrades instead of the about screen');
  menu.newVersionAvailable = false;
  menu.menuEntity.refreshMenu();
  check(ask('t1', about) == 'ABOUT GAME' && menu.menuEntity.menuEntities[about][0].text == 'ABOUT GAME' && menu.menuEntity.menuEntities[about][1].text == 'v'+app.version && upgrades == 1, 'without one the row is ABOUT GAME again');
  app.upgradeApp = upgradeApp;
}
// START GAME without a name asks for it; with one and no gesture asks for the gesture
app.playerName = '';
menu.handleEvent({id: 'startGame'});
check(app.model.id == 'NewPlayerModel' && app.model.playerNameEntity && app.model.playerNameEntity.id == 'CPCPlayerNameEntity', 'START GAME without a name: PLAYER NAME');
app.model.handleEvent({id: 'destroy', entity: app.model.playerNameEntity});
check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startGame', 'CANCEL there: the menu on START GAME');
menu = app.model;
app.playerName = 'TESTER';
app.inputEventsManager.needEventForAudio = () => true;
menu.handleEvent({id: 'startGame'});
const wait = menu.desktopEntity.modalEntity;
check(wait && wait.contentEntity.id == 'WaitForAudioEventEntity' && wait.x == 70 && wait.y == 67 && wait.width == 180, 'gesture window centred: '+(wait && [wait.x, wait.y, wait.width, wait.height]));
wait.close(); pump();
check(!menu.desktopEntity.modalEntity, 'gesture window closed');
// SWITCH TO: a screen of its own (switchModel.js) with the other versions, CANCEL and OK; OK switches
// svision's own switchPlatform runs (a stand-in here once hid a missing
// import in it): the cookie is written and the page restarts without
// ?devPlatform=
const realDocument = globalThis.document, realLocation = window.location;
let cookie = null, replaced = null;
globalThis.document = new Proxy(realDocument || {}, {set: (target, key, value) => { if (key == 'cookie') { cookie = value; } else { target[key] = value; } return true; }});
window.location = {href: 'https://example.test/pyjamarama/?devPlatform=cpc', replace: (url) => { replaced = url; }};
{
  const names = ['ZX SPECTRUM', 'COMMODORE 64'];
  menu.handleEvent({id: 'switchPlatform'});
  let m = app.model;
  check(m.id == 'SwitchModel' && m.menuEntity && m.menuEntity.parentEntity === m.panelEntity, 'SWITCH TO -> '+m.id);
  const texts = sceneryChecks(m, 'SwitchModel');
  const rows = () => m.menuEntity.menuEntities.map((row) => row[0].text).join('|');
  check(texts.includes('SWITCH TO') && m.panelFonts() === app.fonts.menuFont, 'SwitchModel: the heading SWITCH TO in the menu font');
  const heading = m.panelEntity.entities.find((entity) => entity.text == 'SWITCH TO');
  check(heading && heading.penColor === SceneryModel.CHOICE_COLOR, 'the heading in the colour of SETTINGS');
  check(rows() == names.join('|') && m.menuEntity.selection == 0, 'its rows: '+rows());
  const buttons = m.panelEntity.entities.filter((entity) => entity.text == 'CANCEL' || entity.text == 'OK');
  check(buttons.length == 2 && buttons[0].text == 'CANCEL' && buttons[0].y == buttons[1].y && buttons[0].width == buttons[1].width
        && buttons[1].x+buttons[1].width == m.panelEntity.width-3 && buttons[0].x+buttons[0].width+2 == buttons[1].x
        && buttons[0].y+buttons[0].height == m.panelEntity.height-2 && m.panelY+m.panelHeight == 200, 'CANCEL and OK as wide as PLAYER NAME has them, at the bottom edge of the desktop: '+buttons.map((b) => [b.text, b.x, b.y, b.width, b.height]).join(' / '));
  check(cookie === null && replaced === null, 'opening it switches nothing');
  pump();
  // the picture of the machine under the bar, between the menu and the buttons
  const icons = () => m.iconEntities.map((icon) => icon.hide === true ? '-' : icon.spriteWidth+'x'+icon.spriteHeight).join(' ');
  check(m.iconEntities.length == 2 && icons() == '125x72 -', 'the picture of the ZX Spectrum shows: '+icons());
  check(m.iconEntities.every((icon) => icon.x == Math.floor((m.panelEntity.width-icon.spriteWidth)/2) && icon.y >= m.menuEntity.y+2*15 && icon.y+icon.spriteHeight <= buttons[0].y), 'the pictures centred between the menu and the buttons');
  check(JSON.stringify(m.iconEntities[0].sharedPalette) == JSON.stringify({b: CPCColor.brightWhite, c: CPCColor.brightCyan, g: CPCColor.brightGreen, r: CPCColor.brightRed, w: CPCColor.white, y: CPCColor.brightYellow}), 'the drawing of the ZX Spectrum in the CPC\'s colours: '+JSON.stringify(m.iconEntities[0].sharedPalette));
  m.handleEvent({id: 'keyPress', key: 'ArrowDown'}); pump();
  check(icons() == '- 178x66', 'the bar on COMMODORE 64: its picture: '+icons());
  m.handleEvent({id: 'keyPress', key: 'ArrowUp'}); pump();
  check(icons() == '125x72 -', 'and back: '+icons());
  // a click on a row only chooses it
  m.handleEvent(m.getMenuData(m, 'event', 0));
  check(app.model === m && cookie === null && replaced === null, 'a row by itself switches nothing');
  // Escape and CANCEL return to the menu, the cursor on SWITCH TO
  for (const leave of [{id: 'keyPress', key: 'Escape'}, {id: 'closeSwitch'}]) {
    m.handleEvent(leave);
    check(app.model.id == 'MenuModel' && app.model.menuEntity.menuEntities.length == 8 && app.model.menuEntity.selection == 5 && app.model.menuEntity.menuEntities[5][0].text == 'SWITCH TO', (leave.key || 'CANCEL')+': the menu again, the cursor on SWITCH TO');
    app.model.handleEvent({id: 'switchPlatform'});
    m = app.model;
  }
  check(cookie === null && replaced === null, 'still nothing switched');
  // the last row, then Enter = OK
  m.handleEvent({id: 'keyPress', key: 'ArrowDown'});
  check(m.menuEntity.selection == names.length-1, 'the arrow moves the bar: '+m.menuEntity.selection);
  m.handleEvent({id: 'keyPress', key: 'Enter'});
}
await new Promise((resolve) => setTimeout(resolve, 20));
check(cookie !== null && cookie.startsWith('pjPlatform=c64;') && cookie.includes('path=/'), 'OK on the last row writes the cookie pjPlatform=c64: '+cookie);
check(replaced == 'https://example.test/pyjamarama/', 'and restarts the page without devPlatform: '+replaced);
check(app.switchPlatform('cpc') === false && app.switchPlatform('msx') === false, 'the running and an unknown platform are refused');
globalThis.document = realDocument; window.location = realLocation;
// the page would restart; here the menu comes back
app.setModel('MenuModel');
menu = app.model;

// --- the screens off the menu
for (const [event, id, back] of [['showAbout', 'AboutModel', 'showAbout'], ['showHallOfFame', 'HallOfFameModel', 'showHallOfFame']]) {
  app.model.handleEvent({id: event});
  check(app.model.id == id, event+' -> '+app.model.id);
  if (app.model.id == id) { sceneryChecks(app.model, id); }
  app.model.handleEvent({id: id == 'AboutModel' ? 'closeAbout' : 'closeHallOfFame'});
  check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == back, id+' back to the menu on its item');
}
app.setModel('AboutModel');
for (let i = 0; i < 10; i++) { app.model.handleEvent({id: 'clickLabel'}); }
check(app.model.clickCounter == 10, 'about: system info after ten clicks');
app.setModel('MenuModel');

// --- START GAME: the original's title with its tune, then its demo
app.inputEventsManager.needEventForAudio = () => false;
const { TitleTune } = await import(new URL('titleTune.js', dir));
store['pj.cpc/sound'] = fs.readFileSync(ROOT+'data/cpc/sound.json', 'utf8');
store['pj.cpc/game'] = fs.readFileSync(ROOT+'data/cpc/game.json', 'utf8');
for (const key of ['rooms', 'sprites', 'panel']) { store['pj.cpc/'+key] = fs.readFileSync(ROOT+'data/cpc/'+key+'.json', 'utf8'); }
const tuneData = JSON.parse(store['pj.cpc/sound']);
const audio = app.audioManager;
audio.tuneData = tuneData;
audio.titleTune = new TitleTune(tuneData);
const tuneFrames = [];
const realWriteChip = audio.writeChip;
audio.writeChip = (bus, batch) => tuneFrames.push([bus, batch]);
// what the models start on a bus (to the end of the run), and the buses that are open
const plays = [];
const realOpenBus = audio.openBus;
audio.playSound = (bus, sound, options) => plays.push([bus, sound, options]);
audio.openBus = (bus) => { audio.buses[bus] = {closeBus: () => true, continueBus: () => {}, stopBus: () => {}, pauseBus: () => {}, muteBus: () => {}, getState: () => 'running', busIsReady: () => true, error: false}; audio.audioDataCache[bus] = {}; };
posted.length = 0;
app.model.handleEvent({id: 'startGame'});
const main = app.model;
check(main.id == 'MainModel' && main.tape === false && main.carried === false, 'START GAME -> the title: '+main.id);
check(posted.length == 0, 'the title does not start the worker');
const mainWanted = new ScreenComposer(screen).title();
check(main.screenEntity.id == 'CPCVideoRAMEntity' && main.screenEntity.hide === false
      && Buffer.compare(Buffer.from(main.screenEntity.videoRAM.memory), Buffer.from(mainWanted.video)) == 0
      && main.screenEntity.videoRAM.pens.join() == mainWanted.inks.join() && main.screenEntity.videoRAM.mode == 0, 'the title is the composer\'s');
const mainStart = app.now;
for (let t = 0; t < 1000; t += 20) { app.now += 20; main.loopModel(app.now); }
// ? the tune is a prepared script of the chip, made once and played over and over
check(tuneFrames.length == 0, 'the title feeds the chip nothing by itself: '+tuneFrames.length);
check(JSON.stringify(plays) == JSON.stringify([['sounds', 'titleTune', {repeat: true}]]), 'the title starts the prepared tune, repeated: '+JSON.stringify(plays));
const roundScript = audio.tuneScript('titleTune');
const wantedTune = new TitleTune(tuneData).script(2*TitleTune.ROUND_FRAMES);
check(roundScript && roundScript.script.length == TitleTune.ROUND_FRAMES && audio.tuneScript('titleTune') === roundScript && audio.audioData('sounds', 'titleTune', false) === roundScript,
      'the tune\'s round is made once: '+(roundScript && roundScript.script.length)+' frames');
check(roundScript.script.every((frame, i) => JSON.stringify(frame) == JSON.stringify(wantedTune[i])), 'the round\'s frames are the player\'s under the firmware');
check(roundScript.script.reduce((n, frame) => n+frame.length, 0) > 20000, 'the tune writes to the chip');
// ★ the second round writes what the first does, but for the way its first hundredth gets the chip to the same bytes
const chipAfter = (frames, chip) => { frames.forEach((frame) => frame.forEach((w) => { chip[w[1]] = w[2]; })); return chip; };
const roundEnd = chipAfter(roundScript.script, new Array(14).fill(0));
check(wantedTune.slice(TitleTune.ROUND_FRAMES+1).every((frame, i) => JSON.stringify(frame) == JSON.stringify(roundScript.script[i+1]))
      && chipAfter([roundScript.script[0]], roundEnd.slice()).join() == chipAfter([wantedTune[TitleTune.ROUND_FRAMES]], roundEnd.slice()).join(),
      'the round played again is the original\'s second round');
check(Math.abs(audio.tuneMs('titleTune')-35144) < 2 && TitleTune.ROUND_FRAMES == 3520 && TitleTune.FRAME_US == 9984,
      'the tune\'s round: '+audio.tuneMs('titleTune')+' ms');
while (app.model === main && app.now-mainStart < 20000) { app.now += 20; main.loopModel(app.now); }
const demo = app.model;
check(demo.id == 'GameModel' && demo.demo === true, 'the title\'s wait is over: the demo: '+demo.id);
check(Math.abs(app.now-mainStart-ScreenLayout.TITLE_WAIT_MS) <= 40 && ScreenLayout.TITLE_WAIT_MS == 6950, 'the title waits '+ScreenLayout.TITLE_WAIT_MS+' ms: '+(app.now-mainStart));
const demoInit = posted.find((m) => m.id == 'init');
check(demoInit && demoInit.initData.demo === true && demoInit.initData.passMs == ScreenLayout.PASS_MS && ScreenLayout.PASS_MS == 60
      && Object.keys(demoInit.initData.data).sort().join() == 'cpc/game,cpc/panel,cpc/rooms,cpc/sprites', 'the demo\'s init message: '+(demoInit && Object.keys(demoInit.initData.data)));
check(!posted.some((m) => m.id == 'controls'), 'the demo sends no controls');
demo.drawModel = () => {};
check(plays.length == 1 && ('sounds' in audio.buses) && audio.tuneCarried === false && demo.kept === true, 'the demo takes the tune over: the bus stays open, nothing is started again');
for (let t = 0; t < 1000; t += 20) { app.now += 20; demo.loopModel(app.now); }
check(plays.length == 1 && tuneFrames.length == 0, 'the tune plays on through the demo by itself');
const heardBefore = tuneFrames.length;
let demoDrawn = 0; demo.drawModel = () => { demoDrawn++; };
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 0, video: new Uint8Array(0x4000), mode: 0, inks: new Array(16).fill(0), border: 0, room: 1, demo: true, holdMs: 80}});
check(tuneFrames.length == heardBefore && demoDrawn == 1, 'a frame of the demo is drawn and makes no sound of its own');
posted.length = 0;
demo.handleEvent({id: 'keyPress', key: 'Escape'});
check(app.model.id == 'MenuModel' && !('sounds' in audio.buses), 'the demo: Escape goes back to the menu, the tune\'s bus is closed');
// the demo's end: the title again, the tune plays on; its wait ends in the demo again
app.model.handleEvent({id: 'startGame'});
app.model.handleEvent({id: 'titleWaitEnd'});
check(app.model.id == 'GameModel' && app.model.demo === true && plays.length == 2 && plays[1][1] == 'titleTune', 'START GAME again: the tune from its start');
app.model.drawModel = () => {};
for (let t = 0; t < 200; t += 20) { app.now += 20; app.model.loopModel(app.now); }
app.worker.onmessage({data: {id: 'demoEnd', session: app.workerSession}});
check(app.model.id == 'MainModel' && app.model.carried === true && app.model.tape === false, 'the demo\'s end: the title again: '+app.model.id);
app.now += 20; app.model.loopModel(app.now);
check(plays.length == 2 && ('sounds' in audio.buses) && app.model.kept === true, 'the title after the demo goes on with the tune');
app.model.handleEvent({id: 'titleWaitEnd'});
check(app.model.id == 'GameModel' && app.model.demo === true, 'and its wait ends in the demo again');
// a key in the demo starts the game, and the tune's bus is closed
posted.length = 0;
audio.openBus = realOpenBus;
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'GameModel' && app.model.demo === false && posted.some((m) => m.id == 'init' && !m.initData.demo), 'a key in the demo -> the game');
check(!('sounds' in audio.buses) && plays.length == 2, 'a key in the demo: the tune is over');
app.model.handleEvent({id: 'keyPress', key: 'Escape'});
app.model.desktopEntity.modalEntity.handleEvent({id: 'exitGame'});
app.model.handleEvent({id: 'MenuModel'});
audio.writeChip = realWriteChip;
// Escape (and the X of the border) on the title: the panel OPTIONS, as manicminer; the title goes on under it
app.model.handleEvent({id: 'startGame'});
{
  const title = app.model;
  title.drawModel = () => {};
  check(title.id == 'MainModel' && title.borderEntity.escapeEntity != null, 'the title has the X in its border');
  title.handleEvent({id: 'keyPress', key: 'Escape'});
  const panel = title.desktopEntity.modalEntity;
  check(app.model === title && panel && panel.id == 'PauseGameEntity' && panel.title == 'OPTIONS' && panel.exitModel == 'MenuModel', 'Escape on the title -> the panel OPTIONS');
  title.handleEvent({id: 'keyPress', key: 'x'});
  title.handleEvent({id: 'titleWaitEnd'});
  check(app.model === title && title.desktopEntity.modalEntity === panel, 'under the panel a key starts no game and the wait\'s end waits');
  panel.handleEvent({id: 'closePauseGame'});
  for (let t = 0; t < 600 && app.model === title; t += 20) { app.now += 20; title.loopModel(app.now); }
  check(app.model.id == 'GameModel' && app.model.demo === true, 'RESUME closes the panel and the wait\'s end comes: the demo');
  app.model.handleEvent({id: 'keyPress', key: 'Escape'});
  app.model.handleEvent({id: 'startGame'});
  app.model.handleEvent({id: 'keyPress', key: 'Escape'});
  app.model.desktopEntity.modalEntity.handleEvent({id: 'exitGame'});
  check(app.model.id == 'MenuModel' && !('sounds' in audio.buses), 'EXIT GAME of the panel -> the menu, the tune\'s bus is closed');
}
// a key on the title starts the game
app.model.handleEvent({id: 'startGame'});
check(app.model.id == 'MainModel', 'START GAME -> the title once more');
posted.length = 0;
app.model.handleEvent({id: 'keyPress', key: 'x'});
const game = app.model;
check(game.id == 'GameModel' && game.demo === false, 'a key on the title -> the game: '+game.id);
const init = posted.find((m) => m.id == 'init');
check(init && init.session === app.workerSession && init.initData.passMs == 60 && init.initData.headless === false
      && Object.keys(init.initData.data).join() == 'cpc/rooms,cpc/sprites,cpc/panel,cpc/game' && init.initData.room === null
      && init.initData.seed >= 0 && init.initData.seed <= 0xFFFF, 'init message: '+JSON.stringify(init && Object.assign({}, init, {initData: Object.assign({}, init.initData, {data: Object.keys(init.initData.data)})})));
check(posted.some((m) => m.id == 'controls' && m.left === false && m.right === false && m.jump === false), 'controls sent after init');
// a frame of the worker
const video = new Uint8Array(0x4000), inks = [0, 24, 20, 6, 26, 18, 19, 8, 24, 24, 24, 24, 24, 24, 24, 24];
video[0] = 0x88; video[1] = 0x20; video[0x800] = 0x41;
let drawn = 0; game.drawModel = () => { drawn++; };
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 0, video: video, mode: 0, inks: inks, border: 5, room: 1}});
const area = game.gameAreaEntity;
check(drawn == 1 && game.needDraw === false, 'the frame draws and clears needDraw (R-037)');
check(area.videoRAM.memory === video && area.videoRAM.mode == 0 && area.videoRAM.pens.join() == inks.join(), 'video memory, mode and pens out of the frame');
check(area.videoRAM.penAt(0, 0) == 3 && area.videoRAM.penAt(1, 0) == 0 && area.videoRAM.penAt(2, 0) == 4 && area.videoRAM.penAt(1, 1) == 9, 'pixels of mode 0: '+[area.videoRAM.penAt(0, 0), area.videoRAM.penAt(1, 0), area.videoRAM.penAt(2, 0), area.videoRAM.penAt(1, 1)]);
check(game.borderEntity.bkColor == CPCColor.color(5), 'border mauve (5): '+game.borderEntity.bkColor);
// CPC-M6: the game's sound on the bus `game` — ? prepared sounds of the firmware's model, started by
// the worker's screens and mixed into the chip's stream: the chip's registers a hundredth after
// another are what the firmware itself, given the same blocks, leaves in them
const chipAfter14 = (registers, writes) => { writes.forEach((w) => { registers[w[w.length-2]] = w[w.length-1]; }); return registers.join(); };
const streamChip = new Array(14).fill(-1), firmwareChip = Array.from(AudioManager.settled(new TitleTune(tuneData)));
const sameChip = (from) => gameFrames.slice(from).every((f, i) => chipAfter14(streamChip, f[1].writes) == chipAfter14(firmwareChip, wantedGame[from+i]));
const gameFrames = [];
audio.writeChip = (bus, batch) => gameFrames.push([bus, batch]);
check(game.sound === true && audio.gameState && audio.gameState.active.join() == ',,' && Object.keys(audio.blocks).length == 0, 'the game opens its sound: nothing plays, nothing prepared yet');
const soundStart = app.now;
for (let t = 0; t < 200; t += 20) { app.now += 20; game.loopModel(app.now); }
const quiet = gameFrames.length;
check(quiet >= 19 && quiet <= 22 && gameFrames.every((f, i) => f[0] == 'game' && f[1].frame === i), 'the game\'s bus: a frame a hundredth: '+quiet);
const soundBlock = [0x81, 4, 4, 0xC2, 1, 0, 15, 0, 0], finaleBlock = [0x81, 13, 10, 60, 0, 0, 15, 0, 0];
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 1, video: video, mode: 0, inks: inks, border: 5, room: 1,
                             sounds: [[0xA810, soundBlock]]}});
for (let t = 0; t < 300; t += 20) { app.now += 20; game.loopModel(app.now); }
const second = gameFrames.length;
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 2, video: video, mode: 0, inks: inks, border: 5, room: 1,
                             sounds: [[0xA858, finaleBlock], [0xA810, soundBlock]]}});
for (let t = 0; t < 500; t += 20) { app.now += 20; game.loopModel(app.now); }
const firmware = new TitleTune(tuneData);
firmware.startGame();
const wantedGame = [];
for (let n = 0; n < gameFrames.length; n++) {
  if (n == quiet) { firmware.queueBlock(0xA810, soundBlock); }
  if (n == second) { firmware.queueBlock(0xA858, finaleBlock); firmware.queueBlock(0xA810, soundBlock); }
  wantedGame.push(firmware.frame().map((w) => [0, w[0], w[1]]));
}
check(sameChip(0), 'the game\'s frames leave the chip as the firmware does');
check(JSON.stringify(gameFrames[0][1].writes) == '[[0,7,63],[0,8,0],[0,9,0],[0,10,0]]' && gameFrames.slice(1, quiet).every((f) => f[1].writes.length == 0), 'the game starts with the chip as the three rests of the title\'s key leave it: '+JSON.stringify(gameFrames[0][1].writes));
const preparedNames = Object.keys(audio.blocks), preparedSound = audio.blockSound(0xA810, soundBlock);
check(preparedNames.length == 2 && preparedNames.join() == 'a810:810404c201000f0000,a858:810d0a3c00000f0000' && audio.blocks[preparedNames[0]] === preparedSound
      && preparedSound.channels.join() == '0' && preparedSound.mask == 0x09 && preparedSound.frames.length > 5
      && preparedSound.immediate.concat(preparedSound.frames.flat()).every((w) => [0, 1, 6, 7, 8, 11, 12, 13].includes(w[0])),
      'the sounds are prepared once, by their block: the writes of its channel: '+preparedNames.join());
check(gameFrames[quiet][1].writes.length >= 5 && gameFrames[second][1].writes.length >= 10
      && gameFrames.slice(quiet).reduce((n, f) => n+f[1].writes.length, 0) > 30, 'a sound of a screen starts with the next hundredth and the firmware plays it on');
// two screens that come between two loops keep their distance on the game's clock
const burst = gameFrames.length;
for (const [clock, block] of [[1000, soundBlock], [1027, finaleBlock], [1055, soundBlock]]) {
  app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 3, video: video, mode: 0, inks: inks, border: 5, room: 1,
                               clock: clock, sounds: [[block === soundBlock ? 0xA810 : 0xA858, block]]}});
}
check(audio.gameState.heard.length == 3, 'the sounds of the screens wait for the firmware\'s next hundredth');
for (let t = 0; t < 200; t += 20) { app.now += 20; game.loopModel(app.now); }
for (let n = burst; n < gameFrames.length; n++) {
  if (n == burst) { firmware.queueBlock(0xA810, soundBlock); }
  if (n == burst+3) { firmware.queueBlock(0xA858, finaleBlock); }
  if (n == burst+6) { firmware.queueBlock(0xA810, soundBlock); }
  wantedGame.push(firmware.frame().map((w) => [0, w[0], w[1]]));
}
check(audio.gameState.heard.length == 0 && sameChip(burst) && Object.keys(audio.blocks).length == 2,
      'screens 27 ms apart on the game\'s clock: their sounds three hundredths apart, out of what is prepared');
// sounds of three channels at once and a sound flushed by the next of its screen: a made-up game against the firmware
{
  const blocksOfGame = [[0xA7F5, [0x81, 1, 1, 0, 0, 0, 15, 0, 0]], [0xA7FE, [0x82, 2, 0, 0, 0, 6, 15, 0, 0]], [0xA807, [0x84, 3, 2, 0, 0, 0, 3, 0, 0]],
                        [0xA810, soundBlock], [0xA819, [0x82, 5, 3, 0, 0, 0, 15, 0, 0]], [0xA822, [0x84, 6, 0, 0xDC, 0, 0x14, 15, 0, 0]],
                        [0xA82B, [0x81, 7, 0, 0xC8, 0, 3, 0, 0, 0]], [0xA834, [0x81, 8, 5, 0x78, 0, 5, 6, 0, 0]], [0xA83D, [0x84, 9, 0, 0x78, 0, 5, 15, 0, 0]],
                        [0xA846, [0x82, 10, 7, 0x3C, 0, 0, 15, 0, 0]], [0xA84F, [0x82, 11, 8, 0x3C, 0, 0, 8, 0, 0]], [0xA858, finaleBlock]];
  let seed = 20261226;
  const draw = (n) => { seed = (Math.imul(seed, 1103515245)+12345) >>> 0; return (seed >>> 8) % n; };
  const state = audio.gameState, live = new TitleTune(tuneData);
  const liveChip = Array.from(AudioManager.settled(live)), mixChip = new Array(14).fill(-1);
  state.frame = 0; state.fresh = true; state.active = [null, null, null]; state.heard = []; state.base = null; state.anchor = false;
  let differ = 0, hundredths = 0;
  const wrote = [];
  audio.writeChip = (bus, batch) => wrote.push(batch.writes);
  for (let n = 0; n < 6000; n++) {
    const sounds = [];
    if (draw(25) == 0) { for (let k = 1+draw(3); k > 0; k--) { const b = blocksOfGame[draw(12)]; sounds.push(b[0] == 0xA858 ? [b[0], [0x81, 13, 10, draw(256), draw(3), 0, 15, 0, 0]] : b); } }
    if (sounds.length) { audio.hearFrame({sounds: sounds}); sounds.forEach((b) => live.queueBlock(b[0], b[1])); }
    wrote.length = 0;
    state.anchor = 0; state.anchorFrame = state.frame; state.last = 0;
    audio.playGame(0);
    hundredths += wrote.length;
    if (wrote.length != 1 || chipAfter14(mixChip, wrote[0]) != chipAfter14(liveChip, live.frame())) { differ++; }
  }
  check(differ == 0 && hundredths == 6000 && Object.keys(audio.blocks).length > 20, 'a made-up game of 6 000 hundredths: the prepared sounds mixed leave the chip as the firmware does: '+differ+' differ, '+Object.keys(audio.blocks).length+' sounds prepared');
}
check(Math.abs(gameFrames.length-(app.now-soundStart)/9.984) <= 2, 'the firmware goes by the model\'s time: '+gameFrames.length+' frames in '+(app.now-soundStart)+' ms');
audio.writeChip = realWriteChip;
// a frame of another session does not reach the model
drawn = 0;
app.worker.onmessage({data: {id: 'frame', session: app.workerSession-1, pass: 9, video: video, mode: 0, inks: inks, border: 7}});
check(drawn == 0, 'a frame of an older session is dropped');
// the controls
posted.length = 0;
game.handleEvent({id: 'keyPress', key: 'ArrowRight'});
game.handleEvent({id: 'keyPress', key: ' '});
game.handleEvent({id: 'keyPress', key: 'x'});
check(posted.length == 2 && posted[1].right === true && posted[1].jump === true && posted[1].left === false, 'keys -> controls: '+JSON.stringify(posted));
game.handleEvent({id: 'keyRelease', key: 'ArrowRight'});
check(posted.length == 3 && posted[2].right === false, 'release -> controls');
// the loop draws only when no frame did
game.needDraw = false; drawn = 0; game.loopModel(1000);
check(drawn == 0 && game.needDraw === true, 'loop after a frame: no draw');
game.loopModel(1020);
check(drawn == 1, 'loop without a frame: draws');
// pause and exit
posted.length = 0;
game.handleEvent({id: 'keyPress', key: 'Escape'});
const pause = game.desktopEntity.modalEntity;
check(pause && pause.id == 'PauseGameEntity' && pause.x == 80 && pause.y == 64 && posted[0].id == 'pause', 'Escape: pause panel and the worker paused');
check(pause.getMenuData(pause, 't2', 1) == 'ON', 'pause: SOUNDS ON');
{
  // in the pause the firmware stands with the worker
  const paused = [];
  audio.writeChip = (bus) => paused.push(bus);
  game.loopModel(app.now+500);
  check(paused.length == 0 && posted.length == 1, 'pause: the firmware\'s sound stands');
  audio.writeChip = realWriteChip;
}
pause.handleEvent({id: 'changeSoundsState'});
check(app.muted.sounds === true && pause.getMenuData(pause, 't2', 1) == 'MUTE', 'pause: SOUNDS MUTE');
const left = [];
game.fetchData = (...args) => left.push(args);
game.standing = {percent: 12, steps: 345};
pause.handleEvent({id: 'exitGame'});
check(app.model.id == 'MenuModel' && posted.some((m) => m.id == 'reset'), 'EXIT GAME: the menu and the worker reset: '+app.model.id);
check(left.length == 1 && left[0][0] == 'saveGame.db' && left[0][2].score === 12 && left[0][2].completed === 0 && left[0][2].paces === 345, 'EXIT GAME: the game left is stored: '+JSON.stringify(left));

// --- the audio manager
const am = app.audioManager;
// the sample of SOUNDS is a script of the chip: a plain note without the
// data file, the beginning of the title's tune with it
const soundFile = store['pj.cpc/sound'];
delete store['pj.cpc/sound'];
am.titleTune = null; am.tuneData = null;
const savedLoad = app.model.loadDataFile;
app.model.loadDataFile = (key) => (store['pj.'+key] ? JSON.parse(store['pj.'+key]) : null);
const plain = am.volumeSample();
check(Array.isArray(plain.script) && plain.script.length == 101 && plain.script[0].some((w) => w[1] == 8 && w[2] == 0x0F)
      && plain.script[100].some((w) => w[1] == 8 && w[2] == 0), 'volume sample without data: a note of a second');
store['pj.cpc/sound'] = soundFile;
am.titleTune = null;
const sample = am.volumeSample();
const sampleWanted = new TitleTune(tuneData).script(AudioManager.SAMPLE_FRAMES, true);
check(sample.script.length >= AudioManager.SAMPLE_FRAMES && JSON.stringify(sample.script) == JSON.stringify(sampleWanted) && AudioManager.SAMPLE_FRAMES == 640,
      'volume sample: the tune\'s start, a frame a hundredth: '+sample.script.length);
const sampleEnd = sample.script.slice(-8).flat();
check([8, 9, 10].every((r) => sampleEnd.some((w) => w[w.length-2] == r && w[w.length-1] == 0)), 'volume sample ends with the three volumes down');
check(AudioManager.CHIP_OPTIONS.chip == 'AY' && AudioManager.CHIP_OPTIONS.clock == 1000000 && AudioManager.CHIP_OPTIONS.lines == 9984
      && Math.abs(AudioManager.CHIP_OPTIONS.rate-100.16) < 0.01, 'the tune\'s bus: AY at 1 MHz, a frame a hundredth');
app.model.loadDataFile = savedLoad;
check(AudioManager.pulse(44100, 1000000) == 44100 && AudioManager.pulse(48000, 1) == 1 && AudioManager.AY_CLOCK == 1000000, 'pulse: microseconds to samples');
check(am.soundMs('x') == 0, 'no source: no sound');
am.getSampleRate = () => 48000;
am.soundSource = (sound, rate, level) => (sound == 'tapeX' ? {fragments: [48], pulses: [0, 0, 0, 0], volume: level} : false);
check(am.soundMs('tapeX') == 4 && am.soundMs('other') == 0, 'the sound source is asked');
am.soundSource = null;

// --- the border's stripes
check(BorderEntity.style(false) === false && BorderEntity.style('nothing') === false && BorderEntity.style('noise').colors.length == 2
      && BorderEntity.style({colors: [2, 3], stripeHeight: 4}).stripeHeight == 4 && BorderEntity.style({colors: []}) === false, 'styles');
const border = app.model.borderEntity;
border.width = 400; border.height = 300;
border.handleEvent({id: 'setBorderAnimation', value: {colors: [2, 3], stripeHeight: 4}});
border.makeStripes();
check(border.stripes.length == 75 && border.stripes[0].color == CPCColor.color(2) && border.stripes[1].color == CPCColor.color(3) && border.stripes[74].y == 296, 'regular stripes fill the height');
border.handleEvent({id: 'moveStripes'});
border.makeStripes();
check(border.stripes[0].color == CPCColor.color(3), 'the stripes move on');
border.handleEvent({id: 'setBorderAnimation', value: 'noise'});
border.makeStripes();
let sum = 0; border.stripes.forEach((s) => { sum += s.height; });
check(sum == 300 && border.stripes.every((s) => s.height >= 1 && s.height <= 6), 'noise stripes fill the height');
border.handleEvent({id: 'setBorderAnimation', value: false});
check(border.animation === false && border.stripes.length == 0, 'stripes off');

// --- LOAD TAPE: the whole load, stepped by 20 ms
store['pj.cpc/tape'] = fs.readFileSync(ROOT+'data/cpc/tape.json', 'utf8');
const tapeData = JSON.parse(store['pj.cpc/tape']);
const { TapeLoadingModel } = await import(new URL('tapeLoadingModel.js', dir));
app.setModel('TapeLoadingModel');
const tapeModel = app.model;
check(tapeModel.id == 'TapeLoadingModel' && tapeModel.steps.length > 8, 'LOAD TAPE: the model and its script');
const font = new CPCFonts8x8({}, false);
const composer = new ScreenComposer(screen);
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) == 0;
const seen = {texts: [], loaders: [], cursor: 0, still: 0, moved: 0, loadingAt: -1, titleAt: -1};
let last = '', loader = null, held = null, t = 0;
const wantedLoading = composer.loading(), wantedTitle = composer.title();
for (; t < 120000 && app.model === tapeModel; t += 20) {
  app.now += 20;
  tapeModel.loopModel(app.now);
  if (app.model !== tapeModel) { break; }
  const ram = tapeModel.screenEntity.videoRAM;
  if (ram.mode == 1) {
    const rows = [];
    for (let r = 0; r < 25; r++) { const row = ram.rowText(r, font, 0).trimEnd(); if (row) { rows.push(row); } }
    if (rows.join('|') != last) { last = rows.join('|'); seen.texts.push(last); }
    if (ram.cursorVisible) { seen.cursor++; }
  }
  if (tapeModel.loader !== loader) {
    // a loader came or went
    if (loader) { seen.loaders.push({phase: loader.phase, sumOk: loader.sumOk, stored: loader.stored, endUs: loader.endUs, motor: loader.motor}); }
    loader = tapeModel.loader;
    held = loader ? ram.memory.slice() : null;
  } else if (loader) {
    // ★ the loader shows nothing: the picture stands while the tape runs
    if (same(ram.memory, held)) { seen.still++; } else { seen.moved++; }
  }
  if (seen.loadingAt < 0 && ram.mode == 0 && same(ram.memory, wantedLoading.video)) { seen.loadingAt = t; }
  if (seen.titleAt < 0 && ram.mode == 0 && same(ram.memory, wantedTitle.video)) { seen.titleAt = t; }
}
const banner = tapeData.firmware.banner.filter((line) => line).map((line) => line.trimEnd()).join('|');
check(seen.texts.includes(banner), 'LOAD TAPE: the banner of the machine: '+seen.texts[0]);
check(seen.texts.includes(banner+'|RUN"|Press PLAY then any key:|Loading PYJ block 1'), 'LOAD TAPE: the firmware\'s text: '+seen.texts.filter((text) => text.includes('Press')).pop());
check(seen.texts[seen.texts.length-1] == '                Loading', 'LOAD TAPE: the BASIC\'s Loading in the middle: '+JSON.stringify(seen.texts[seen.texts.length-1]));
check(seen.cursor > 100, 'LOAD TAPE: the cursor shows while the machine waits: '+seen.cursor);
check(seen.loaders.length == 2 && seen.loaders.every((l) => l.phase == 'done' && l.sumOk === true && l.motor === false), 'LOAD TAPE: both blocks loaded with the right sum: '+JSON.stringify(seen.loaders));
check(seen.loaders.length == 2 && seen.loaders[0].stored == TapeLoadingModel.SCREEN_BYTES && seen.loaders[1].stored == TapeLoadingModel.PROGRAM_BYTES, 'LOAD TAPE: the bytes of the remake\'s blocks');
check(seen.still > 500 && seen.moved == 0, 'LOAD TAPE: the picture stands while a block loads: '+seen.moved+' of '+(seen.still+seen.moved));
check(seen.loadingAt > 0 && seen.titleAt < 0, 'LOAD TAPE: the loading screen; the title is the next model\'s: '+seen.loadingAt+', '+seen.titleAt);
// ★ the end: the original's title with its tune (mainModel.js as
// TapeTitleModel) — the tune once round, then the menu
const tapeTitle = app.model;
check(tapeTitle.id == 'MainModel' && tapeTitle.tape === true && t < 120000, 'LOAD TAPE: the title at the end: '+tapeTitle.id+' at '+t);
const tapeTune = plays[plays.length-1];
const tapeTitleStart = app.now;
while (app.model === tapeTitle && app.now-tapeTitleStart < 45000) { app.now += 20; tapeTitle.loopModel(app.now); }
check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startTapeLoading',
      'LOAD TAPE: back to the menu on its item when the tune has gone round: '+app.model.id);
check(Math.abs(app.now-tapeTitleStart-audio.tuneMs('titleTune')-500) <= 60 && JSON.stringify(tapeTune) == JSON.stringify(['sounds', 'titleTune', {repeat: false}]),
      'LOAD TAPE: the prepared tune once round, not repeated: '+JSON.stringify(tapeTune)+' in '+(app.now-tapeTitleStart)+' ms');
// a key on that title goes back to the menu, not into a game
app.setModel('TapeTitleModel');
app.now += 20; app.model.loopModel(app.now);
posted.length = 0;
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'MenuModel' && !posted.some((m) => m.id == 'init'), 'LOAD TAPE: a key on the title goes back to the menu');
audio.writeChip = realWriteChip;
check(tapeData.tape.screen.pilotPulses == 3222 && tapeData.loader.count == 2162 && tapeData.program.count == 34976, 'tape data');
// the title's colours on the screen
app.setModel('TapeLoadingModel');
const again = app.model;
again.show(wantedTitle);
check(again.screenEntity.videoRAM.pens.join() == wantedTitle.inks.join() && again.borderEntity.bkColor == CPCColor.color(wantedTitle.border), 'LOAD TAPE: the title\'s pens and border');
// a key leaves at once
app.now += 20; app.model.loopModel(app.now);
app.model.handleEvent({id: 'keyPress', key: 'Escape'});
check(app.model.id == 'MenuModel', 'LOAD TAPE: Escape goes back to the menu');

console.log('runapp (CPC): '+checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
