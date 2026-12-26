#!/usr/bin/env node
/**
 * Smyčka workeru verze CPC bez prohlížeče: nastartuje, tiká a drží protokol.
 *
 *   ./tools/cpc/tracephysics.py && ./tools/cpc/tracerules.py && ./tools/cpc/tracedemo.py && ./tools/cpc/dumpgame.py && ./tools/cpc/runworker.mjs
 *
 * `app/cpc/gameWorker.js` se spustí v atrapě prostředí workeru
 * (`postMessage`, `onmessage`, `setTimeout`, `importScripts`) přesně tak,
 * jak ho načte prohlížeč – je to klasický skript bez `import` / `export`,
 * který si `importScripts` bere `roomRenderer.js`, `gameLogic.js`
 * a `gameRules.js`.
 * Kontroluje se (`app/cpc/WORKER-PROTOCOL.md`):
 *
 * - skripty nemají `import` ani `export` a nevolají `Math.random()`
 * - `init` s daty `data/cpc/*.json`: snímek průchodu 0 s **videopamětí,
 *   režimem, pery a rámečkem startu hry v místnosti 1, jak je má originál**
 *   (záznam `start` z `tools/cpc/tracerules.py`); číslo relace se vrací;
 *   bez dat zpráva `error`
 * - `room` (`?devRoom=`): start v každé z 30 místností
 * - režim `headless`: každý `tick` je právě jedna obrazovka – průchod; bez
 *   ovládání Wally stojí jako v záznamu `stand`
 * - **ovládání**: vpravo / vlevo / skok hýbou Wallym, krátký stisk se pro
 *   průchod podrží, `controls` se projeví celé a jen známé klíče
 * - **záznamy originálu CPC-M4** (`build/cpc/rules/*.json`, celá hra bez
 *   záplat kódu) a **CPC-M3** (`build/cpc/physics/*.json`, hra bez
 *   nepřátel – `test.enemies` false): worker nastartovaný jako záznam
 *   (`initData.test`: `pokes`, `late`, `random`) dostává ovládání, jaké
 *   originálu vrátil `KM TEST KEY`, a poslední obrazovka každého průchodu
 *   je videopaměť, pera, rámeček a režim originálu; průchod s více než
 *   osmi čekáními na snímek (ztráta života, hlídač, balon, zábradlí) má
 *   obrazovku na čekání, posun pruhu obrazovku na řádek, závěr obrazovku
 *   na zpožďovací smyčku; `frame.arcade` a `frame.end` říkají, ve které
 *   smyčce originál je; **obrazovky konce** čekají na puštění a stisk
 *   ovládání a po druhé přijde `gameOver` s `won`, `percent` a `steps`.
 *   `PYJ_RECORDS` = jen vybrané záznamy (`rules/jméno`, `physics/jméno`,
 *   `entities/jméno` – záznamy CPC-M5 `build/cpc/entities/*.json`)
 * - **zvuk** (CPC-M6): `frame.sounds` obrazovek každého průchodu jsou
 *   volání `SOUND QUEUE` originálu v tom průchodu – adresa a devět bajtů
 *   bloku, v pořadí (`build/cpc/sound/games/*.json` z
 *   `tools/cpc/tracesound.py`, týž běh originálu jako záznam hry); v průchodu
 *   o více obrazovkách je zvuk u té obrazovky, u které ho udělal originál
 *   (podle pořadí otisků v záznamu hry)
 * - stejné semínko = stejný běh, jiné semínko = jiná čísla; `reset` zahodí stav
 * - **hodiny**: bez `headless` worker tiká sám rekurzivním `setTimeout` po
 *   60 ms (1 s skutečného času: 17 průchodů, tolerance −4 / +1), `pause` je
 *   zastaví a `continue` rozjede; po zdržení hlavního vlákna 300 ms přijde
 *   **jeden** průchod, ne pět (R-046)
 * - `passMs` z `initData` platí; nesmyslné ohlásí zpráva `error`
 * - **ukázková hra** (`initData.demo`, `build/cpc/demo/demo.json` z
 *   `tools/cpc/tracedemo.py`): poslední obrazovka každého průchodu smyčky
 *   `$353B` je obraz originálu, obrazovky dlouhých průchodů a výtahu, na
 *   konci skriptu `demoEnd`; na hodinách jde sama a pauza ji zastaví
 *
 * `PYJ_WORKER` = jiný soubor workeru (zkouška nástroje záměrnou chybou;
 * kopie musí ležet v `app/cpc/`, bere si odtud `roomRenderer.js`).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
const FILE = process.env.PYJ_WORKER || path.join(ROOT, 'app/cpc/gameWorker.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');
const PASS_MS = 60;

let checks = 0, diffs = 0;
function check(ok, what) {
  checks++;
  if (!ok) { diffs++; console.log('  ROZDÍL: '+what); }
}

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const DATA = {'cpc/rooms': json('data/cpc/rooms.json'), 'cpc/sprites': json('data/cpc/sprites.json'),
              'cpc/panel': json('data/cpc/panel.json'), 'cpc/game': json('data/cpc/game.json')};
const record = (name) => json('build/cpc/'+name+'.json');
const PHYSICS = json('build/cpc/physics/index.json');
const RULES = json('build/cpc/rules/index.json');
// CPC-M5: nepřátelé po druzích a ztráta života v každé místnosti (jsou-li nahrané)
const ENTITIES = fs.existsSync(path.join(ROOT, 'build/cpc/entities/index.json'))
  ? json('build/cpc/entities/index.json') : {records: []};
const APP = path.join(ROOT, 'app/cpc');
const SOURCES = [SOURCE];

function newWorker() {
  const messages = [];
  let early = null;
  const sandbox = {
    postMessage: (message) => {
      const copy = structuredClone(message);
      // ? `result`: výsledek hned, jak hra pozná konec – právě jednou, před snímky konce, a týž, jaký pak nese `gameOver`
      if (early && early.session !== copy.session) { early = null; }
      if (copy.id === 'result') {
        check(early === null, 'result přijde jen jednou');
        early = Object.assign(copy, {frames: 0});
        return;
      }
      if (early && copy.id === 'frame') { early.frames++; }
      if (copy.id === 'gameOver') {
        check(early !== null && early.won === copy.won && early.percent === copy.percent && early.steps === copy.steps && early.frames >= 1,
              'result před obrazovkami konce a stejný jako gameOver: '+JSON.stringify(early)+' × '+JSON.stringify(copy));
        early = null;
      }
      messages.push(copy);
    },
    setTimeout, clearTimeout, Date, Math, console, Uint8Array, atob,
    importScripts: (...files) => files.forEach((file) => {
      const name = path.join(APP, file.split('?')[0]);
      const source = fs.readFileSync(name, 'utf8');
      if (!SOURCES.includes(source)) { SOURCES.push(source); }
      vm.runInContext(source, sandbox, {filename: name});
    })
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, {filename: FILE});
  return {
    send(message) { sandbox.onmessage({data: message}); },
    take() { return messages.splice(0, messages.length); }
  };
}

/**
 * Obraz originálu, jak jde záznam: videopaměť z `before` a změn kroků.
 */
class Screen {
  constructor(record) {
    this.video = bytes(record.before.video);
    this.step = record.start;
    this.apply(record.start);
  }

  apply(step) {
    for (const [at, value] of step.v) { this.video[at] = value; }
    this.step = step;
  }

  /** snímek workeru proti stavu originálu: 16 KB videopaměti, režim, rámeček a šestnáct per */
  same(message) {
    const video = message.video;
    if (!(video instanceof Uint8Array) || video.length !== 0x4000 || !Array.isArray(message.inks) || message.inks.length !== 16) {
      return false;
    }
    for (let i = 0; i < 0x4000; i++) {
      if (video[i] !== this.video[i]) { return false; }
    }
    return message.mode === this.step.mode && message.border === this.step.border
           // pero se dvěma barvami bliká: originál ukazuje jednu z nich
           && this.step.inks.every((colour, pen) => message.inks[pen] === colour
                                                    || (Array.isArray(message.inks2) && message.inks2[pen] === colour));
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------ init, headless
let w = newWorker();
for (const source of SOURCES) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check(!/^\s*(import|export)\b/m.test(code), 'klasický skript: nesmí mít import / export');
  check(!/Math\.random/.test(code), 'worker nesmí volat Math.random()');
}
check(SOURCES.length === 4, 'worker si bere roomRenderer.js, gameLogic.js a gameRules.js');

const START = record('rules/start'), STAND = record('rules/stand');

w.send({id: 'init', session: 7, initData: {headless: true, seed: 1234, data: DATA}});
let out = w.take();
check(out.length === 1, 'init pošle právě jeden snímek, přišlo '+out.length);
let first = out[0] || {};
check(first.id === 'frame', 'init: zpráva je frame'+(first.message ? ' ('+first.message+')' : ''));
check(first.session === 7, 'init: číslo relace se vrací');
check(first.pass === 0, 'init: průchod 0');
check(first.video instanceof Uint8Array && first.video.length === 0x4000, 'init: videopaměť 16 KB');
check(first.mode === 0, 'init: režim 0');
check(Array.isArray(first.inks) && first.inks.length === 16 && first.inks.every((color) => color >= 0 && color <= 26), 'init: šestnáct per v barvách firmwaru');
check(first.border === 0, 'init: rámeček hry je černý');
check(first.seed === 1234, 'init: semínko ve snímku');
check(first.passMs === PASS_MS, 'init: průchod '+PASS_MS+' ms');
check(first.room === 1, 'init: hra začíná v místnosti 1');
check(new Screen(START).same(first), 'init: videopaměť a pera startu hry jako originál');
check(START.start.c.filter((call) => call[0] === 0xBC32).length >= 34, 'záznam startu má volání SCR SET INK');
check(Array.isArray(first.wally) && first.wally[0] === 0x22 && first.wally[1] === 0x98, 'init: Wally na ($22, $98)');
check(first.lives === 3, 'init: tři životy');
check(first.clock === 0 && Array.isArray(first.sounds) && first.sounds.length === 0, 'init: hodiny hry na nule, žádný zvuk');

await sleep(120);
check(w.take().length === 0, 'headless: worker sám netiká');

let screen = new Screen(STAND);
for (let i = 1; i <= 20; i++) {
  w.send({id: 'tick'});
  out = w.take();
  check(out.length === 1 && out[0].pass === i, 'headless: tick '+i+' = jeden průchod');
  check(out.length === 1 && out[0].clock === (i-1)*PASS_MS && Array.isArray(out[0].sounds),
        'hodiny hry ve snímku: obrazovka '+i+' je na '+(i-1)*PASS_MS+' ms');
  screen.apply(STAND.passes[i-1]);
  check(out.length === 1 && screen.same(out[0]), 'bez ovládání Wally stojí jako v originálu (průchod '+i+')');
}

// ------------------------------------------------------------ start v místnosti
for (let room = 0; room < 30; room++) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, room: room, data: DATA}});
  const message = worker.take()[0] || {};
  check(message.id === 'frame' && message.room === room, 'room '+room+': číslo místnosti ve snímku');
}
let bad = newWorker();
bad.send({id: 'init', session: 4, initData: {headless: true, room: 30, data: DATA}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'room 30 ohlásí zpráva error');
bad.send({id: 'init', session: 5, initData: {headless: true}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'init bez dat ohlásí zpráva error');
const partial = Object.assign({}, DATA);
delete partial['cpc/game'];
bad.send({id: 'init', session: 6, initData: {headless: true, data: partial}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'init bez cpc/game ohlásí zpráva error');

// ------------------------------------------------------------ ovládání
function tick(worker) {
  worker.send({id: 'tick'});
  return worker.take()[0] || {wally: [], controls: {}};
}
w = newWorker();
w.send({id: 'init', session: 7, initData: {headless: true, seed: 1234, data: DATA}});
w.take();
w.send({id: 'controls', left: false, right: true, jump: false, bogus: true});
out = [tick(w), tick(w), tick(w)];
check(out[0].wally[0] === 0x24 && out[2].wally[0] === 0x28, 'vpravo: Wally jde po dvou bodech, je na '+out[2].wally[0]);
check(out[0].controls.right === true && out[0].controls.left === false, 'stav ovládání ve snímku');
check(!('bogus' in out[0].controls), 'neznámý klíč ovládání se zahodí');
w.send({id: 'controls', left: true, right: false, jump: false});
out = [tick(w), tick(w)];
check(out[1].wally[0] === 0x24, 'vlevo: Wally jde zpět, je na '+out[1].wally[0]);
// krátký stisk: dolů a nahoru dřív, než průchod vstupy přečte
w.send({id: 'controls', left: false, right: false, jump: false});
out = [tick(w)];
check(out[0].wally[0] === 0x24, 'bez ovládání Wally stojí');
w.send({id: 'controls', left: false, right: true, jump: false});
w.send({id: 'controls', left: false, right: false, jump: false});
out = [tick(w), tick(w)];
check(out[0].wally[0] === 0x26 && out[1].wally[0] === 0x26, 'krátký stisk vpravo platí jeden průchod');
// skok: dvanáct průchodů, Wally se vrátí na podlahu
w.send({id: 'controls', left: false, right: false, jump: true});
out = [tick(w)];
w.send({id: 'controls', left: false, right: false, jump: false});
let top = out[0].wally[1];
for (let i = 0; i < 11; i++) { out = [tick(w)]; top = Math.min(top, out[0].wally[1]); }
check(top < 0x98 && out[0].wally[1] === 0x98, 'skok: Wally vyskočí (nejvýš '+top+') a dopadne na '+out[0].wally[1]);

// ------------------------------------------------------------ záznamy originálu
/**
 * Záznam `tools/cpc/tracerules.py` (celá hra) nebo `tracephysics.py` (hra
 * bez nepřátel) přehraný workerem. Ovládání průchodu je to, co originálu
 * vrátil `KM TEST KEY`: ovládání je dole, když je dole některá z jeho
 * kláves. Na obrazovce konce originál čeká na puštění kláves a na
 * klávesu: worker dostane tik bez ovládání a tik se skokem.
 */
const GROUPS = {jump: [0x4C, 0x00, 0x2F], right: [0x01, 0x3B, 0x07, 0x4B, 0x1B], left: [0x4A, 0x22, 0x43, 0x08, 0x0F]};
const NONE = {left: false, right: false, jump: false};
function controlsOf(step) {
  const result = {left: false, right: false, jump: false};
  const tests = step.c.filter((call) => call[0] === 0xBB1E);
  tests.forEach((call, i) => {
    for (const control of Object.keys(GROUPS)) {
      if (step.k[i] && GROUPS[control].includes(call[1])) { result[control] = true; }
    }
  });
  return result;
}
const totals = {passes: 0, arcade: 0, screens: 0, over: 0, won: 0, sounds: 0, heard: 0, placed: 0, placedPasses: 0, unplaced: 0};
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
  return c >>> 0;
});
function crc32(block) {
  let c = 0xFFFFFFFF;
  for (const byte of block) { c = CRC[(c ^ byte) & 0xFF] ^ (c >>> 8); }
  return (c ^ 0xFFFFFFFF) >>> 0;
}
/**
 * CPC-M6: co originál v záznamu dal `SOUND QUEUE` – po průchodech (první
 * položka je start hry), každé volání `adresa bloku:devět bajtů`. Záznam
 * zvuku (`tools/cpc/tracesound.py`) je týž běh originálu jako záznam hry.
 */
function soundsOf(name) {
  const file = path.join(ROOT, 'build/cpc/sound/games', name.slice(6)+'.json');
  if (!name.startsWith('rules/') || !fs.existsSync(file)) { return null; }
  const result = [[]];
  for (const event of JSON.parse(fs.readFileSync(file, 'utf8')).events) {
    if (event[0] === 'q') { result[result.length-1].push(event[1]+':'+event[2].join()); }
    if (event[0] === 'p') { result.push([]); }
  }
  return result;
}
const soundsIn = (screens) => screens.flatMap((message) => (message.sounds || []).map((sound) => sound[0]+':'+sound[1].join()));
let skipped = 0;
function replay(name) {
  const rec = record(name);
  const rules = !name.startsWith('physics/');
  // a record with pokes in the middle of the game is a place the worker cannot get to
  if (rec.passes.some((step) => step.pokes)) { skipped++; return; }
  const random = [];
  for (const step of rec.passes) { random.push(...step.r); }
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: DATA,
                                                 test: {pokes: rec.pokes, late: rec.late, random: random, enemies: rules}}});
  const first = worker.take()[0] || {};
  const screen = new Screen(rec);
  check(first.id === 'frame' && screen.same(first), name+': start jako originál'+(first.message ? ' ('+first.message+')' : ''));
  if (first.id !== 'frame') { return; }
  const heard = soundsOf(name);
  if (heard) {
    totals.heard++;
    check(heard.length === rec.passes.length+2, name+': záznam zvuku má jiný počet průchodů než záznam hry');
    check(soundsIn([first]).join(' ') === heard[0].join(' '), name+': zvuky startu');
  }
  let over = null, end = null, pass = 0;
  /** tiky do konce obrazovek jednoho průchodu */
  function group() {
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
  }
  /** klávesa na obrazovce konce */
  function key() {
    worker.send(Object.assign({id: 'controls'}, NONE));
    group();
    worker.send({id: 'controls', left: false, right: false, jump: true});
    const result = group();
    worker.send(Object.assign({id: 'controls'}, NONE));
    return result;
  }
  for (let number = 0; number < rec.passes.length; number++) {
    const step = rec.passes[number];
    const what = name+', průchod '+number;
    const waits = step.c.filter((call) => call[0] === 0xBD19).length;
    let screens;
    if (end) {
      screens = key();
    } else {
      worker.send(Object.assign({id: 'controls'}, controlsOf(step)));
      screens = group();
    }
    screen.apply(step);
    const last = screens[screens.length-1] || {};
    check(screens.length > 0 && screens.every((message) => message.id === 'frame' && message.pass === last.pass && message.holdMs > 0)
          && last.pass > pass, what+': obrazovky průchodu'+(last.message ? ' ('+last.message+')' : ''));
    pass = last.pass;
    if (last.id !== 'frame') { break; }
    // vložená hra tiká jako hra, ★ běžný průchod na Měsíci (místnost 25) stojí 150 ms (operátor 2026-12-25)
    const tickMs = last.room === 25 && !last.arcade && !last.end ? 150 : PASS_MS;
    check(screens.length > 1 || last.end || last.holdMs === tickMs, what+': obrazovka stojí '+last.holdMs+' ms, čeká se '+tickMs);
    const other = screens.some((message) => message.holdMs !== 20 && message.holdMs !== tickMs);
    if (!rules && rec.end === 'gameOver' && number === rec.passes.length-1) {
      // záznam hry bez nepřátel končí příchodem na konec hry: worker už má jeho první obrazovku
      check(last.end === 'text', what+': konec hry – první obrazovka konce');
    } else {
      check(screen.same(last), what+': poslední obrazovka jako originál');
      if (rules) {
        const at = last.end ? 'key' : (last.arcade ? 'arcade' : 'loop');
        check(at === step.at, what+': worker je v „'+at+'“, originál v „'+step.at+'“');
      }
    }
    if (waits > 8) {
      check(screens.filter((message) => message.holdMs === 20).length === waits+1 || other,
            what+': obrazovka na čekání ('+waits+'), je '+screens.length);
    } else if (!other) {
      check(screens.length === 1, what+': jedna obrazovka, je '+screens.length);
    }
    if (heard) {
      const want = heard[number+1] || [];
      check(soundsIn(screens).join(' ') === want.join(' '),
            what+': zvuky průchodu (SOUND QUEUE: adresa a blok) „'+soundsIn(screens).join(' ')+'“, originál „'+want.join(' ')+'“');
      totals.sounds += want.length;
      // ★ průchod o více obrazovkách (obrazovka na čekání na snímek, nebo na
      // zpoždění závěru): zvuk patří k obrazovce, u které ho udělal originál.
      // Záznam hry má otisky v pořadí – videopaměť při každém čekání
      // a zpoždění, blok při každém `SOUND QUEUE` – takže říká, kolik
      // obrazovek bylo před kterým zvukem
      if (want.length && screens.length > 1 && step.h) {
        const crcs = want.map((sound) => crc32(sound.split(':')[1].split(',').map(Number)));
        const before = [];
        let other = 0;
        for (const hash of step.h) {
          if (before.length < crcs.length && hash === crcs[before.length]) { before.push(other); } else { other++; }
        }
        // jen čekání (víc než osm), nebo jen zpoždění: obrazovka na každé a poslední navíc.
        // Závěr: nejvýš osm čekání průchodu před prvním zvukem obrazovku nemá, zpoždění ano
        const pure = screens.length === other+1 && (waits === other || waits === 0);
        const led = waits > 0 && waits <= 8 && screens.length === other-waits+1 && before[0] >= waits;
        if (before.length === crcs.length && (pure || led)) {
          const got = [];
          const shift = pure ? 0 : waits;
          screens.forEach((message, index) => (message.sounds || []).forEach(() => got.push(index+shift)));
          check(got.join() === before.join(), what+': zvuky u obrazovek '+got.join()+', originál je udělal před obrazovkami '+before.join());
          totals.placed += before.length;
          totals.placedPasses++;
        } else {
          totals.unplaced++;
        }
      }
    }
    end = last.end;
    totals.passes++;
    if (last.arcade) { totals.arcade++; }
    if (last.end) { totals.screens++; }
    check(over === null, what+': gameOver před koncem obrazovek konce');
  }
  if (rules && rec.end === 'title') {
    // klávesa na poslední obrazovce: originál jde na titulku
    check(end === 'stats', name+': záznam došel na titulku, worker není na poslední obrazovce');
    key();
    check(over !== null && over.session === 1 && typeof over.won === 'boolean' && over.percent >= 0 && over.percent <= 100
          && over.steps >= 0, name+': gameOver s won, percent a steps');
    if (over) {
      totals.over++;
      if (over.won) { totals.won++; }
      worker.send({id: 'tick'});
      check(worker.take().length === 0, name+': po konci hry worker stojí');
    }
  } else {
    check(over === null, name+': konec hry, záznam ne');
  }
}
const chosen = process.env.PYJ_RECORDS ? process.env.PYJ_RECORDS.split(',')
  : RULES.records.map((name) => 'rules/'+name).concat(PHYSICS.records.map((name) => 'physics/'+name))
    .concat(ENTITIES.records.map((name) => 'entities/'+name));
for (const name of chosen) { replay(name); }
console.log('záznamy originálu: '+chosen.length+' záznamů, '+skipped+' se zápisem uprostřed vynecháno ('+chosen.filter((name) => name.startsWith('rules/')).length
            +' celé hry, '+chosen.filter((name) => name.startsWith('entities/')).length+' nepřátel po druzích, ostatní hry bez nepřátel), '+totals.passes+' průchodů workerem, z toho '+totals.arcade
            +' vložené hry a '+totals.screens+' obrazovek konce; '+totals.over+' partií do konce, '+totals.won+' vyhraných; zvuk: '+totals.heard+' záznamů, '+totals.sounds+' volání SOUND QUEUE s blokem jako originál; v '+totals.placedPasses+' průchodech o více obrazovkách '+totals.placed+' zvuků u té obrazovky, u které je udělal originál ('+totals.unplaced+' takových průchodů neposouzeno)');

// ------------------------------------------------------------ semínko
function run(seed) {
  // ★ náhodu čte jen mrkání Wallyho při chůzi
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: seed, data: DATA}});
  worker.take();
  const numbers = [];
  for (let i = 0; i < 400; i++) {
    worker.send({id: 'controls', left: (i >> 5) % 2 === 1, right: (i >> 5) % 2 === 0, jump: false});
    worker.send({id: 'tick'});
    numbers.push(worker.take()[0].random);
  }
  return numbers.join(',');
}
const a = run(42), b = run(42), c = run(43);
check(a === b, 'stejné semínko = stejná čísla');
check(a !== c, 'jiné semínko = jiná čísla');
check(new Set(a.split(',')).size > 4, 'generátor dává různá čísla');

// ------------------------------------------------------------ reset, chyby
w.send({id: 'reset'});
w.send({id: 'tick'});
w.send({id: 'controls', left: true});
check(w.take().length === 0, 'reset: po něm worker nic neposílá');
w.send({id: 'init', session: 9, initData: {headless: true, passMs: -5, data: DATA}});
out = w.take();
check(out.length === 1 && out[0].id === 'error' && out[0].session === 9, 'nesmyslné passMs ohlásí zpráva error');

// ------------------------------------------------------------ hodiny
w = newWorker();
w.send({id: 'init', session: 2, initData: {seed: 1, data: DATA}});
await sleep(1000);
out = w.take();
let passes = out.length-1;
const expected = Math.round(1000/PASS_MS);
check(passes >= expected-4 && passes <= expected+1, 'hodiny: za 1 s '+expected+' průchodů (−4 / +1), je '+passes);
check(out.every((message, index) => message.pass === index), 'hodiny: průchody jdou po jednom');

w.send({id: 'pause'});
w.take();
await sleep(200);
check(w.take().length === 0, 'pause: hodiny stojí');
w.send({id: 'continue'});
await sleep(200);
passes = w.take().length;
check(passes >= 2 && passes <= 4, 'continue: hodiny jdou dál (za 200 ms 2–4 průchody), je '+passes);
w.send({id: 'continue'});
await sleep(200);
passes = w.take().length;
check(passes >= 2 && passes <= 4, 'continue bez pause: hodiny nejdou dvakrát, je '+passes);

// zdržení hlavního vlákna: po něm jeden průchod, nic se nedohání (R-046)
w.take();
const until = Date.now()+300;
while (Date.now() < until) { /* vlákno stojí */ }
await sleep(5);
passes = w.take().length;
check(passes === 1, 'po zdržení 300 ms přijde jeden průchod, ne dohánění; přišlo '+passes);

// passMs z initData
w.send({id: 'init', session: 3, initData: {seed: 1, passMs: 100, data: DATA}});
await sleep(1000);
passes = w.take().length-1;
check(passes >= 8 && passes <= 10, 'passMs 100: za 1 s 8–10 průchodů, je '+passes);
w.send({id: 'reset'});
await sleep(150);
check(w.take().length === 0, 'reset: hodiny stojí');

// ------------------------------------------------------------ ukázková hra
/**
 * Ukázková hra originálu (`build/cpc/demo/demo.json`, `tools/cpc/tracedemo.py`)
 * přehraná workerem v režimu `initData.demo`. Worker dostane bajty registru
 * R, které četl originál (`test.random`). Po každém průchodu smyčky `$353B`
 * je poslední obrazovka průchodu videopaměť, pera, rámeček a režim
 * originálu. Průchod s nejvýš osmi čekáními na snímek je jedna obrazovka na
 * `passMs`, delší má obrazovku na každé čekání (20 ms), jízda výtahem na
 * každý řádek posunu (26 ms); `demo` ve snímku, po konci skriptu `demoEnd` a worker
 * stojí.
 */
function replayDemo() {
  const rec = json('build/cpc/demo/demo.json');
  const index = json('build/cpc/demo/index.json');
  const game = json('data/cpc/game.json');
  const DEMO_MS = 60;   // ukázka tiká jako hra (`ScreenLayout.PASS_MS`)
  const random = [];
  for (const part of [rec.start].concat(rec.passes)) {
    for (const event of part.e) {
      if (event[0] === 'r') { random.push(event[1]); }
    }
  }
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, demo: true, passMs: DEMO_MS,
                                                 data: DATA, test: {random: random}}});
  let out = worker.take();
  const first = out[0] || {};
  check(out.length === 1 && first.id === 'frame' && first.demo === true && first.passMs === DEMO_MS && first.pass === 0,
        'ukázka: první snímek'+(first.message ? ' ('+first.message+')' : ''));
  if (first.id !== 'frame') { return {frames: 0, ms: 0}; }
  const video = bytes(rec.before.video);
  const apply = (part) => { for (const [at, value] of part.v) { video[at] = value; } };
  const like = (message, part, what) => {
    let ok = message.id === 'frame' && message.video instanceof Uint8Array && message.video.length === 0x4000;
    let at = -1;
    for (let i = 0; ok && i < 0x4000; i++) { if (message.video[i] !== video[i]) { ok = false; at = i; } }
    check(ok, what+': videopaměť'+(at >= 0 ? ' (první rozdíl na '+at+')' : ''));
    check(message.id === 'frame' && message.mode === part.mode && message.border === part.border
          && part.inks.every((colour, pen) => message.inks[pen] === colour), what+': režim, rámeček a pera');
  };
  apply(rec.start);
  like(first, rec.start, 'ukázka, start');
  check(first.room === 1, 'ukázka začíná v místnosti 1');
  // všechny obrazovky do konce
  const groups = new Map();
  let frames = 0, ms = 0, ended = false, rooms = new Set([first.room]);
  for (let i = 0; i < 20000 && !ended; i++) {
    worker.send({id: 'tick'});
    out = worker.take();
    for (const message of out) {
      if (message.id === 'demoEnd') { ended = true; check(message.session === 1, 'ukázka: demoEnd nese relaci'); continue; }
      check(message.id === 'frame' && message.demo === true && message.holdMs > 0, 'ukázka: snímek '+frames+' je snímek ukázky s dobou');
      if (message.id !== 'frame') { ended = true; break; }
      frames++;
      ms += message.holdMs;
      rooms.add(message.room);
      if (!groups.has(message.pass)) { groups.set(message.pass, []); }
      groups.get(message.pass).push(message);
    }
    check(out.length === 1 || (ended && out.length <= 2), 'ukázka: tick = jedna obrazovka');
  }
  check(ended, 'ukázka: skript skončil zprávou demoEnd');
  let long = 0, lift = 0;
  rec.passes.forEach((pass, number) => {
    const what = 'ukázka, průchod '+number;
    apply(pass);
    const group = groups.get(number+1) || [];
    const waits = pass.e.filter((event) => event[0] === 'f').length;
    const last = number === rec.passes.length-1;
    if (last) {
      // ★ poslední bajt skriptu `$FD` nic neukáže, leda průchod s mnoha čekáními
      check(group.length === 0 || group.length >= waits, what+': konec skriptu');
      return;
    }
    if (waits <= 8 && group.length > 1) {
      // ★ výtah: pruh obrazu se posouvá po řádcích, obrazovka na řádek
      lift++;
      check(group.length > 100 && group.slice(0, -1).every((message) => message.holdMs === 26) && group[group.length-1].holdMs === 20,
            what+': výtah – obrazovka na řádek posunu po 26 ms, je '+group.length);
    } else if (waits <= 8) {
      const ms = group[0] && group[0].room === 25 ? 150 : DEMO_MS;   // ★ Měsíc 150 ms
      check(group.length === 1 && group[0].holdMs === ms, what+': jedna obrazovka na '+ms+' ms, je '+group.length);
    } else {
      long++;
      check(group.length === waits+1, what+': obrazovka na čekání ('+waits+') a konec, je '+group.length);
      check(group.every((message) => message.holdMs === 20), what+': obrazovky po 20 ms');
    }
    if (group.length) { like(group[group.length-1], pass, what); }
  });
  check(groups.size === rec.passes.length-1 || groups.size === rec.passes.length, 'ukázka: průchodů '+groups.size+' z '+rec.passes.length);
  check(lift === 2, 'ukázka: dvě jízdy výtahem s obrazovkou na řádek posunu, je '+lift);
  check(rooms.size === 13, 'ukázka projde 13 místností, je '+rooms.size);
  worker.send({id: 'tick'});
  check(worker.take().length === 0, 'ukázka: po konci worker stojí');
  // doba ukázky proti originálu (tempo je odchylka, jen ať neuteče)
  // délka ukázky se proti originálu nedrží: ukázka tiká jako hra (operátor
  // 2026-12-25), originál má průchod delší – obě délky jsou ve výpisu
  return {frames: frames, ms: ms, long: long, passes: rec.passes.length, us: index.demoUs};
}
if (fs.existsSync(path.join(ROOT, 'build/cpc/demo/demo.json'))) {
  const demo = replayDemo();
  console.log('ukázková hra originálu: '+demo.passes+' průchodů, '+demo.frames+' obrazovek, '+demo.long+' dlouhých průchodů, '
              +(demo.ms/1000).toFixed(2)+' s (originál '+(demo.us/1e6).toFixed(2)+' s)');
} else {
  check(false, 'záznam ukázkové hry (build/cpc/demo/demo.json, tools/cpc/tracedemo.py)');
}
// ukázka na hodinách: obrazovky jdou samy, pauza je zastaví
w = newWorker();
w.send({id: 'init', session: 6, initData: {seed: 1, demo: true, passMs: 80, data: DATA}});
await sleep(1000);
out = w.take();
check(out.length >= 9 && out.length <= 14 && out.every((message) => message.id === 'frame' && message.demo === true), 'ukázka na hodinách: za 1 s 9–14 obrazovek, je '+out.length);
w.send({id: 'pause'});
w.take();
await sleep(200);
check(w.take().length === 0, 'ukázka: pause ji zastaví');
w.send({id: 'reset'});

console.log('runworker (CPC): '+checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
