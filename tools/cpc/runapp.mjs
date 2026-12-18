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
 * - menu: osm položek, šestá `PLATFORM` s textem `AMSTRAD CPC`, další
 *   platforma v pořadí serveru (ZX → C64 → CPC → ZX); pruh titulky bajt po
 *   bajtu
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
globalThis.Worker = class { constructor(url) { this.url = url; } postMessage(m) { posted.push(m); } };
Object.assign(window, {appPrefix: 'pj', appPlatforms: ['zx', 'c64', 'cpc'], appPlatformName: 'cpc', appName: 'PYJAMARAMA', clientIP: '127.0.0.1', innerHeight: 600,
                       addEventListener() {}, location: {href: ''}});
globalThis.atob = globalThis.atob || ((t) => Buffer.from(t, 'base64').toString('binary'));

const dir = url.pathToFileURL(ROOT+'app/cpc/');
const { appPlatform } = await import(new URL('appPlatform.js', dir));
const { GameApp } = await import(new URL('gameApp.js', dir));
const { MenuModel } = await import(new URL('menuModel.js', dir));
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
app.loadDataFiles = (keys, cb) => { const f = {}; keys.forEach((k) => { f[k] = store['pj.'+k] ? JSON.parse(store['pj.'+k]) : {}; }); cb(f, undefined, 'storage'); };
app.fetchData = () => '';
app.bootDone();
const menu = app.model;
check(menu.id == 'MenuModel', 'menu after the boot: '+menu.id);
check(menu.menuItems.length == 8 && menu.menuItems[5].event.id == 'switchPlatform', 'PLATFORM is the sixth item of eight');
check(menu.getMenuData(menu, 't2', 5) == 'AMSTRAD CPC', 'platform label');
check(menu.getMenuData(menu, 'numberOfItems') == 8, 'numberOfItems');
check(menu.titleEntity && menu.titleEntity.id == 'CPCVideoRAMEntity', 'title strip entity');
check(menu.menuEntity.menuEntities.length == 8, 'eight rows built');
const lastY = menu.menuEntity.y+menu.menuEntity.itemY(7)+menu.menuEntity.options.itemHeight;
check(lastY <= 22*8, 'the menu ends above the version line: '+lastY);

// the strip is the lines 0-71 of the title, byte for byte, the rest empty
const title = new ScreenComposer(screen).title();
const strip = MenuModel.logo(title);
check(strip.video.length == 0x4000 && strip.mode == 0 && strip.inks.length == 16, 'strip sizes');
let ink = 0;
for (let y = 0; y < 200; y++) {
  for (let x = 0; x < 80; x++) {
    const at = (y >> 3)*80+(y & 7)*0x800+x;
    check(strip.video[at] == (y < ScreenLayout.LOGO_LINES ? title.video[at] : 0), 'strip video '+y+','+x);
    ink += strip.video[at] ? 1 : 0;
  }
}
check(ink > 500, 'the strip is not empty: '+ink);
check(menu.titleEntity.videoRAM.mode == 0 && menu.titleEntity.videoRAM.pens.join() == title.inks.join() && Buffer.compare(Buffer.from(menu.titleEntity.videoRAM.memory), Buffer.from(strip.video)) == 0, 'the menu shows the strip in the title\'s mode and pens');
check(title.border == 0, 'title border black');

const pump = () => { app.now += 10; app.model.loopModel(app.now); };
// --- the dialogs open and close
const dialogs = [['setSounds', 'CPCVolumeEntity'], ['setSettings', 'CPCSettingsEntity'], ['setPlayerName', 'CPCPlayerNameEntity']];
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
check(menu.desktopEntity.modalEntity && menu.desktopEntity.modalEntity.contentEntity.id == 'CPCPlayerNameEntity', 'START GAME without a name: PLAYER NAME');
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
window.location = {href: 'https://example.test/pyjamarama/?devPlatform=cpc', replace: (url) => { replaced = url; }};
menu.handleEvent({id: 'switchPlatform'});
await new Promise((resolve) => setTimeout(resolve, 20));
check(cookie !== null && cookie.startsWith('pjPlatform=zx;') && cookie.includes('path=/'), 'PLATFORM from cpc writes the cookie pjPlatform=zx: '+cookie);
check(replaced == 'https://example.test/pyjamarama/', 'PLATFORM restarts the page without devPlatform: '+replaced);
check(app.switchPlatform('cpc') === false && app.switchPlatform('msx') === false, 'the running and an unknown platform are refused');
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
const wantedTune = new TitleTune(tuneData).script(tuneFrames.length);
check(tuneFrames.length >= 99 && tuneFrames.length <= 102 && tuneFrames.every((f, i) => f[0] == 'sounds' && f[1].frame === i),
      'the tune: a frame a hundredth, a second of it: '+tuneFrames.length);
check(tuneFrames.every((f, i) => JSON.stringify(f[1].writes) == JSON.stringify(wantedTune[i])),
      'the tune\'s frames are the player\'s');
check(tuneFrames.reduce((n, f) => n+f[1].writes.length, 0) > 100, 'the tune writes to the chip');
check(audio.tuneRounds() == 0 && Math.abs(audio.tuneRoundMs()-35144) < 2 && TitleTune.ROUND_FRAMES == 3520 && TitleTune.FRAME_US == 9984,
      'the tune\'s round: '+audio.tuneRoundMs()+' ms');
// a hidden tab: the loop stands for five seconds, the tune goes on from where it is
app.now += 5000; main.cancelEvent('titleWaitEnd'); main.sendEvent(ScreenLayout.TITLE_WAIT_MS-6000, {id: 'titleWaitEnd'});
const beforeGap = tuneFrames.length;
main.loopModel(app.now);
check(tuneFrames.length == beforeGap+1 && tuneFrames[beforeGap][1].frame === beforeGap, 'after a gap of the loop one frame, nothing caught up');
while (app.model === main && app.now-mainStart < 20000) { app.now += 20; main.loopModel(app.now); }
const demo = app.model;
check(demo.id == 'GameModel' && demo.demo === true, 'the title\'s wait is over: the demo: '+demo.id);
check(Math.abs(app.now-mainStart-ScreenLayout.TITLE_WAIT_MS) <= 40 && ScreenLayout.TITLE_WAIT_MS == 6950, 'the title waits '+ScreenLayout.TITLE_WAIT_MS+' ms: '+(app.now-mainStart));
const demoInit = posted.find((m) => m.id == 'init');
check(demoInit && demoInit.initData.demo === true && demoInit.initData.passMs == ScreenLayout.DEMO_MS && ScreenLayout.DEMO_MS == 80
      && Object.keys(demoInit.initData.data).sort().join() == 'cpc/game,cpc/panel,cpc/rooms,cpc/sprites', 'the demo\'s init message: '+(demoInit && Object.keys(demoInit.initData.data)));
check(!posted.some((m) => m.id == 'controls'), 'the demo sends no controls');
demo.drawModel = () => {};
const played = audio.tuneState.count, sent = tuneFrames.length;
app.now += 20; demo.loopModel(app.now);
const carried = tuneFrames[sent] && tuneFrames[sent][1].writes;
check(audio.tuneState.count >= played && audio.tuneState.count <= played+2 && carried && carried.length >= 8 && carried.every((w) => w[0] == 0)
      && carried[0][1] == 7 && [8, 9, 10].includes(carried[carried.length-1][1]),
      'the demo takes the tune over: the chip\'s registers first, the mixer ahead, the volumes last: '+JSON.stringify(carried));
for (let t = 0; t < 1000; t += 20) { app.now += 20; demo.loopModel(app.now); }
check(audio.tuneState.count >= played+99 && audio.tuneState.count <= played+103, 'the tune plays on through the demo: '+(audio.tuneState.count-played));
const heardBefore = tuneFrames.length;
let demoDrawn = 0; demo.drawModel = () => { demoDrawn++; };
app.worker.onmessage({data: {id: 'frame', session: app.workerSession, pass: 0, video: new Uint8Array(0x4000), mode: 0, inks: new Array(16).fill(0), border: 0, room: 1, demo: true, holdMs: 80}});
check(tuneFrames.length == heardBefore && demoDrawn == 1, 'a frame of the demo is drawn and makes no sound of its own');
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
check(audio.tuneState.count >= atEnd && audio.tuneState.count <= atEnd+2, 'the title after the demo goes on with the tune');
app.model.handleEvent({id: 'titleWaitEnd'});
check(app.model.id == 'GameModel' && app.model.demo === true, 'and its wait ends in the demo again');
// a key in the demo starts the game
posted.length = 0;
app.model.handleEvent({id: 'keyPress', key: 'x'});
check(app.model.id == 'GameModel' && app.model.demo === false && posted.some((m) => m.id == 'init' && !m.initData.demo), 'a key in the demo -> the game');
app.model.handleEvent({id: 'keyPress', key: 'Escape'});
app.model.desktopEntity.modalEntity.handleEvent({id: 'exitGame'});
app.model.handleEvent({id: 'MenuModel'});
audio.writeChip = realWriteChip;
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
// CPC-M6: the game's sound — the firmware's model on the bus `game`, fed by the worker's screens
const gameFrames = [];
audio.writeChip = (bus, batch) => gameFrames.push([bus, batch]);
check(game.sound === true && audio.gameState && audio.gameState.sound.ticker === false, 'the game opens the firmware\'s sound, no tune');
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
check(gameFrames.every((f, i) => JSON.stringify(f[1].writes) == JSON.stringify(wantedGame[i])), 'the game\'s frames are the firmware\'s');
check(gameFrames[0][1].writes.length == 15 && gameFrames.slice(1, quiet).every((f) => f[1].writes.length == 0), 'the game starts with the three rests of the title\'s key');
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
check(audio.gameState.heard.length == 0 && gameFrames.slice(burst).every((f, i) => JSON.stringify(f[1].writes) == JSON.stringify(wantedGame[burst+i])),
      'screens 27 ms apart on the game\'s clock: their sounds three hundredths apart');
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
pause.handleEvent({id: 'exitGame'});
check(app.model.id == 'GameOverModel' && posted.some((m) => m.id == 'reset'), 'EXIT GAME: game over and the worker reset');
app.model.handleEvent({id: 'MenuModel'});
check(app.model.id == 'MenuModel', 'game over -> menu');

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
const tapeTune = [];
audio.writeChip = (bus, batch) => tapeTune.push([bus, batch]);
const tapeTitleStart = app.now;
while (app.model === tapeTitle && app.now-tapeTitleStart < 45000) { app.now += 20; tapeTitle.loopModel(app.now); }
check(app.model.id == 'MenuModel' && app.model.menuItems[app.model.menuOptions.selection].event.id == 'startTapeLoading',
      'LOAD TAPE: back to the menu on its item when the tune has gone round: '+app.model.id);
check(Math.abs(app.now-tapeTitleStart-audio.tuneRoundMs()) <= 60 && tapeTune.length >= 3520 && tapeTune.length <= 3523,
      'LOAD TAPE: the tune once round, '+tapeTune.length+' frames in '+(app.now-tapeTitleStart)+' ms');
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
