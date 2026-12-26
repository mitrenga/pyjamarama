#!/usr/bin/env node
/**
 * Kostra aplikace verze C64 bez prohlížeče: modely se postaví, menu má
 * položku PLATFORM, dialogy se otevřou a zavřou, LOAD TAPE projde celý.
 *
 *   ./tools/c64/runapp.mjs
 *
 * `app/c64/*.js` se načtou v Node s atrapami prohlížeče (`localStorage`,
 * `document`, `Worker`, plátno) a aplikace se krokuje ručně. Kontroluje se:
 *
 * - start: `C64BootModel`, bez dat chybový panel, s daty `MenuModel`
 * - menu: osm položek, šestá `SWITCH TO` s hodnotou `ZX`, další
 *   platforma v pořadí serveru; texty vlevo nahoře
 * - scéna za menu (`menuScene.js`): snímky proti scéně přehrané třídami,
 *   které si nástroj načte sám, podlaha, sprajty Wallyho a rukavice, menu
 *   ukazuje snímek podle času dokola, pod dialogem scéna stojí
 * - dialogy SOUNDS / SETTINGS / PLAYER NAME, okno gesta pro zvuk, ABOUT,
 *   HALL OF FAME, GAME OVER
 * - hra: `init` workeru (semínko, `passMs`, data), snímek do `GameAreaEntity`
 *   (bitmapa, barvy, sprajty, rámeček), ovládání, pauza
 * - zvuk: ukázka hlasitosti, převod cyklů na vzorky; pruhy rámečku
 * - **LOAD TAPE** (`tapeLoadingModel.js` + `turboLoader.js`): psané příkazy
 *   a zprávy KERNALu v pořadí originálu, zhasnutá obrazovka, pruhy zavaděče
 *   po řádcích rastru (pilot 25–26 řádků na pruh, data 6–8 a 12–14, barvy po
 *   jedné), na konci úvodní obrazovka originálu s hudbou (`mainModel.js`
 *   jako `TapeTitleModel`) – hudba jednou dokola nebo klávesa a menu
 * - **START GAME**: úvodní obrazovka originálu (`mainModel.js`) s hudbou po
 *   přerušeních (`audioManager.js` `playTune` proti `titleTune.js`), po
 *   čekání `TITLE_WAIT_MS` ukázková hra (`GameModel` v režimu ukázky, worker
 *   s `demo`), hudba přechází mezi modely, po `demoEnd` zase úvod, klávesa
 *   → hra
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
Object.assign(window, {appPrefix: 'pj', appPlatforms: ['zx', 'c64'], appPlatformName: 'c64', appName: 'PYJAMARAMA', clientIP: '127.0.0.1', innerHeight: 600,
                       addEventListener() {}, location: {href: ''}});
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));

const dir = url.pathToFileURL(ROOT+'app/c64/');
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
const { TitleTune } = await import(new URL('titleTune.js', dir));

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
check(app.model && app.model.id == 'C64BootModel', 'boot model first: '+(app.model && app.model.id));
check(posted.length == 0, 'nothing posted to the worker at start');
check(app.worker.url.indexOf('app/c64/gameWorker.js') == 0, 'worker url '+app.worker.url);

// --- the boot without data: an error, no menu
const errors = console.error; let logged = [];
console.error = (...a) => logged.push(a.join(' '));
app.bootDone();
console.error = errors;
check(app.model.id == 'C64BootModel' && app.model.desktopEntity.modalEntity && app.model.desktopEntity.modalEntity.id == 'ZXErrorEntity', 'error panel over the boot without data');
check(logged.some((l) => /could not be loaded/.test(l)), 'the error is logged');

// --- with data: the menu
const screen = JSON.parse(fs.readFileSync(ROOT+'data/c64/screen.json', 'utf8'));
store['pj.global'] = fs.readFileSync(ROOT+'data/global.json', 'utf8');
store['pj.c64/screen'] = JSON.stringify(screen);
// the menu's scene is played by the game's routines over the game's data
for (const key of MenuScene.DATA_FILES) { store['pj.'+key] = fs.readFileSync(ROOT+'data/'+key+'.json', 'utf8'); }
app.loadDataFiles = (keys, cb) => { const f = {}; keys.forEach((k) => { f[k] = store['pj.'+k] ? JSON.parse(store['pj.'+k]) : {}; }); cb(f, undefined, 'storage'); };
app.fetchData = () => '';
app.bootDone();
let menu = app.model;
check(menu.id == 'MenuModel', 'menu after the boot: '+menu.id);
check(menu.menuItems.length == 8 && menu.menuItems[5].event.id == 'switchPlatform' && menu.menuItems[5].t1 == 'SWITCH TO', 'SWITCH TO is the sixth item of eight');
check(menu.getMenuData(menu, 't2', 5) == 'ZX' && menu.menuEntity.menuEntities[5][1].text == 'ZX', 'its value is the other version: '+menu.getMenuData(menu, 't2', 5));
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
  globalThis.RoomRenderer = loadClassicScript(ROOT+'app/c64/roomRenderer.js');
  const GameLogic = loadClassicScript(ROOT+'app/c64/gameLogic.js');
  const files = {};
  for (const key of MenuScene.DATA_FILES) { files[key] = JSON.parse(store['pj.'+key]); }
  const own = MenuScene.compose(GameLogic, files);
  check(own.length == frames.length, 'the scene has '+own.length+' frames: '+frames.length);
  const same = (a, b) => Buffer.compare(Buffer.from(a.bank), Buffer.from(b.bank)) == 0 && Buffer.compare(Buffer.from(a.vic), Buffer.from(b.vic)) == 0;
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
    for (let i = 0; i < 40*8; i++) { ink += frame.bank[ScreenLayout.BITMAP+(23-MenuScene.RAISE)*40*8+i] ? 1 : 0; under += frame.bank[ScreenLayout.BITMAP+23*40*8+i] ? 1 : 0; }
    check(ink > 300 && under == 0, 'scene frame '+n+': the floor '+ink+', under it '+under);
    changes += n > 0 && !same(frames[n-1], frame) ? 1 : 0;
  }
  check(changes > frames.length/2, 'the scene moves: '+changes+' of '+frames.length);
  // Wally's two sprites all the round, the glove's for a while; he walks right and flies back left
  let gloves = 0, right = 0, left = 0;
  for (let n = 0; n < frames.length; n++) {
    const frame = frames[n];
    check((frame.vic[0x15] & 0x60) == 0x60, 'scene frame '+n+': Wally\'s sprites');
    gloves += (frame.vic[0x15] & 0x10) != 0 ? 1 : 0;
    if (n > 0) {
      const before = ((f) => f.vic[2*5] | ((f.vic[0x10] >> 5 & 1) << 8))(frames[n-1]), now = frame.vic[2*5] | ((frame.vic[0x10] >> 5 & 1) << 8);
      right += now > before ? 1 : 0;
      left += now < before ? 1 : 0;
    }
  }
  check(gloves > 10 && gloves < frames.length/3, 'the glove is out for a while: '+gloves);
  check(right > 100 && left > 10 && left < right, 'Wally walks right and flies back: '+right+', '+left);

  // the menu shows the frame that belongs to the time, round and round
  const seen = new Set();
  let wrong = 0, wrapped = false, last = -1;
  for (let n = 0; n < Math.ceil(ms*1.2/10); n++) {
    pump();
    const index = MenuScene.frameAt(frames, app.now-menu.sceneStart);
    const frame = frames[index];
    wrong += menu.sceneIndex == index && Buffer.compare(Buffer.from(menu.sceneEntity.bitmapRAM.bitmap), Buffer.from(frame.bank.subarray(ScreenLayout.BITMAP, ScreenLayout.BITMAP+ScreenLayout.BITMAP_SIZE))) == 0 && menu.sceneEntity.frameSprites && Buffer.compare(Buffer.from(menu.sceneEntity.frameSprites.registers || frame.vic), Buffer.from(frame.vic)) == 0 ? 0 : 1;
    wrapped = wrapped || index < last;
    last = index;
    seen.add(index);
  }
  check(wrong == 0, 'the menu shows the scene\'s frame of the time: '+wrong+' wrong');
  check(seen.size == frames.length && wrapped, 'every frame is shown and the scene starts again: '+seen.size);
}

// --- SOUNDS, SETTINGS and PLAYER NAME are screens of their own on SceneryModel
const screens = [['setSounds', 'SoundsModel', 'volumeEntity', 'C64VolumeEntity', 'SOUNDS'], ['setSettings', 'SettingsModel', 'settingsEntity', 'C64SettingsEntity', 'SETTINGS'], ['setPlayerName', 'PlayerNameModel', 'playerNameEntity', 'C64PlayerNameEntity', 'PLAYER NAME']];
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
check(app.model.id == 'NewPlayerModel' && app.model.playerNameEntity && app.model.playerNameEntity.id == 'C64PlayerNameEntity', 'START GAME without a name: PLAYER NAME');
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
window.location = {href: 'https://example.test/pyjamarama/?devPlatform=c64', replace: (url) => { replaced = url; }};
{
  const names = ['ZX SPECTRUM'];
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
check(cookie !== null && cookie.startsWith('pjPlatform=zx;') && cookie.includes('path=/'), 'OK on the last row writes the cookie pjPlatform=zx: '+cookie);
check(replaced == 'https://example.test/pyjamarama/', 'and restarts the page without devPlatform: '+replaced);
check(app.switchPlatform('c64') === false && app.switchPlatform('cpc') === false, 'the running and an unknown platform are refused');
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

// --- the game
app.inputEventsManager.needEventForAudio = () => false;
// ★ START GAME: the original's title with its tune (mainModel.js), the
// demo after its wait, the title again after the demo, a key starts a game
store['pj.c64/sound'] = fs.readFileSync(ROOT+'data/c64/sound.json', 'utf8');
const tuneData = JSON.parse(store['pj.c64/sound']).tune;
const audio = app.audioManager;
audio.titleTune = new TitleTune(tuneData);
const tuneFrames = [];
const realWriteChip = audio.writeChip;
audio.writeChip = (bus, batch) => tuneFrames.push([bus, batch]);
// what the models start on a bus, and the buses that are open
const plays = [];
const realPlaySound = audio.playSound, realOpenBus = audio.openBus, realCloseBus = audio.closeBus;
audio.playSound = (bus, sound, options) => plays.push([bus, sound, options]);
audio.openBus = (bus) => { audio.buses[bus] = {closeBus: () => true, continueBus: () => {}, stopBus: () => {}, pauseBus: () => {}, muteBus: () => {}, getState: () => 'running', busIsReady: () => true, error: false}; audio.audioDataCache[bus] = {}; };
posted.length = 0;
app.model.handleEvent({id: 'startGame'});
const main = app.model;
check(main.id == 'MainModel' && main.tape === false && main.carried === false, 'START GAME -> the title: '+main.id);
check(posted.length == 0, 'the title does not start the worker');
const mainScreen = main.screenEntity.bitmapRAM, mainWanted = new ScreenComposer(screen).title();
check(main.screenEntity.hide === false && Buffer.compare(Buffer.from(mainScreen.bitmap), Buffer.from(mainWanted.bitmap)) == 0
      && Buffer.compare(Buffer.from(mainScreen.matrix), Buffer.from(mainWanted.matrix)) == 0, 'the title is the composer\'s');
check(main.borderEntity.bkColor == main.desktopEntity.bkColor && main.borderEntity.bkColor != '#000000', 'the title\'s border: '+main.borderEntity.bkColor);
const mainStart = app.now;
for (let t = 0; t < 1000; t += 20) { app.now += 20; main.loopModel(app.now); }
// ? the tune is a prepared script of the chip, made once and played over and over
check(tuneFrames.length == 0, 'the title feeds the chip nothing by itself: '+tuneFrames.length);
check(JSON.stringify(plays) == JSON.stringify([['sounds', 'titleTune', {repeat: true}]]), 'the title starts the prepared tune, repeated: '+JSON.stringify(plays));
const roundScript = audio.tuneScript('titleTune');
const wantedTune = new TitleTune(tuneData).script(1760);
const wantedStart = wantedTune.shift();
check(roundScript && roundScript.script.length == 1760 && audio.tuneScript('titleTune') === roundScript && audio.audioData('sounds', 'titleTune', false) === roundScript,
      'the tune\'s round is made once: '+(roundScript && roundScript.script.length)+' frames');
check(roundScript.script.every((frame, i) => i == 0 || JSON.stringify(frame) == JSON.stringify(wantedTune[i])), 'the round\'s frames are the player\'s interrupts');
const firstFrame = roundScript.script[0], setBy0A6F = wantedStart.filter((w) => w[2] !== 0);
check(firstFrame.length == setBy0A6F.length+wantedTune[0].length && setBy0A6F.every((w, i) => firstFrame[i][0] == 0 && firstFrame[i][1] == w[1] && firstFrame[i][2] == w[2])
      && JSON.stringify(firstFrame.slice(setBy0A6F.length)) == JSON.stringify(wantedTune[0]), 'the first frame: what $0A6F sets, then the first interrupt');
// a round later the chip has the bytes $0A6F sets: the script played again changes nothing
const chipAfter = new Array(0x19).fill(0);
roundScript.script.forEach((frame) => frame.forEach((w) => { chipAfter[w[1]] = w[2]; }));
check(setBy0A6F.every((w) => chipAfter[w[1]] == w[2]), 'a round leaves the chip as $0A6F set it');
check(Math.round(audio.tuneMs('titleTune')) == 29335, 'the tune\'s round: '+audio.tuneMs('titleTune')+' ms');
while (app.model === main && app.now-mainStart < 20000) { app.now += 20; main.loopModel(app.now); }
const demo = app.model;
check(demo.id == 'GameModel' && demo.demo === true, 'the title\'s wait is over: the demo: '+demo.id);
check(Math.abs(app.now-mainStart-ScreenLayout.TITLE_WAIT_MS) <= 40 && ScreenLayout.TITLE_WAIT_MS == 13980, 'the title waits '+ScreenLayout.TITLE_WAIT_MS+' ms: '+(app.now-mainStart));
const demoInit = posted.find((m) => m.id == 'init');
check(demoInit && demoInit.initData.demo === true && demoInit.initData.passMs == ScreenLayout.PASS_MS && ScreenLayout.PASS_MS == 40
      && Object.keys(demoInit.initData.data).join() == 'c64/rooms,c64/sprites,c64/panel,c64/game', 'the demo\'s init message');
check(!posted.some((m) => m.id == 'controls'), 'the demo sends no controls');
demo.drawModel = () => {};
check(plays.length == 1 && ('sounds' in audio.buses) && audio.tuneCarried === false, 'the demo takes the tune over: the bus stays open, nothing is started again');
for (let t = 0; t < 1000; t += 20) { app.now += 20; demo.loopModel(app.now); }
check(plays.length == 1 && tuneFrames.length == 0, 'the tune plays on through the demo by itself');
const demoBank = new Uint8Array(16384), demoVic = new Uint8Array(47);
const heardBefore = tuneFrames.length;
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 0, bank: demoBank, vic: demoVic, border: 0, room: 1, demo: true, sid: [[0, 4, 0]], clock: 0}});
check(tuneFrames.length == heardBefore, 'a frame of the demo makes no sound of the game');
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
app.worker.onmessage({data: {id: 'demoEnd', session: app.workerSession}});
audio.writeChip = realWriteChip;
// Escape (and the X of the border) on the title: the panel OPTIONS, as manicminer; the title goes on under it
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
  app.model.handleEvent({id: 'startGame'});
}
// a key on the title starts the game, and the tune's bus is closed
posted.length = 0;
audio.playSound = realPlaySound;
audio.openBus = realOpenBus;
app.model.handleEvent({id: 'keyPress', key: 'x'});
const game = app.model;
check(game.id == 'GameModel' && game.demo === false, 'a key on the title -> the game: '+game.id);
check(!('sounds' in audio.buses), 'a key on the title: the tune is over');
const init = posted.find((m) => m.id == 'init');
check(init && init.session === app.workerSession && init.initData.passMs == 40 && init.initData.headless === false
      && Object.keys(init.initData.data).join() == 'c64/rooms,c64/sprites,c64/panel,c64/game' && init.initData.room === null
      && init.initData.immortal === false && Array.isArray(init.initData.pokes) && init.initData.pokes.length === 0
      && init.initData.seed >= 0 && init.initData.seed <= 0xFFFF, 'init message: '+JSON.stringify(init && Object.assign({}, init, {initData: Object.assign({}, init.initData, {data: Object.keys(init.initData.data)})})));
check(posted.some((m) => m.id == 'controls' && m.left === false && m.right === false && m.jump === false), 'controls sent after init');
// a frame of the worker
const bank = new Uint8Array(16384), vic = new Uint8Array(47);
bank[0x2000] = 0xAA; bank[0x0C00] = 0x25; bank[0x0FF8] = 0x80; vic[0x11] = 0x3B; vic[0x15] = 1; vic[0x18] = 0x38;
let drawn = 0; game.drawModel = () => { drawn++; };
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 0, bank: bank, vic: vic, border: 5, room: 1}});
const area = game.gameAreaEntity;
check(drawn == 1 && game.needDraw === false, 'the frame draws and clears needDraw (R-037)');
check(area.bitmapRAM.bitmap[0] == 0xAA && area.bitmapRAM.bitmap.length == 8000 && area.bitmapRAM.matrix[0] == 0x25 && area.bitmapRAM.matrix.length == 1000, 'bitmap and matrix out of the bank');
check(area.bitmapRAM.pixelAt(0, 0) == 2 && area.bitmapRAM.pixelAt(1, 0) == 5, 'pixels: set bit high nibble, clear bit low nibble');
check(area.sprites && area.sprites.pointers[0] == 0x80 && area.sprites.registers[0x15] == 1 && area.sprites.memory === bank, 'sprites: pointers, registers, bank');
check(area.bitmapRAM.display === true, 'display on with $D011 bit 4');
check(game.borderEntity.bkColor == '#41b936', 'border green (5): '+game.borderEntity.bkColor);
vic[0x11] = 0x2B;
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 1, bank: bank, vic: vic, border: 0, room: 1}});
check(area.bitmapRAM.display === false && area.bitmapRAM.pixelAt(0, 0) == 0, 'display off shows the border colour');
// a frame of another session does not reach the model
drawn = 0;
app.worker.onmessage({data: {id: 'frame', session: app.workerSession-1, pass: 9, bank: bank, vic: vic, border: 7}});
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
// C64-M6: the sample of SOUNDS is a script of the chip — a plain note without
// the data file, the beginning of the title tune with it
const soundFile = store['pj.c64/sound'];
delete store['pj.c64/sound'];
am.titleTune = null;
const plain = am.volumeSample();
store['pj.c64/sound'] = soundFile;
check(Array.isArray(plain.script) && plain.script.length == 61 && plain.script[0].some((w) => w[1] == 0x18 && w[2] == 0x0F)
      && plain.script[60].some((w) => w[1] == 0x18 && w[2] == 0), 'volume sample without data: a note of a second');
const savedLoad = app.model.loadDataFile;
app.model.loadDataFile = (key) => (store['pj.'+key] ? JSON.parse(store['pj.'+key]) : null);
const sample = am.volumeSample();
check(sample.script.length == AudioManager.SAMPLE_INTERRUPTS+2, 'volume sample: the tune\'s start, a frame an interrupt: '+sample.script.length);
check(sample.script[0].length == 35 && sample.script[1].length == 6 && sample.script[1].every((w) => w.length == 3 && w[0] > 0),
      'volume sample: $0A6F, then the first notes of the three voices');
check(sample.script[sample.script.length-1].some((w) => w[1] == 0x18 && w[2] == 0), 'volume sample ends with the volume down');
const sampleOptions = AudioManager.sampleOptions(am.getTitleTune().period);
check(sampleOptions.lines == 16422 && Math.abs(sampleOptions.rate-59.9956) < 0.001 && sampleOptions.chip == 'SID', 'the sample\'s bus: an interrupt a frame');
check(AudioManager.GAME_OPTIONS.rate == 1000 && Math.abs(AudioManager.GAME_OPTIONS.lines-985.248) < 1e-9, 'the game\'s bus: a millisecond a frame, cycles');
app.model.loadDataFile = savedLoad;
// what a frame sounds like: the chip as the title leaves it first, then the frame's writes
const heard = [];
const savedWrite = am.writeChip;
am.writeChip = (bus, batch) => heard.push([bus, batch]);
am.resetGame();
am.hearFrame({clock: 0, sid: [[0, 0x04, 0x00], [4, 0x0B, 0x00], [8, 0x12, 0x00]]});
check(heard.length == 1 && heard[0][0] == 'game' && heard[0][1].frame === 0 && heard[0][1].writes.length == 38
      && heard[0][1].writes.some((w) => w[1] == 0x18 && w[2] == 0x0F), 'first frame of a game: $0A6F and the frame\'s writes');
am.hearFrame({clock: 40, sid: []});
check(heard.length == 1, 'a frame without writes sends nothing');
am.hearFrame({clock: 80, sid: [[0, 0x04, 0x00], [4, 0x06, 0x00]]});
check(heard.length == 2 && heard[1][1].frame === 80 && JSON.stringify(heard[1][1].writes) == '[[0,24,15],[0,4,0],[4,6,0]]', 'a frame with writes: the volume and the writes at its clock');
// ? the effects of a frame are a prepared sound: made once, kept under the effects' name
const twoEffects = [[0, 0x04, 0x00], [4, 0x06, 0x00], [8, 0x04, 0x21], [14, 0x0B, 0x00], [18, 0x0B, 0x81]];
const preparedEffects = am.frameSound(twoEffects);
check(preparedEffects.name == '040006000421+0B000B81' && am.effects[preparedEffects.name] === preparedEffects && am.frameSound(twoEffects.map((w) => w.slice())) === preparedEffects
      && JSON.stringify(preparedEffects.writes) == JSON.stringify([[0, 0x18, 0x0F]].concat(twoEffects)), 'the effects of a frame are prepared once: '+preparedEffects.name);
am.hearFrame({clock: 120, sid: twoEffects});
check(heard.length == 3 && heard[2][1].frame === 120 && heard[2][1].writes === preparedEffects.writes && Object.keys(am.effects).join() == '0400+0B00+1200,04000600,040006000421+0B000B81',
      'a frame of those effects is given the prepared writes: '+Object.keys(am.effects).join());
am.writeChip = savedWrite;
check(AudioManager.pulse(44100, 985248) == 44100 && AudioManager.pulse(48000, 1) == 1, 'pulse: cycles to samples');
check(am.soundMs('x') == 0, 'no source: no sound');
am.getSampleRate = () => 48000;
am.soundSource = (sound, rate, level) => (sound == 'tapeX' ? {fragments: [48], pulses: [0, 0, 0, 0], volume: level} : false);
check(am.soundMs('tapeX') == 4 && am.soundMs('other') == 0, 'the sound source is asked');
am.soundSource = null;

// --- the border's stripes
check(BorderEntity.style(false) === false && BorderEntity.style('nothing') === false && BorderEntity.style('noise').colors.length == 16
      && BorderEntity.style({colors: [2, 3], stripeHeight: 4}).stripeHeight == 4 && BorderEntity.style({colors: []}) === false, 'styles');
const border = app.model.borderEntity;
border.width = 400; border.height = 300;
border.handleEvent({id: 'setBorderAnimation', value: {colors: [2, 3], stripeHeight: 4}});
border.makeStripes();
check(border.stripes.length == 75 && border.stripes[0].color == '#96282e' && border.stripes[1].color == '#5bd6ce' && border.stripes[74].y == 296, 'regular stripes fill the height');
border.handleEvent({id: 'moveStripes'});
border.makeStripes();
check(border.stripes[0].color == '#5bd6ce', 'the stripes move on');
border.handleEvent({id: 'setBorderAnimation', value: 'noise'});
border.makeStripes();
let sum = 0; border.stripes.forEach((s) => { sum += s.height; });
check(sum == 300 && border.stripes.every((s) => s.height >= 1 && s.height <= 6), 'noise stripes fill the height');
border.handleEvent({id: 'setBorderAnimation', value: false});
check(border.animation === false && border.stripes.length == 0, 'stripes off');

// --- LOAD TAPE: the whole load, stepped by 20 ms
store['pj.c64/tape'] = fs.readFileSync(ROOT+'data/c64/tape.json', 'utf8');
const tapeData = JSON.parse(store['pj.c64/tape']);
const { TapeLoadingModel } = await import(new URL('tapeLoadingModel.js', dir));
app.setModel('TapeLoadingModel');
const tapeModel = app.model;
check(tapeModel.id == 'TapeLoadingModel' && tapeModel.steps.length > 10, 'LOAD TAPE: the model and its script');
const seen = {rows: [], pilot: 0, data: 0, blank: 0, frames: 0, badCover: 0, badStep: 0, badPilot: 0, badData: 0};
const total = tapeModel.steps[tapeModel.steps.length-1].at;
let last = '';
for (let t = 0; t < total-100 && app.model === tapeModel; t += 20) {
  app.now += 20;
  tapeModel.loopModel(app.now);
  const text = tapeModel.textEntity.textRAM;
  const rows = [];
  for (let r = 0; r < 25; r++) { const row = text.rowText(r).trimEnd(); if (row) { rows.push(row); } }
  if (rows.join('|') != last) { last = rows.join('|'); seen.rows = rows; }
  if (tapeModel.textEntity.hide && tapeModel.loaderStart === false) { seen.blank++; }
  const lines = tapeModel.borderEntity.lines;
  if (tapeModel.loaderStart !== false && lines) {
    seen.frames++;
    let at = -tapeModel.borderHeight, ok = true;
    lines.forEach((l, i) => {
      ok = ok && l.line == at && l.height > 0 && l.color >= 0 && l.color < 16;
      at += l.height;
      if (i > 0 && l.color != ((lines[i-1].color+1) & 15)) { seen.badStep++; }
    });
    if (!ok || at != tapeModel.desktopHeight+tapeModel.borderHeight) { seen.badCover++; }
    const inner = lines.slice(1, -1).map((l) => l.height);
    if ((tapeModel.loader.phase == 'pilot' || tapeModel.loader.phase == 'sync') && inner.length > 4) {
      seen.pilot++;
      if (!inner.every((h) => h == 25 || h == 26)) { seen.badPilot++; }
    }
    if (tapeModel.loader.phase == 'data' && tapeModel.loader.stored > 40 && inner.length > 10) {
      seen.data++;
      if (!inner.every((h) => (h >= 6 && h <= 8) || (h >= 12 && h <= 14))) { seen.badData++; }
    }
  }
}
check(seen.rows.join('|').endsWith('READY.|LOAD|PRESS PLAY ON TAPE|OK|SEARCHING|FOUND PYJAMARAMA|LOADING|READY.|RUN'), 'LOAD TAPE: the text of the screen: '+seen.rows.join('|'));
check(seen.blank > 100, 'LOAD TAPE: the screen is off while the KERNAL reads: '+seen.blank);
check(seen.frames > 400 && seen.badCover == 0, 'LOAD TAPE: the stripes cover every line of every frame: '+seen.badCover+' of '+seen.frames);
check(seen.badStep == 0, 'LOAD TAPE: a stripe is the next colour: '+seen.badStep);
check(seen.pilot > 60 && seen.badPilot == 0, 'LOAD TAPE: the pilot is stripes of 25-26 lines: '+seen.badPilot+' of '+seen.pilot);
check(seen.data > 300 && seen.badData == 0, 'LOAD TAPE: the data are stripes of 6-8 and 12-14 lines: '+seen.badData+' of '+seen.data);
check(tapeModel.loader.phase == 'data' && tapeModel.loader.stored > 500, 'LOAD TAPE: the loader got into the data: '+tapeModel.loader.phase+', '+tapeModel.loader.stored+' bytes');
check(app.model === tapeModel, 'LOAD TAPE: the tape model to the end of the unscrambling');
check(tapeData.tape.pilotPulses == 1024, 'tape data');
// ★ the end: the original's title with its tune (mainModel.js as
// TapeTitleModel) — the tune once round, then the menu
const tapeTune = [];
audio.playSound = (bus, sound, options) => tapeTune.push([bus, sound, options]);
for (let t = 0; t < 400 && app.model === tapeModel; t += 20) { app.now += 20; tapeModel.loopModel(app.now); }
const tapeTitle = app.model;
check(tapeTitle.id == 'MainModel' && tapeTitle.tape === true, 'LOAD TAPE: the title at the end: '+tapeTitle.id);
const shown = tapeTitle.screenEntity.bitmapRAM, wanted = new ScreenComposer(screen).title();
check(Buffer.compare(Buffer.from(shown.bitmap), Buffer.from(wanted.bitmap)) == 0 && Buffer.compare(Buffer.from(shown.matrix), Buffer.from(wanted.matrix)) == 0, 'LOAD TAPE: the title is the composer\'s');
const tapeTitleStart = app.now;
while (app.model === tapeTitle && app.now-tapeTitleStart < 40000) { app.now += 20; tapeTitle.loopModel(app.now); }
check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startTapeLoading',
      'LOAD TAPE: back to the menu on its item when the tune has gone round: '+app.model.id);
check(Math.abs(app.now-tapeTitleStart-audio.tuneMs('titleTune')-500) <= 60 && JSON.stringify(tapeTune) == JSON.stringify([['sounds', 'titleTune', {repeat: false}]]),
      'LOAD TAPE: the prepared tune once round, not repeated: '+JSON.stringify(tapeTune)+' in '+(app.now-tapeTitleStart)+' ms');
// a key on that title goes back to the menu, not into a game
app.setModel('TapeTitleModel');
app.now += 20; app.model.loopModel(app.now);
posted.length = 0;
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'MenuModel' && !posted.some((m) => m.id == 'init'), 'LOAD TAPE: a key on the title goes back to the menu');
audio.playSound = realPlaySound;
// a key leaves at once
app.setModel('TapeLoadingModel');
app.now += 20; app.model.loopModel(app.now);
app.model.handleEvent({id: 'keyPress', key: 'Escape'});
check(app.model.id == 'MenuModel', 'LOAD TAPE: Escape goes back to the menu');

console.log('runapp (C64): '+checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
