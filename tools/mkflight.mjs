#!/usr/bin/env node
/**
 * Data pro test flight verze ZX: celá dohraná hra od startu originálu jako
 * vstupy workeru.
 *
 *   ./tools/mkflight.mjs [--out testFlightPage.php]
 *
 * Bere záznam `fullgame` (`build/entities/fullgame.json` –
 * `tools/mkfullgame.py` našel klávesy, `tools/traceentities.py` je nahrál
 * na originálu): klávesy každého průchodu hlavní smyčkou a bajty registru R
 * (události `r`).
 *
 * Než data zapíše, **přehraje je workerem** (`app/zx/gameWorker.js`
 * v atrapě workeru, `initData.flight`): poslední obraz každého průchodu
 * musí nést videopaměť originálu bajt po bajtu a po posledním průchodu musí
 * přijít obrazovky konce a `gameOver` s výhrou.
 *
 * Data jdou rovnou do stránky `testFlightPage.php` (konstanta `FLIGHTS`,
 * `tools/flightPage.mjs`), jiný soubor let nemá.
 *
 * Tvar (`testFlightPage.php` ho schová do `appIconSprite`,
 * `app/zx/WORKER-PROTOCOL.md`, `flight`):
 *
 * - `room` – místnost startu záznamu
 * - `keys` – průchody jako běhy `[počet, klávesy, …]`, klávesy jsou písmena
 *   `L`, `R`, `J`
 * - `random` – bajty registru R v pořadí, jak je originál četl
 * - `source`, `passes`, `outcome` – jméno záznamu, počet průchodů a konec
 */
import fs from 'node:fs';
import path from 'node:path';
import {writeFlight} from './flightPage.mjs';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const APP = path.join(ROOT, 'app/zx');
const RECORD = 'build/entities/fullgame.json';

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

function newWorker() {
  const messages = [];
  const file = path.join(APP, 'gameWorker.js');
  const sandbox = {
    postMessage: (message) => messages.push(message),
    setTimeout, clearTimeout, Date, Math, console, Uint8Array, Number, atob,
    importScripts: (...files) => files.forEach((name) => {
      const source = path.join(APP, name.split('?')[0]);
      vm.runInContext(fs.readFileSync(source, 'utf8'), sandbox, {filename: source});
    })
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, {filename: file});
  return {
    send(message) { sandbox.onmessage({data: message}); },
    take() { return messages.splice(0, messages.length); }
  };
}

function main() {
  const args = process.argv.slice(2);
  const arg = (name, value) => (args.includes(name) ? args[args.indexOf(name)+1] : value);
  const out = path.resolve(ROOT, arg('--out', 'testFlightPage.php'));
  if (!fs.existsSync(path.join(ROOT, RECORD))) {
    console.error(`chybí ${RECORD} – spusť ./tools/traceentities.py fullgame`);
    process.exit(1);
  }
  const record = json(RECORD);
  const fail = (what) => { console.error('mkflight: '+what); process.exit(1); };
  if (record.pokes.length || record.x !== null || record.passes.some((pass) => /[^LRJ]/.test(pass.keys))) {
    fail('záznam není hra od startu originálu bez zápisů do dat a jen s klávesami L, R, J');
  }

  const keys = [];
  const random = [];
  for (const pass of record.passes) {
    if (keys.length && keys[keys.length-1] === pass.keys) {
      keys[keys.length-2]++;
    } else {
      keys.push(1, pass.keys);
    }
    for (const event of pass.events) {
      if (event[0] === 'r') { random.push(event[1]); }
    }
  }
  const flight = {source: record.name, passes: record.passes.length, outcome: record.won ? 'won' : record.end,
                  room: record.room, keys: keys, random: random};

  // přehrát workerem, jak to udělá aplikace
  const data = Object.fromEntries(['sound', 'rooms', 'sprites', 'panel', 'game'].map((key) => ['zx/'+key, json('data/zx/'+key+'.json')]));
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: data, flight: JSON.parse(JSON.stringify(flight))}});
  const screen = Uint8Array.from(Buffer.from(record.start.screen, 'base64'));
  const same = (mine) => {
    for (let i = 0; i < 6912; i++) {
      if (mine[i] !== screen[i]) { return i; }
    }
    return -1;
  };
  const messages = worker.take();
  if (!messages[0] || messages[0].id !== 'frame') { fail('worker nezačal: '+JSON.stringify(messages[0])); }
  if (same(messages[0].screen) >= 0) { fail('videopaměť startu není originál'); }
  let played = 0, compared = 0, last = null, end = null;
  // poslední obraz průchodu je ten před obrazem, se kterým přijde další průchod
  const settle = () => {
    const pass = record.passes[played-1];
    for (const [address, value] of pass.writes) {
      if (address < 0x5B00) { screen[address-0x4000] = value; }
    }
    if (played === record.passes.length) { return; }
    const at = same(last.screen);
    if (at >= 0) { fail(`průchod ${played-1}: videopaměť $${(0x4000+at).toString(16)} je ${last.screen[at]}, originál ${screen[at]}`); }
    compared++;
  };
  for (let ticks = 0; ticks < 40*record.passes.length && end === null; ticks++) {
    worker.send({id: 'tick'});
    const message = worker.take()[0];
    if (!message || message.id !== 'frame') { fail('zpráva '+JSON.stringify(message && message.id)+' v průchodu '+played); }
    if (message.flight > played) {
      if (played > 0) { settle(); }
      played = message.flight;
    } else if (played === record.passes.length && message.end) {
      settle();
      end = message.end;
    }
    last = message;
  }
  if (played !== record.passes.length || end === null) { fail(`přehráno ${played} průchodů z ${record.passes.length}, konec ${end}`); }
  // ★ `$B1A3`: obrazovky konce odklepne hráč – klávesy pustit a stisknout, dvakrát
  let over = null;
  for (let i = 0; i < 20000 && over === null; i++) {
    worker.send({id: 'controls', left: false, right: false, jump: i % 2 === 1});
    worker.send({id: 'tick'});
    over = worker.take().find((message) => message.id === 'gameOver') || null;
  }
  if (!over || over.won !== record.won) { fail('po obrazovkách konce '+JSON.stringify(over)+', originál výhra '+record.won); }

  writeFlight(out, 'zx', flight);
  console.log(`mkflight: ${record.name}, ${played} průchodů → ${over.won ? 'výhra' : 'konec'} ${over.percent} %, ${over.steps} kroků, `
              +`videopaměť po ${compared} průchodech / 0 rozdílů, ${keys.length/2} běhů kláves, ${random.length} bajtů náhody `
              +`→ ${path.relative(ROOT, out)}`);
}

main();
