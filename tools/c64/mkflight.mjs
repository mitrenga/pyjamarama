#!/usr/bin/env node
/**
 * Data pro test flight verze C64: celá dohraná hra od startu originálu jako
 * vstupy workeru.
 *
 *   ./tools/c64/mkflight.mjs [--out testFlightPage.php]
 *
 * Bere záznam `fullgame` (`build/c64/entities/fullgame.json` –
 * `tools/c64/mkfullgame.py` našel klávesy, `tools/c64/traceentities.py` je
 * nahrál na originálu): klávesy každého průchodu hlavní smyčkou `$4B3E`
 * a bajty, které originál přečetl z řádku rastru (události `r`).
 *
 * Než data zapíše, **přehraje je workerem** (`app/c64/gameWorker.js`
 * v atrapě workeru, `initData.flight`): poslední obraz každého průchodu
 * musí mít otisk obrazu originálu (banka VIC, jak je vidět, a registry –
 * jako `tools/c64/runworker.mjs`) a po posledním průchodu musí přijít
 * obrazovky konce a `gameOver` s výhrou.
 *
 * Data jdou rovnou do stránky `testFlightPage.php` (konstanta `FLIGHTS`,
 * `tools/flightPage.mjs`), jiný soubor let nemá.
 *
 * Tvar (`testFlightPage.php` ho schová do `appIconSprite`,
 * `app/c64/WORKER-PROTOCOL.md`, `flight`):
 *
 * - `room` – místnost startu záznamu
 * - `keys` – průchody jako běhy `[počet, klávesy, …]`, klávesy jsou písmena
 *   `L`, `R`, `J`
 * - `random` – bajty řádku rastru v pořadí, jak je originál četl
 * - `source`, `passes`, `outcome` – jméno záznamu, počet průchodů a konec
 */
import fs from 'node:fs';
import path from 'node:path';
import {writeFlight} from '../flightPage.mjs';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
const APP = path.join(ROOT, 'app/c64');
const RECORD = 'build/c64/entities/fullgame.json';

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

/** snímek workeru proti startu originálu – jako tools/c64/runworker.mjs */
function sameStart(message, expected) {
  const bank = message.bank, vic = message.vic;
  const screen = Uint8Array.from(Buffer.from(expected.screen, 'base64'));
  const sprites = Uint8Array.from(Buffer.from(expected.sprites, 'base64'));
  for (let i = 0; i < 7680; i++) {
    if (bank[0x2000+i] !== screen[i]) { return false; }
  }
  for (let i = 0; i < 1000; i++) {
    if (bank[0x0C00+i] !== screen[8000+i]) { return false; }
  }
  for (let i = 0; i < 0x2F; i++) {
    if (vic[i] !== sprites[i]) { return false; }
  }
  for (let i = 0; i < 8; i++) {
    if (bank[0x0FF8+i] !== sprites[0x2F+i]) { return false; }
  }
  return true;
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
  CRC_TABLE[n] = c >>> 0;
}
function crc32(data, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < data.length; i++) { c = CRC_TABLE[(c ^ data[i]) & 0xFF] ^ (c >>> 8); }
  return ~c >>> 0;
}
// otisk obrazu jako v tools/c64/tracephysics.py, adresy v bance od `$C000`
const SHOWN = [[0x0000, 0x0C00], [0x0C00, 0x0FE8], [0x0FF8, 0x1000], [0x2000, 0x3E00]];
function shown(bank, vic) {
  let crc = 0;
  for (const [from, to] of SHOWN) { crc = crc32(bank.subarray(from, to), crc); }
  return crc32(vic, crc);
}

function main() {
  const args = process.argv.slice(2);
  const arg = (name, value) => (args.includes(name) ? args[args.indexOf(name)+1] : value);
  const out = path.resolve(ROOT, arg('--out', 'testFlightPage.php'));
  if (!fs.existsSync(path.join(ROOT, RECORD))) {
    console.error(`chybí ${RECORD} – spusť ./tools/c64/traceentities.py fullgame`);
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
  const data = Object.fromEntries(['rooms', 'sprites', 'panel', 'game'].map((key) => ['c64/'+key, json('data/c64/'+key+'.json')]));
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: data, flight: JSON.parse(JSON.stringify(flight))}});
  const messages = worker.take();
  if (!messages[0] || messages[0].id !== 'frame') { fail('worker nezačal: '+JSON.stringify(messages[0])); }
  // obraz originálu: začíná obrazem workeru, který musí být start originálu,
  // a dostává zápisy originálu
  if (!sameStart(messages[0], record.start)) { fail('obraz startu není originál'); }
  const bank = messages[0].bank.slice(), vic = messages[0].vic.slice();
  let played = 0, compared = 0, last = null, end = null;
  // poslední obraz průchodu je ten před obrazem, se kterým přijde další průchod
  const settle = () => {
    const pass = record.passes[played-1];
    for (const [address, value] of pass.writes) {
      if (address >= 0xC000) { bank[address-0xC000] = value; }
    }
    for (const [register, value] of pass.vic) { vic[register] = value; }
    if (played === record.passes.length) { return; }
    if (shown(last.bank, last.vic) !== shown(bank, vic)) { fail(`průchod ${played-1}: obraz není obraz originálu`); }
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
  // ★ `$51D0`: obrazovky konce odklepne hráč – klávesy pustit a stisknout, dvakrát
  let over = null;
  for (let i = 0; i < 20000 && over === null; i++) {
    worker.send({id: 'controls', left: false, right: false, jump: i % 2 === 1});
    worker.send({id: 'tick'});
    over = worker.take().find((message) => message.id === 'gameOver') || null;
  }
  if (!over || over.won !== record.won) { fail('po obrazovkách konce '+JSON.stringify(over)+', originál výhra '+record.won); }

  writeFlight(out, 'c64', flight);
  console.log(`mkflight: ${record.name}, ${played} průchodů → ${over.won ? 'výhra' : 'konec'} ${over.percent} %, ${over.steps} kroků, `
              +`obraz po ${compared} průchodech / 0 rozdílů, ${keys.length/2} běhů kláves, ${random.length} bajtů náhody `
              +`→ ${path.relative(ROOT, out)}`);
}

main();
