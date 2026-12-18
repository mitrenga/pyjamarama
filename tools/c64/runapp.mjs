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
 * - menu: osm položek, šestá `PLATFORM` s textem `COMMODORE 64`, další
 *   platforma v pořadí serveru; pruh úvodního obrázku bajt po bajtu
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
globalThis.Worker = class { constructor(url) { this.url = url; } postMessage(m) { posted.push(m); } };
Object.assign(window, {appPrefix: 'pj', appPlatforms: ['zx', 'c64'], appPlatformName: 'c64', appName: 'PYJAMARAMA', clientIP: '127.0.0.1', innerHeight: 600,
                       addEventListener() {}, location: {href: ''}});
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));

const dir = url.pathToFileURL(ROOT+'app/c64/');
const { appPlatform } = await import(new URL('appPlatform.js', dir));
const { GameApp } = await import(new URL('gameApp.js', dir));
const { MenuModel } = await import(new URL('menuModel.js', dir));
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
app.loadDataFiles = (keys, cb) => { const f = {}; keys.forEach((k) => { f[k] = store['pj.'+k] ? JSON.parse(store['pj.'+k]) : {}; }); cb(f, undefined, 'storage'); };
app.fetchData = () => '';
app.bootDone();
const menu = app.model;
check(menu.id == 'MenuModel', 'menu after the boot: '+menu.id);
check(menu.menuItems.length == 8 && menu.menuItems[5].event.id == 'switchPlatform', 'PLATFORM is the sixth item of eight');
check(menu.getMenuData(menu, 't2', 5) == 'COMMODORE 64', 'platform label');
check(menu.getMenuData(menu, 'numberOfItems') == 8, 'numberOfItems');
check(menu.titleEntity && menu.titleEntity.id == 'C64BitmapEntity', 'title strip entity');
check(menu.menuEntity.menuEntities.length == 8, 'eight rows built');
const lastY = menu.menuEntity.y+menu.menuEntity.itemY(7)+menu.menuEntity.options.itemHeight;
check(lastY <= 22*8, 'the menu ends above the version line: '+lastY);

// the strip is the rows 13-20 of the title, byte for byte, the rest empty
const title = new ScreenComposer(screen).title();
const strip = MenuModel.logo(title);
check(strip.bitmap.length == 8000 && strip.matrix.length == 1000, 'strip sizes');
for (let row = 0; row < 25; row++) {
  for (let col = 0; col < 40; col++) {
    const cell = row*40+col, src = (row+ScreenLayout.LOGO_ROW)*40+col;
    const inStrip = row < ScreenLayout.LOGO_ROWS;
    check(strip.matrix[cell] == (inStrip ? title.matrix[src] : 0x11), 'strip matrix '+row+','+col);
    for (let l = 0; l < 8; l++) {
      check(strip.bitmap[cell*8+l] == (inStrip ? title.bitmap[src*8+l] : 0), 'strip bitmap '+row+','+col+','+l);
    }
  }
}
// the logo's rows hold something and nothing of it is left outside the picture's 32 columns
let ink = 0;
for (let i = 0; i < ScreenLayout.LOGO_ROWS*40*8; i++) { ink += strip.bitmap[i] ? 1 : 0; }
check(ink > 500, 'the strip is not empty: '+ink);
check(title.border == 1, 'title border white');

const pump = () => { app.now += 10; app.model.loopModel(app.now); };
// --- the dialogs open and close
const dialogs = [['setSounds', 'C64VolumeEntity'], ['setSettings', 'C64SettingsEntity'], ['setPlayerName', 'C64PlayerNameEntity']];
for (const [event, id] of dialogs) {
  let failed = false;
  try { menu.handleEvent({id: event}); } catch (e) { failed = e; }
  const d = menu.desktopEntity.modalEntity;
  check(!failed && d && d.id == 'DialogEntity' && d.contentEntity && d.contentEntity.id == id, event+' opens '+id+(failed ? ': '+failed.stack.split('\n').slice(0, 3).join(' | ') : ''));
  check(menu.titleEntity.hide === true, event+': the strip hidden under the dialog');
  if (d) { d.close(); }
  pump();
  check(!menu.desktopEntity.modalEntity && menu.dialogEntity === null && menu.titleEntity.hide === false, event+': closed, strip back');
}
// START GAME without a name asks for it; with one and no gesture asks for the gesture
app.playerName = '';
menu.handleEvent({id: 'startGame'});
check(menu.desktopEntity.modalEntity && menu.desktopEntity.modalEntity.contentEntity.id == 'C64PlayerNameEntity', 'START GAME without a name: PLAYER NAME');
menu.desktopEntity.modalEntity.close(); pump();
app.playerName = 'TESTER';
app.inputEventsManager.needEventForAudio = () => true;
menu.handleEvent({id: 'startGame'});
const wait = menu.desktopEntity.modalEntity;
check(wait && wait.contentEntity.id == 'WaitForAudioEventEntity' && wait.x == 70 && wait.y == 67 && wait.width == 180, 'gesture window centred: '+(wait && [wait.x, wait.y, wait.width, wait.height]));
wait.close(); pump();
check(!menu.desktopEntity.modalEntity, 'gesture window closed');
// PLATFORM: the next one in the server's order
// svision's own switchPlatform runs (a stand-in here once hid a missing
// import in it): the cookie is written and the page restarts without
// ?devPlatform=
const realDocument = globalThis.document, realLocation = window.location;
let cookie = null, replaced = null;
globalThis.document = new Proxy(realDocument || {}, {set: (target, key, value) => { if (key == 'cookie') { cookie = value; } else { target[key] = value; } return true; }});
window.location = {href: 'https://example.test/pyjamarama/?devPlatform=c64', replace: (url) => { replaced = url; }};
menu.handleEvent({id: 'switchPlatform'});
await new Promise((resolve) => setTimeout(resolve, 20));
check(cookie !== null && cookie.startsWith('pjPlatform=zx;') && cookie.includes('path=/'), 'PLATFORM from c64 writes the cookie pjPlatform=zx: '+cookie);
check(replaced == 'https://example.test/pyjamarama/', 'PLATFORM restarts the page without devPlatform: '+replaced);
check(app.switchPlatform('c64') === false && app.switchPlatform('cpc') === false, 'the running and an unknown platform are refused');
globalThis.document = realDocument; window.location = realLocation;

// --- the screens off the menu
for (const [event, id, back] of [['showAbout', 'AboutModel', 'showAbout'], ['showHallOfFame', 'HallOfFameModel', 'showHallOfFame']]) {
  app.model.handleEvent({id: event});
  check(app.model.id == id, event+' -> '+app.model.id);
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
const wantedTune = new TitleTune(tuneData).script(tuneFrames.length);
check(tuneFrames.length >= 59 && tuneFrames.length <= 61 && tuneFrames.every((f, i) => f[0] == 'sounds' && f[1].frame === i),
      'the tune: an interrupt a frame, a second of it: '+tuneFrames.length);
check(tuneFrames.every((f, i) => JSON.stringify(f[1].writes) == JSON.stringify(wantedTune[i])), 'the tune\'s frames are the player\'s: $0A6F, then the interrupts');
check(audio.tuneRounds() == 0 && audio.tuneRoundMs() == 29335, 'the tune\'s round: '+audio.tuneRoundMs()+' ms');
// a hidden tab: the loop stands for five seconds, the tune goes on from where it is
app.now += 5000; main.cancelEvent('titleWaitEnd'); main.sendEvent(ScreenLayout.TITLE_WAIT_MS-6000, {id: 'titleWaitEnd'});
const beforeGap = tuneFrames.length;
main.loopModel(app.now);
check(tuneFrames.length == beforeGap+1 && tuneFrames[beforeGap][1].frame === beforeGap, 'after a gap of the loop one interrupt, nothing caught up');
while (app.model === main && app.now-mainStart < 20000) { app.now += 20; main.loopModel(app.now); }
const demo = app.model;
check(demo.id == 'GameModel' && demo.demo === true, 'the title\'s wait is over: the demo: '+demo.id);
check(Math.abs(app.now-mainStart-ScreenLayout.TITLE_WAIT_MS) <= 40 && ScreenLayout.TITLE_WAIT_MS == 13980, 'the title waits '+ScreenLayout.TITLE_WAIT_MS+' ms: '+(app.now-mainStart));
const demoInit = posted.find((m) => m.id == 'init');
check(demoInit && demoInit.initData.demo === true && demoInit.initData.passMs == ScreenLayout.DEMO_MS && ScreenLayout.DEMO_MS == 64
      && Object.keys(demoInit.initData.data).join() == 'c64/rooms,c64/sprites,c64/panel,c64/game', 'the demo\'s init message');
check(!posted.some((m) => m.id == 'controls'), 'the demo sends no controls');
demo.drawModel = () => {};
const played = audio.tuneState.count, sent = tuneFrames.length;
app.now += 20; demo.loopModel(app.now);
const carried = tuneFrames[sent] && tuneFrames[sent][1].writes;
check(audio.tuneState.count == played && carried && carried.length == 25 && carried.every((w) => w[0] == 0)
      && carried[0][1] == 0x18 && carried[0][2] == 0x0F && carried[carried.length-1][1] == 0x12,
      'the demo takes the tune over: the chip\'s registers first');
for (let t = 0; t < 1000; t += 20) { app.now += 20; demo.loopModel(app.now); }
check(audio.tuneState.count >= played+59 && audio.tuneState.count <= played+61, 'the tune plays on through the demo: '+(audio.tuneState.count-played));
const demoBank = new Uint8Array(16384), demoVic = new Uint8Array(47);
const heardBefore = tuneFrames.length;
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 0, bank: demoBank, vic: demoVic, border: 0, room: 1, demo: true, sid: [[0, 4, 0]], clock: 0}});
check(tuneFrames.length == heardBefore, 'a frame of the demo makes no sound of the game');
posted.length = 0;
demo.handleEvent({id: 'keyPress', key: 'Escape'});
check(app.model.id == 'MenuModel', 'the demo: Escape goes back to the menu');
// the demo's end: the title again, the tune plays on; its wait ends in the demo again
app.model.handleEvent({id: 'startGame'});
app.model.handleEvent({id: 'titleWaitEnd'});
check(app.model.id == 'GameModel' && app.model.demo === true && audio.tuneState.count == 0, 'START GAME again: the tune from its start');
app.model.drawModel = () => {};
for (let t = 0; t < 200; t += 20) { app.now += 20; app.model.loopModel(app.now); }
const atEnd = audio.tuneState.count;
app.worker.onmessage({data: {id: 'demoEnd', session: app.workerSession}});
check(app.model.id == 'MainModel' && app.model.carried === true && app.model.tape === false, 'the demo\'s end: the title again: '+app.model.id);
app.now += 20; app.model.loopModel(app.now);
check(audio.tuneState.count == atEnd, 'the title after the demo goes on with the tune');
app.model.handleEvent({id: 'titleWaitEnd'});
check(app.model.id == 'GameModel' && app.model.demo === true, 'and its wait ends in the demo again');
app.worker.onmessage({data: {id: 'demoEnd', session: app.workerSession}});
audio.writeChip = realWriteChip;
// a key on the title starts the game
posted.length = 0;
app.model.handleEvent({id: 'keyPress', key: 'x'});
const game = app.model;
check(game.id == 'GameModel' && game.demo === false, 'a key on the title -> the game: '+game.id);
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
pause.handleEvent({id: 'exitGame'});
check(app.model.id == 'GameOverModel' && posted.some((m) => m.id == 'reset'), 'EXIT GAME: game over and the worker reset');
app.model.handleEvent({id: 'MenuModel'});
check(app.model.id == 'MenuModel', 'game over -> menu');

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
audio.writeChip = (bus, batch) => tapeTune.push([bus, batch]);
for (let t = 0; t < 400 && app.model === tapeModel; t += 20) { app.now += 20; tapeModel.loopModel(app.now); }
const tapeTitle = app.model;
check(tapeTitle.id == 'MainModel' && tapeTitle.tape === true, 'LOAD TAPE: the title at the end: '+tapeTitle.id);
const shown = tapeTitle.screenEntity.bitmapRAM, wanted = new ScreenComposer(screen).title();
check(Buffer.compare(Buffer.from(shown.bitmap), Buffer.from(wanted.bitmap)) == 0 && Buffer.compare(Buffer.from(shown.matrix), Buffer.from(wanted.matrix)) == 0, 'LOAD TAPE: the title is the composer\'s');
const tapeTitleStart = app.now;
while (app.model === tapeTitle && app.now-tapeTitleStart < 40000) { app.now += 20; tapeTitle.loopModel(app.now); }
check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startTapeLoading',
      'LOAD TAPE: back to the menu on its item when the tune has gone round: '+app.model.id);
check(Math.abs(app.now-tapeTitleStart-audio.tuneRoundMs()) <= 60 && tapeTune.length == 1761 && tapeTune[0][1].writes.length == 35,
      'LOAD TAPE: the tune once round, '+tapeTune.length+' frames in '+(app.now-tapeTitleStart)+' ms');
// a key on that title goes back to the menu, not into a game
app.setModel('TapeTitleModel');
app.now += 20; app.model.loopModel(app.now);
posted.length = 0;
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'MenuModel' && !posted.some((m) => m.id == 'init'), 'LOAD TAPE: a key on the title goes back to the menu');
audio.writeChip = realWriteChip;
// a key leaves at once
app.setModel('TapeLoadingModel');
app.now += 20; app.model.loopModel(app.now);
app.model.handleEvent({id: 'keyPress', key: 'Escape'});
check(app.model.id == 'MenuModel', 'LOAD TAPE: Escape goes back to the menu');

console.log('runapp (C64): '+checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
