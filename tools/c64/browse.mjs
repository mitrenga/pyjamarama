#!/usr/bin/env node
/**
 * Verze C64 v bezhlavém Chromiu na vývojovém serveru: boot → menu → START
 * GAME → úvodní obrazovka originálu s hudbou → po čekání ukázková hra →
 * klávesa → hra; s `PYJ_BROWSE_TAPE=1` navíc LOAD TAPE až po úvodní
 * obrazovku na konci a návrat do menu klávesou (trvá přes minutu).
 *
 *   ./tools/c64/browse.mjs
 *
 * Playwright si bere z mezipaměti npx, Chromium jde na tento stroj
 * (`--host-resolver-rules`), certifikát se nekontroluje. Platforma se
 * nastaví cookie `pjPlatform`, jméno hráče cookie `playerName`. Vypíše se
 * každý `pageerror`, každá odpověď se stavem ≥ 400 a každá chyba konzole;
 * snímky jdou do `build/c64/shots/browser/`. Co je na snímcích a co je
 * slyšet, nástroj neposuzuje – to je na člověku; hlídá jen, že běží worker
 * ve správném režimu (hra / ukázka, místnost) a že vznikl worklet čipu.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const require = createRequire('/home/libmit/.npm/_npx/360550e4913b8759/node_modules/');
const { chromium } = require('playwright-core');
const OUT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '../../build/c64/shots/browser/');
fs.mkdirSync(OUT, {recursive: true});
const URL = 'https://willy2.shipard.pro:34444/pyjamarama/';
const browser = await chromium.launch({headless: true, args: ['--host-resolver-rules=MAP willy2.shipard.pro 127.0.0.1', '--autoplay-policy=no-user-gesture-required']});
const context = await browser.newContext({ignoreHTTPSErrors: true, viewport: {width: 1024, height: 768}});
const log = [];
let problems = 0;
const expect = (ok, what) => { if (!ok) { problems++; console.log('  NESEDÍ: '+what); } };

async function open(query) {
  const page = await context.newPage();
  page.on('pageerror', (e) => log.push('PAGEERROR '+e.message+' '+(e.stack || '').split('\n').slice(0, 3).join(' | ')));
  page.on('console', (m) => { if (m.type() == 'error' || m.type() == 'warning') { log.push('CONSOLE '+m.type()+' '+m.text()); } });
  page.on('response', (r) => { if (r.status() >= 400) { log.push('HTTP '+r.status()+' '+r.url()); } });
  await context.clearCookies();
  await context.addCookies([{name: 'pjPlatform', value: 'c64', domain: 'willy2.shipard.pro', path: '/'},
                            {name: 'playerName', value: 'TESTER', domain: 'willy2.shipard.pro', path: '/'}]);
  await page.goto(URL+(query || ''), {waitUntil: 'load'});
  return page;
}

/** stav workeru (jeho globální `state`) */
const info = async (page) => {
  const worker = page.workers().find((item) => item.url().includes('c64/gameWorker'));
  if (!worker) { return {worker: false}; }
  return worker.evaluate(() => (state && state.logic ? {
    worker: true, running: state.running, demo: state.logic.demo, over: state.logic.demoOver, pass: state.pass,
    passMs: state.passMs, room: state.memory[0x1C], lives: state.memory[0x34]} : {worker: true, running: false}));
};
const shot = async (page, name) => {
  await page.screenshot({path: OUT+name+'.png'});
  const state = await info(page);
  console.log(name, JSON.stringify(state));
  return state;
};

// ------------------------------------------------------------ úvod, hudba, ukázková hra
let page;
if (!process.env.PYJ_BROWSE_ONLY_TAPE) {
page = await open('?devSeed=1');
await page.waitForTimeout(12000);
await shot(page, '00-menu');
await page.keyboard.press('Enter');
await page.waitForTimeout(2000);
let state = await shot(page, '01-title');
expect(!state.running, 'po START GAME je úvodní obrazovka originálu, hra neběží: '+JSON.stringify(state));
// ★ úvodní obrazovka čeká 13,98 s; pak bez klávesy ukázková hra
await page.waitForTimeout(13500);
state = await shot(page, '02-demo');
expect(state.running && state.demo === true && state.room === 1 && state.passMs === 64, 'po čekání běží ukázková hra v místnosti 1: '+JSON.stringify(state));
await page.waitForTimeout(15000);
const later = await shot(page, '03-demo-later');
expect(later.running && later.demo === true && later.pass > state.pass+180 && later.pass < state.pass+260,
       'ukázková hra jde dál svým tempem: '+JSON.stringify(later));
if (process.env.PYJ_BROWSE_DEMO) {
  // konec skriptu ukázky: úvodní obrazovka znovu a po čekání ukázka znovu
  const rooms = [];
  let over = false;
  for (let i = 0; i < 500 && !over; i++) {
    state = await info(page);
    if (state.running && !rooms.includes(state.room)) { rooms.push(state.room); }
    over = !state.running;
    await page.waitForTimeout(200);
  }
  await shot(page, '03a-title-after-demo');
  expect(over, 'ukázka skončila; místnosti '+rooms.join(','));
  console.log('místnosti ukázky: '+rooms.join(','));
  await page.waitForTimeout(15500);
  state = await shot(page, '03b-demo-again');
  expect(state.running && state.demo === true, 'po úvodní obrazovce ukázka znovu: '+JSON.stringify(state));
}
// klávesa v ukázce: hra
await page.keyboard.press('Enter');
await page.waitForTimeout(2500);
state = await shot(page, '04-game-from-demo');
expect(state.running && state.demo === false && state.room === 1 && state.lives === 3 && state.passMs === 40,
       'klávesa v ukázce spustí hru: '+JSON.stringify(state));
await page.close();

// klávesa na úvodní obrazovce: hra hned
page = await open('?devSeed=1');
await page.waitForTimeout(12000);
await page.keyboard.press('Enter');
await page.waitForTimeout(3000);
await page.keyboard.press('Enter');
await page.waitForTimeout(2500);
state = await shot(page, '05-game-from-title');
expect(state.running && state.demo === false && state.room === 1, 'klávesa na úvodní obrazovce spustí hru: '+JSON.stringify(state));
await page.close();

}

// ------------------------------------------------------------ LOAD TAPE
if (process.env.PYJ_BROWSE_TAPE) {
  page = await open('?devSeed=1');
  await page.waitForTimeout(12000);
  // LOAD TAPE je sedmá položka menu z osmi
  for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowDown'); await page.waitForTimeout(100); }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(12000);
  await shot(page, '06-tape-loading');
  await page.waitForTimeout(14000);
  await shot(page, '07-tape-title');
  // hudba jednou dokola (29,3 s), pak menu
  await page.waitForTimeout(20000);
  await shot(page, '08-tape-title-later');
  await page.waitForTimeout(12000);
  let state = await shot(page, '09-menu-after-tape');
  expect(!state.running, 'po LOAD TAPE a hudbě je menu, worker neběží: '+JSON.stringify(state));
  await page.close();
}

await browser.close();
log.forEach((line) => console.log(line));
console.log('browse (C64): '+problems+' nesedí, '+log.length+' hlášení prohlížeče');
process.exit(problems || log.length ? 1 : 0);
