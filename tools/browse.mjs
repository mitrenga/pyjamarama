#!/usr/bin/env node
/**
 * Verze ZX v bezhlavém Chromiu na vývojovém serveru: boot → menu → titulka
 * originálu s melodií → ukázková hra → klávesa → hra; pak menu → titulka →
 * klávesa → hra →
 * chůze, skok, přechod místnosti → COLOURS: ORIGINAL → místnost
 * s nepřáteli (`?devImmortal=1`) → poslední život (`?devPoke=`) → obrazovky
 * konce originálu → GameOverModel.
 *
 *   ./tools/browse.mjs
 *
 * Playwright si bere z mezipaměti npx, Chromium jde na tento stroj
 * (`--host-resolver-rules`), certifikát se nekontroluje. Platforma se
 * nastaví cookie `pjPlatform`, jméno hráče cookie `playerName`. Vypíše se
 * každý `pageerror`, každá odpověď se stavem ≥ 400 a každá chyba konzole;
 * snímky jdou do `build/shots/browser/`. Co je na snímcích, nástroj
 * neposuzuje – to je na člověku; hlídá jen, že hra běží (místnost, životy
 * a poloha Wallyho ze stavu workeru).
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const require = createRequire('/home/libmit/.npm/_npx/360550e4913b8759/node_modules/');
const { chromium } = require('playwright-core');
const OUT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '../build/shots/browser/');
fs.mkdirSync(OUT, {recursive: true});
const URL = 'https://willy2.shipard.pro:34444/pyjamarama/';
const browser = await chromium.launch({headless: true, args: ['--host-resolver-rules=MAP willy2.shipard.pro 127.0.0.1', '--autoplay-policy=no-user-gesture-required']});
const context = await browser.newContext({ignoreHTTPSErrors: true, viewport: {width: 1024, height: 768}});
const log = [];
let problems = 0;
const expect = (ok, what) => { if (!ok) { problems++; console.log('  NESEDÍ: '+what); } };

async function open(query, cookies) {
  const page = await context.newPage();
  page.on('pageerror', (e) => log.push('PAGEERROR '+e.message+' '+(e.stack || '').split('\n').slice(0, 3).join(' | ')));
  page.on('console', (m) => { if (m.type() == 'error' || m.type() == 'warning') { log.push('CONSOLE '+m.type()+' '+m.text()); } });
  page.on('response', (r) => { if (r.status() >= 400) { log.push('HTTP '+r.status()+' '+r.url()); } });
  await context.clearCookies();
  await context.addCookies([{name: 'pjPlatform', value: 'zx', domain: 'willy2.shipard.pro', path: '/'},
                            {name: 'playerName', value: 'TESTER', domain: 'willy2.shipard.pro', path: '/'}].concat(cookies || []));
  await page.goto(URL+(query || ''), {waitUntil: 'load'});
  return page;
}

// stav hry se čte z workeru (jeho globální `state`); aplikace sama na
// stránce vidět není
const info = async (page) => {
  const worker = page.workers().find((item) => item.url().includes('gameWorker'));
  if (!worker) { return {worker: false}; }
  return worker.evaluate(() => (state && state.logic ? {
    worker: true, running: state.running, pass: state.pass, room: state.memory[0xE538], lives: state.memory[0xAB55],
    wally: [state.memory[0xAB7A], state.memory[0xAB7B]]} : {worker: true, running: false}));
};
const shot = async (page, name) => {
  await page.screenshot({path: OUT+name+'.png'});
  const state = await info(page);
  console.log(name, JSON.stringify(state));
  return state;
};
/** vzorkuje stav workeru po dobu `ms`: nejmenší y Wallyho a místnosti, kterými prošel */
const watch = async (page, ms) => {
  const seen = {minY: 255, rooms: [], lives: []};
  const until = Date.now()+ms;
  while (Date.now() < until) {
    const state = await info(page);
    if (state.wally) {
      seen.minY = Math.min(seen.minY, state.wally[1]);
      if (!seen.rooms.includes(state.room)) { seen.rooms.push(state.room); }
      if (!seen.lives.includes(state.lives)) { seen.lives.push(state.lives); }
    }
    await page.waitForTimeout(15);
  }
  return seen;
};
const hold = async (page, k, ms) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); };

/** START GAME v menu → titulka originálu (MainModel) → klávesa → hra */
const start = async (page) => {
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);
};
/** stav ukázkové hry z workeru */
const demo = async (page) => {
  const worker = page.workers().find((item) => item.url().includes('gameWorker'));
  return worker ? worker.evaluate(() => (state && state.logic ? {running: state.running, demo: state.logic.demo, over: state.logic.demoOver,
                                          pass: state.pass, room: state.memory[0xE538]} : {running: false})) : {};
};

// ------------------------------------------------------------ titulka, melodie, ukázková hra
let page = await open('?devSeed=1');
await page.waitForTimeout(10000);
await page.keyboard.press('Enter');
await page.waitForTimeout(1500);
let state = await shot(page, '00a-title');
expect(!state.running, 'po START GAME je titulka originálu, hra neběží');
// ★ melodie `$F678` trvá 17,29 s; po ní bez klávesy ukázková hra
await page.waitForTimeout(19500);
await shot(page, '00b-demo');
let shown = await demo(page);
expect(shown.running && shown.demo === true && shown.room === 1, 'po melodii běží ukázková hra v místnosti 1: '+JSON.stringify(shown));
await page.waitForTimeout(12000);
await shot(page, '00c-demo-later');
let later = await demo(page);
expect(later.running && later.demo === true && later.pass > shown.pass+200 && later.room !== 1, 'ukázková hra jde dál do další místnosti: '+JSON.stringify(later));
// klávesa v ukázce: hra
await page.keyboard.press('Enter');
await page.waitForTimeout(2500);
state = await shot(page, '00d-game-from-demo');
shown = await demo(page);
expect(state.running && shown.demo === false && state.room === 1 && state.lives === 3, 'klávesa v ukázce spustí hru: '+JSON.stringify(shown));
await page.close();
// konec skriptu ukázky: zpátky titulka a po melodii ukázka znovu (jen s PYJ_BROWSE_DEMO=1, trvá přes minutu)
if (process.env.PYJ_BROWSE_DEMO) {
  page = await open('?devSeed=1');
  await page.waitForTimeout(10000);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(19500);
  const rooms = [];
  let over = false;
  for (let i = 0; i < 400 && !over; i++) {
    shown = await demo(page);
    if (shown.running && !rooms.includes(shown.room)) { rooms.push(shown.room); }
    over = !shown.running;
    await page.waitForTimeout(200);
  }
  await shot(page, '00e-title-after-demo');
  expect(over && rooms.join(',') === '1,3,6,7,25,22,23,24,19', 'ukázka prošla místnosti skriptu a skončila: '+rooms.join(','));
  await page.waitForTimeout(19500);
  shown = await demo(page);
  expect(shown.running && shown.demo === true, 'po titulce a melodii ukázka znovu: '+JSON.stringify(shown));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1000);
  state = await shot(page, '00f-menu-from-demo');
  expect(!state.running, 'Escape v ukázce vrací do menu');
  await page.close();
}

// ------------------------------------------------------------ hra od menu
page = await open('?devSeed=1');
await page.waitForTimeout(10000);
state = await shot(page, '01-menu');
expect(!state.running, 'po startu je menu, hra neběží');
await start(page);
state = await shot(page, '02-game');
expect(state.running && state.room === 1 && state.lives === 3, 'hra běží v místnosti 1 se třemi životy');
expect(state.wally && state.wally[0] === 0x58 && state.wally[1] === 0x98, 'Wally stojí na $58, $98');
const before = state.pass || 0;
await hold(page, 'ArrowRight', 900);
state = await shot(page, '03-walk-right');
expect(state.wally && state.wally[0] > 0x58, 'chůze vpravo');
expect(state.pass-before >= 25, 'worker tiká ≈ 33× za sekundu');
await page.keyboard.down(' ');
let seen = await watch(page, 500);
await page.keyboard.up(' ');
state = await shot(page, '04-jump');
expect(seen.minY <= 0x98-24, 'skok: Wally vystoupal o 24 bodů (nejvýš y '+seen.minY+')');
await page.waitForTimeout(400);
// ke dveřím vpravo a skokem do nich: místnost 3 (hlídač je na startu v místnosti 8)
await hold(page, 'ArrowRight', 3000);
await page.keyboard.down('ArrowRight');
await page.keyboard.down(' ');
seen = await watch(page, 400);
await shot(page, '05-wipe');
const more = await watch(page, 1200);
await page.keyboard.up(' ');
await page.keyboard.up('ArrowRight');
state = await shot(page, '06-next-room');
expect(seen.rooms.concat(more.rooms).includes(3), 'skokem do dveří vpravo do místnosti 3 (místnosti '+seen.rooms.concat(more.rooms)+')');
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
state = await shot(page, '07-pause');
await page.close();

// ------------------------------------------------------------ COLOURS: ORIGINAL
page = await open('?devSeed=1', [{name: 'colours', value: 'original', domain: 'willy2.shipard.pro', path: '/'}]);
await page.waitForTimeout(10000);
await start(page);
await hold(page, 'ArrowRight', 600);
state = await shot(page, '08-colours-original');
expect(state.running, 'hra běží i s COLOURS: ORIGINAL');
await page.close();

// ------------------------------------------------------------ M4: nepřátelé, vložená hra, konec hry
const end = async (page) => {
  const worker = page.workers().find((item) => item.url().includes('gameWorker'));
  return worker ? worker.evaluate(() => (!state.logic ? {running: false} : {end: state.logic.end, arcade: state.logic.arcade, running: state.running,
                                          energy: 32-state.memory[0xF16A], won: state.logic.won})) : {};
};
// místnost 3 s nepřáteli, nesmrtelný Wally: energie zůstává plná
page = await open('?devSeed=1&devRoom=3&devImmortal=1');
await page.waitForTimeout(10000);
await start(page);
await hold(page, 'ArrowRight', 2500);
state = await shot(page, '09-enemies');
let rules = await end(page);
expect(state.running && state.lives === 3 && rules.energy === 32, 'devImmortal: hra běží s plnou sklenicí (energie '+rules.energy+')');
await page.close();

// poslední život a poslední dílek sklenice: krok → ztráta života →
// obrazovky konce originálu → GameOverModel
page = await open('?devSeed=1&devPoke=FC60:1,FC61:0,F16A:1F');
await page.waitForTimeout(10000);
await start(page);
// ★ životy start hry nastaví až po zápisech `devPoke` (stejně jako
// v originálu) – poslední život se tu zapíše rovnou do paměti workeru
await page.workers().find((item) => item.url().includes('gameWorker')).evaluate(() => { state.memory[0xAB55] = 1; });
state = await shot(page, '10-last-life');
expect(state.lives === 1, 'jeden život (je '+state.lives+')');
await hold(page, 'ArrowRight', 600);
await page.waitForTimeout(6000);
state = await shot(page, '11-end-text');
rules = await end(page);
expect(rules.end === 'text' && rules.running, 'po posledním životě text konce originálu (end '+rules.end+')');
await page.keyboard.press(' ');
await page.waitForTimeout(600);
state = await shot(page, '12-end-stats');
rules = await end(page);
expect(rules.end === 'stats' && rules.running, 'po klávese kroky a procenta (end '+rules.end+')');
await page.keyboard.press(' ');
await page.waitForTimeout(2500);
state = await shot(page, '13-game-over');
rules = await end(page);
expect(!rules.running, 'po druhé klávese worker stojí a hra je v GameOverModel');
await page.waitForTimeout(6000);
await shot(page, '14-after-game-over');
await page.close();

// vložená hra: start v místnosti 21 u vstupu (zápis polohy Wallyho)
page = await open('?devSeed=1&devRoom=21&devImmortal=1');
await page.waitForTimeout(10000);
await start(page);
await shot(page, '15-room-21');
await page.close();

console.log(log.length ? log.join('\n') : 'bez chyb: žádný pageerror, žádná odpověď >= 400, žádná chyba konzole');
console.log(problems ? problems+' věcí nesedí' : 'hra běží: menu, start, chůze, skok, přechod místnosti, pauza');
await browser.close();
process.exit(problems || log.length ? 1 : 0);
