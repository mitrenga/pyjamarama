#!/usr/bin/env node
/**
 * Verze CPC v bezhlavém Chromiu na vývojovém serveru: boot → menu →
 * PLATFORM dokola přes všechny tři verze → LOAD TAPE (na konci titulka
 * s hudbou) → START GAME: titulka, ukázková hra, zase titulka, klávesa →
 * hra (místnosti vpravo a vlevo) → pauza.
 *
 *   ./tools/cpc/browse.mjs [zx|c64|cpc]
 *   ./tools/cpc/browse.mjs cpc game      # jen hra (CPC-M3): boot → menu → titulka → klávesa →
 *                                        # chůze, skok, dveře do další místnosti, pauza
 *
 * Playwright si bere z mezipaměti npx, Chromium jde na tento stroj
 * (`--host-resolver-rules`), certifikát se nekontroluje. Platforma se
 * nastaví cookie `pjPlatform`, jméno hráče cookie `playerName`. Vypíše se
 * každý `pageerror`, každá odpověď se stavem ≥ 400 a každá chyba konzole;
 * snímky jdou do `build/cpc/shots/browser/`. Co je na snímcích, nástroj
 * neposuzuje – to je na člověku.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const require = createRequire('/home/libmit/.npm/_npx/360550e4913b8759/node_modules/');
const { chromium } = require('playwright-core');
const OUT = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '../../build/cpc/shots/browser/');
fs.mkdirSync(OUT, {recursive: true});
const URL = 'https://willy2.shipard.pro:34444/pyjamarama/';
const browser = await chromium.launch({headless: true, args: ['--host-resolver-rules=MAP willy2.shipard.pro 127.0.0.1', '--autoplay-policy=no-user-gesture-required']});
const context = await browser.newContext({ignoreHTTPSErrors: true, viewport: {width: 1024, height: 768}});
const page = await context.newPage();
const log = [];
page.on('pageerror', (e) => log.push('PAGEERROR '+e.message+' '+(e.stack || '').split('\n').slice(0, 3).join(' | ')));
page.on('console', (m) => { if (m.type() == 'error' || m.type() == 'warning') { log.push('CONSOLE '+m.type()+' '+m.text()); } });
page.on('response', (r) => { if (r.status() >= 400) { log.push('HTTP '+r.status()+' '+r.url()); } });
const info = () => page.evaluate(() => ({platform: window.appPlatformName, platforms: window.appPlatforms, model: window.app && window.app.model && window.app.model.id, modal: window.app && window.app.model && window.app.model.desktopEntity && window.app.model.desktopEntity.modalEntity && window.app.model.desktopEntity.modalEntity.id, src: window.srcVersion, cookie: document.cookie}));
const shot = async (name) => { await page.screenshot({path: OUT+name+'.png'}); console.log(name, JSON.stringify(await info())); };
const key = async (k, wait = 150) => { await page.keyboard.press(k); await page.waitForTimeout(wait); };
const steps = process.argv.slice(2);
const start = steps[0] || 'cpc';
await context.addCookies([{name: 'pjPlatform', value: start, domain: 'willy2.shipard.pro', path: '/'}, {name: 'playerName', value: 'TESTER', domain: 'willy2.shipard.pro', path: '/'}]);
await page.goto(URL, {waitUntil: 'load'});
await page.waitForTimeout(1500);
await shot('01-boot-'+start);
await page.waitForTimeout(9000);
await shot('02-menu-'+start);
if (steps[1] === 'game') {
  // START GAME → titulka → klávesa → hra
  await key('Enter', 2500);
  await shot('20-title');
  await key('x', 2500);
  await shot('21-game-start');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1500);
  await shot('22-game-walk-right');
  await page.keyboard.down('Space');
  await page.waitForTimeout(300);
  await shot('23-game-jump');
  await page.keyboard.up('Space');
  // ke dveřím místnosti 1 (x $6C) se skáče
  for (let i = 0; i < 12; i++) {
    await page.keyboard.down('Space');
    await page.waitForTimeout(700);
    await page.keyboard.up('Space');
    await page.waitForTimeout(200);
  }
  await page.keyboard.up('ArrowRight');
  await shot('24-game-after-door');
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(2000);
  await page.keyboard.up('ArrowLeft');
  await shot('25-game-walk-left');
  await key('Escape', 500);
  await shot('26-pause');
  console.log(log.length ? log.join('\n') : 'bez chyb: žádný pageerror, žádná odpověď >= 400, žádná chyba konzole');
  await browser.close();
  process.exit(0);
}
const order = [];
// PLATFORM dokola přes tři
for (let n = 0; n < 3; n++) {
  const before = (await info()).platform;
  order.push(before);
  for (let i = 0; i < 5; i++) { await key('ArrowDown'); }
  await shot('03-platform-item-'+before);
  await Promise.all([page.waitForNavigation({waitUntil: 'load', timeout: 20000}).catch((e) => log.push('NAV '+e.message)), page.keyboard.press('Enter')]);
  await page.waitForTimeout(11000);
  await shot('04-after-switch-from-'+before);
}
order.push((await info()).platform);
console.log('pořadí platforem: '+order.join(' → '));
// LOAD TAPE
for (let i = 0; i < 6; i++) { await key('ArrowDown'); }
await key('Enter', 500);
for (const t of [2, 5, 8, 11, 14, 17, 20, 23, 27, 31, 36]) {
  await page.waitForTimeout(t == 2 ? 2000 : 3000+(t > 23 ? 1000 : 0)+(t > 31 ? 1000 : 0));
  await shot('05-tape-'+String(t).padStart(2, '0'));
}
// konec kazety: titulka s hudbou; klávesa → menu
await shot('05-tape-end');
await key('x', 800);
for (let i = 0; i < 6; i++) { await key('ArrowUp'); }
await shot('06-menu-after-tape');
// START GAME: titulka s hudbou, po ní ukázková hra, po ukázce zase titulka
await key('Enter', 2500);
await shot('07-title');
// the tune is a prepared script of the bus `sounds`: is it made, and is the bus open?
const chip = () => page.evaluate(() => { const a = window.app && window.app.audioManager; const s = a && a.scripts && a.scripts.titleTune; return a ? {frames: s ? s.script.length : 0, ms: s ? s.ms : 0, bus: 'sounds' in a.buses} : null; });
console.log('hudba po 2,5 s:', JSON.stringify(await chip()));
await page.waitForTimeout(5500);
for (const t of [1, 4, 8, 14, 22, 32, 45, 60, 75, 90]) {
  await page.waitForTimeout(t == 1 ? 1000 : 0);
  await shot('07-demo-'+String(t).padStart(2, '0'));
  const next = {1: 3, 4: 4, 8: 6, 14: 8, 22: 10, 32: 13, 45: 15, 60: 15, 75: 15, 90: 0}[t];
  await page.waitForTimeout(next*1000);
}
console.log('hudba v ukázce:', JSON.stringify(await chip()));
await page.waitForTimeout(7000);
await shot('07-title-after-demo');
console.log('hudba po ukázce:', JSON.stringify(await chip()));
// klávesa na titulce → hra
await key('x', 2500);
await shot('07-game');
await key('ArrowRight', 400);
await shot('08-game-room-right');
await key('ArrowRight', 400);
await key('ArrowRight', 400);
await shot('09-game-room-right3');
await key('ArrowLeft', 400);
await shot('10-game-room-left');
await key('Escape', 500);
await shot('11-pause');
console.log(log.length ? log.join('\n') : 'bez chyb: žádný pageerror, žádná odpověď >= 400, žádná chyba konzole');
await browser.close();
