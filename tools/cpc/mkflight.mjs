#!/usr/bin/env node
/**
 * Data pro test flight verze CPC: hra od startu originálu do jejího konce
 * jako vstupy workeru.
 *
 *   ./tools/cpc/mkflight.mjs [--name entities/fullgame] [--out testFlightPage.php]
 *
 * Bere záznam `tools/cpc/traceentities.py` (`build/cpc/entities/<name>.json`,
 * `--name entities/<name>`) nebo `tools/cpc/tracerules.py` (`--name <name>`):
 * ovládání každého průchodu hlavní smyčkou `$341F` – co originálu vrátil
 * `KM TEST KEY` – a bajty registru R (`r`).
 *
 * Výchozí je `fullgame` – **celá dohraná hra od startu originálu**
 * (`tools/cpc/mkfullgame.py`): 9 474 průchodů do závěru. ★ Klávesy letu jsou
 * to, co hra viděla, ne to, co nástroj držel: firmware čte klávesnici
 * v přerušení a hra ji vidí o průchod později.
 *
 * Než data zapíše, **přehraje je workerem** (`app/cpc/gameWorker.js`
 * v atrapě workeru, `initData.flight`): poslední obrazovka každého průchodu
 * musí nést videopaměť, režim, rámeček a pera originálu a po posledním
 * průchodu musí přijít obrazovky konce a `gameOver`.
 *
 * Data jdou rovnou do stránky `testFlightPage.php` (konstanta `FLIGHTS`,
 * `tools/flightPage.mjs`), jiný soubor let nemá.
 *
 * Tvar (`testFlightPage.php` ho schová do `appIconSprite`,
 * `app/cpc/WORKER-PROTOCOL.md`, `flight`):
 *
 * - `keys` – průchody jako běhy `[počet, klávesy, …]`, klávesy jsou písmena
 *   `L`, `R`, `J`
 * - `random` – bajty registru R v pořadí, jak je originál četl
 * - `source`, `passes`, `outcome` – jméno záznamu, počet průchodů a konec
 */
import fs from 'node:fs';
import path from 'node:path';
import {writeFlight} from '../flightPage.mjs';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
const APP = path.join(ROOT, 'app/cpc');
// ★ `$4456`: místnost; hra originálu začíná v místnosti 1
const ROOM = 0x4456, FIRST_ROOM = 1;
// klávesy ovládání, jak se na ně originál ptá `KM TEST KEY` (`$BB1E`) –
// jako tools/cpc/runworker.mjs
const GROUPS = {J: [0x4C, 0x00, 0x2F], R: [0x01, 0x3B, 0x07, 0x4B, 0x1B], L: [0x4A, 0x22, 0x43, 0x08, 0x0F]};

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));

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

/** ovládání průchodu: ovládání je dole, když je dole některá z jeho kláves */
function keysOf(step) {
  let held = '';
  const tests = step.c.filter((call) => call[0] === 0xBB1E);
  for (const letter of ['L', 'R', 'J']) {
    if (tests.some((call, i) => step.k[i] && GROUPS[letter].includes(call[1]))) { held += letter; }
  }
  return held;
}

function main() {
  const args = process.argv.slice(2);
  const arg = (name, value) => (args.includes(name) ? args[args.indexOf(name)+1] : value);
  const name = arg('--name', 'entities/fullgame');
  const out = path.resolve(ROOT, arg('--out', 'testFlightPage.php'));
  const fail = (what) => { console.error('mkflight: '+what); process.exit(1); };
  const file = 'build/cpc/'+(name.includes('/') ? name : 'rules/'+name)+'.json';
  if (!fs.existsSync(path.join(ROOT, file))) { fail(`chybí ${file} – spusť ./tools/cpc/tracerules.py`); }
  const record = json(file);
  if (record.pokes.some(([address, value]) => address !== ROOM || value !== FIRST_ROOM) || (record.late || []).length
      || record.passes.some((step) => step.pokes) || record.end !== 'title') {
    fail('záznam není hra od startu originálu do konce bez zápisů do dat');
  }
  // průchody hry: po ten, kterým originál přijde na obrazovky konce
  const flown = record.passes.findIndex((step) => step.at === 'key')+1;
  if (flown === 0) { fail('záznam nedojde na obrazovky konce'); }

  const keys = [];
  const random = [];
  record.passes.forEach((step, number) => {
    random.push(...step.r);
    if (number >= flown) { return; }
    const held = keysOf(step);
    if (keys.length && keys[keys.length-1] === held) {
      keys[keys.length-2]++;
    } else {
      keys.push(1, held);
    }
  });
  const flight = {source: record.name, passes: flown, outcome: 'over', keys: keys, random: random};

  // přehrát workerem, jak to udělá aplikace
  const data = Object.fromEntries(['rooms', 'sprites', 'panel', 'game'].map((key) => ['cpc/'+key, json('data/cpc/'+key+'.json')]));
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: data, flight: JSON.parse(JSON.stringify(flight))}});
  // obraz originálu, jak jde záznam: videopaměť z `before` a změn kroků
  const video = bytes(record.before.video);
  let shown = record.start;
  const apply = (step) => {
    for (const [at, value] of step.v) { video[at] = value; }
    shown = step;
  };
  const same = (message, what) => {
    for (let i = 0; i < 0x4000; i++) {
      if (message.video[i] !== video[i]) { fail(`${what}: videopaměť $${(0xC000+i).toString(16)} je ${message.video[i]}, originál ${video[i]}`); }
    }
    if (message.mode !== shown.mode || message.border !== shown.border
        || !shown.inks.every((colour, pen) => message.inks[pen] === colour || message.inks2[pen] === colour)) {
      fail(what+': režim, rámeček nebo pera nejsou originál');
    }
  };
  apply(record.start);
  const first = worker.take()[0];
  if (!first || first.id !== 'frame') { fail('worker nezačal: '+JSON.stringify(first)); }
  same(first, 'start');
  let over = null;
  /** tiky do konce obrazovek jednoho průchodu */
  const group = () => {
    const result = [];
    for (let i = 0; i < 5000; i++) {
      worker.send({id: 'tick'});
      for (const message of worker.take()) {
        if (message.id === 'gameOver') { over = message; } else { result.push(message); }
      }
      const last = result[result.length-1];
      if (over || !last || last.id !== 'frame' || last.queued === 0) { break; }
    }
    return result;
  };
  let compared = 0;
  for (let number = 0; number < flown; number++) {
    const screens = group();
    const last = screens[screens.length-1];
    if (!last || last.id !== 'frame') { fail('průchod '+number+': '+JSON.stringify(last && (last.message || last.id))); }
    if (last.flight !== number+1) { fail(`průchod ${number}: worker přehrál ${last.flight} průchodů letu`); }
    apply(record.passes[number]);
    same(last, 'průchod '+number);
    compared++;
    if (!!last.end !== (number === flown-1)) { fail('průchod '+number+': obrazovka konce '+last.end); }
  }
  // ★ obrazovky konce odklepne hráč – klávesy pustit a stisknout
  for (let i = 0; i < 20 && over === null; i++) {
    worker.send({id: 'controls', left: false, right: false, jump: false});
    group();
    worker.send({id: 'controls', left: false, right: false, jump: true});
    group();
  }
  if (!over) { fail('po obrazovkách konce nepřišel gameOver'); }
  flight.outcome = over.won ? 'won' : 'over';

  writeFlight(out, 'cpc', flight);
  console.log(`mkflight: ${record.name}, ${flown} průchodů → ${over.won ? 'výhra' : 'konec'} ${over.percent} %, ${over.steps} kroků, `
              +`videopaměť po ${compared} průchodech / 0 rozdílů, ${keys.length/2} běhů kláves, ${random.length} bajtů náhody `
              +`→ ${path.relative(ROOT, out)}`);
}

main();
