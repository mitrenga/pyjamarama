#!/usr/bin/env node
/**
 * Smyčka workeru verze ZX bez prohlížeče: nastartuje, tiká a drží protokol.
 *
 *   ./tools/tracerules.py && ./tools/dumpgame.py && ./tools/runworker.mjs
 *
 * `app/zx/gameWorker.js` se spustí v atrapě prostředí workeru (`postMessage`,
 * `onmessage`, `setTimeout`, `importScripts`) přesně tak, jak ho načte
 * prohlížeč – je to klasický skript bez `import` / `export`, který si
 * `importScripts` bere `roomRenderer.js`, `gameLogic.js` a `gameRules.js`.
 * Kontroluje se
 * (`app/zx/WORKER-PROTOCOL.md`):
 *
 * - skripty nemají `import` ani `export` a nevolají `Math.random()`
 * - `init` s daty `data/zx/*.json`: snímek průchodu 0 s **videopamětí
 *   startu hry, jak ji má originál** (`build/rules/start.json`
 *   z `tools/tracerules.py`); číslo relace se vrací; bez dat zpráva `error`
 * - `room` (`?devRoom=`): start v každé z 30 místností, Wally na místě
 *   návratu místnosti
 * - režim `headless`: každý `tick` je právě jeden snímek
 * - **M4 – celá hra**: worker přehrává **všechny záznamy originálu bez
 *   záplat kódu** (`build/rules/*.json`): klávesy průchodu přes `controls`,
 *   náhoda a start ze záznamu přes `initData.test`; tik je zpoždění
 *   `$AC3C`, krok stírání nebo čekání na klávesu originálu, při letu
 *   rakety každý čtvrtý krok a v závěru každá čtvrtá položka (čas originálu
 *   nasčítaný na tik), a nakonec stav po průchodu, když se od posledního
 *   snímku změnil – **otisk videopaměti snímku** musí sedět; zvuky průchodu
 *   ve snímcích v pořadí; smyčka vložené hry ve snímku (`arcade`);
 *   **obrazovky konce**: text, puštění a stisk, kroky a procenta, puštění
 *   a stisk, zpráva `gameOver` s výhrou, procenty a kroky jako originál,
 *   a worker stojí
 * - **M5 – celá dohraná hra od startu originálu** (`build/entities/fullgame.json`):
 *   worker ji přehraje stejně, od startu bez `test.pokes` až po závěr
 *   a `gameOver` s výhrou
 * - **ukázková hra originálu** (`build/demo/demo.json`, `tools/tracedemo.py`):
 *   worker ji s `initData.demo` přehraje stejně – snímky s otisky
 *   originálu, `demo` ve snímku, na konci skriptu zpráva `demoEnd` a worker
 *   stojí
 * - `immortal` (`?devImmortal=1`) a `pokes` (`?devPoke=`)
 * - krátký stisk se podrží do průchodu; `controls` se projeví celé a jen
 *   známé klíče
 * - stejné semínko = stejný běh, jiné semínko = jiné mrkání; `reset` zahodí stav
 * - **hodiny**: bez `headless` worker tiká sám rekurzivním `setTimeout` po
 *   30 ms (1 s skutečného času: 33 průchodů, tolerance −6 / +1), `pause` je
 *   zastaví a `continue` rozjede; po zdržení hlavního vlákna 300 ms přijde
 *   **jeden** průchod, ne deset (R-046)
 * - `passMs` z `initData` platí; nesmyslné ohlásí zpráva `error`
 *
 * `PYJ_WORKER` = jiný soubor workeru (zkouška nástroje záměrnou chybou;
 * kopie musí ležet v `app/zx/`, bere si odtud `roomRenderer.js`,
 * `gameLogic.js` a `gameRules.js`).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const FILE = process.env.PYJ_WORKER || path.join(ROOT, 'app/zx/gameWorker.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');
const PASS_MS = 40;

let checks = 0, diffs = 0;
function check(ok, what) {
  checks++;
  if (!ok) { diffs++; console.log('  ROZDÍL: '+what); }
}

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const DATA = {'zx/sound': json('data/zx/sound.json'), 'zx/rooms': json('data/zx/rooms.json'), 'zx/sprites': json('data/zx/sprites.json'),
              'zx/panel': json('data/zx/panel.json'), 'zx/game': json('data/zx/game.json'),
              'zx/colours': json('data/zx/colours.json')};
const INDEX = json('build/rules/index.json');
// M5: celá dohraná hra od startu originálu (`tools/mkfullgame.py`,
// `tools/traceentities.py`) – worker ji přehraje jako záznamy M4
const FULL_GAME = 'build/entities/fullgame.json';
const FULL = fs.existsSync(path.join(ROOT, FULL_GAME)) ? json(FULL_GAME) : null;
// ukázková hra originálu `$F80E` (`tools/tracedemo.py`): worker ji hraje
// s `initData.demo` a na konci skriptu řekne `demoEnd`
const DEMO_FILE = 'build/demo/demo.json';
const DEMO = fs.existsSync(path.join(ROOT, DEMO_FILE)) ? json(DEMO_FILE) : null;
const RECORDS = INDEX.records.concat(FULL ? ['fullgame'] : [], DEMO ? ['demo'] : []);
const record = (name) => (name === 'fullgame' ? FULL : (name === 'demo' ? DEMO : json('build/rules/'+name+'.json')));
// ★ změřené délky originálu, jak je má převod (tools/matchrules.mjs je drží
// proti záznamům)
const SCROLL_STEP_T = Math.round(INDEX.scrollStepT), FINALE_ITEM_T = Math.round(INDEX.finaleItemT);
const PASS_T = PASS_MS*3500;
// kde úseky dat leží v paměti originálu: tabulka aplikace klíč → adresa
const MEMORY = vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'app/zx/roomRenderer.js'), 'utf8')+'\nRoomRenderer.MEMORY;', {});
/** bajt paměti originálu z datových souborů */
function DATA_BYTE(address) {
  for (const file of Object.values(DATA)) {
    for (const segment of file.segments) {
      const from = MEMORY[segment.key], data = bytes(segment.bytes);
      if (address >= from && address < from+data.length) {
        return data[address-from];
      }
    }
  }
  throw new Error('adresa $'+address.toString(16)+' v datech není');
}
const APP = path.join(ROOT, 'app/zx');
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

/** otisk FNV-1a videopaměti, jako v tools/tracephysics.py */
function fnv(screen) {
  let h = 0x811C9DC5;
  for (let i = 0; i < 6912; i++) {
    h = Math.imul(h ^ screen[i], 0x01000193) >>> 0;
  }
  return h;
}

function same(screen, expected) {
  if (!screen || screen.length !== 6912) { return false; }
  for (let i = 0; i < 6912; i++) {
    if (screen[i] !== expected[i]) { return false; }
  }
  return true;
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

const START = record('start');

w.send({id: 'init', session: 7, initData: {headless: true, seed: 1234, data: DATA}});
let out = w.take();
check(out.length === 1, 'init pošle právě jeden snímek, přišlo '+out.length);
let first = out[0] || {};
check(first.id === 'frame', 'init: zpráva je frame'+(first.message ? ' ('+first.message+')' : ''));
check(first.session === 7, 'init: číslo relace se vrací');
check(first.pass === 0, 'init: průchod 0');
check(first.screen instanceof Uint8Array && first.screen.length === 6912, 'init: videopaměť 6912 B');
check(first.border === 0, 'init: rámeček hry je černý');
check(first.seed === 1234, 'init: semínko ve snímku');
check(first.passMs === PASS_MS, 'init: průchod '+PASS_MS+' ms');
check(first.room === 1, 'init: hra začíná v místnosti 1');
check(first.lives === 3 && first.energy === 32, 'init: tři životy a plná sklenice');
check(same(first.screen, bytes(START.start.screen)), 'init: videopaměť startu hry jako originál');
check(first.wally && first.wally.x === 0x58 && first.wally.y === 0x98, 'init: Wally na $58, $98');
check(first.wally && first.wally.sprites.length === 64 && first.wally.attributes.length === 15, 'init: data vrstvy Wallyho');
// barvy po bodech (data/zx/colours.json): každý bod Wallyho má právě jednu barvu
{
  const parts = first.wally ? first.wally.parts || [] : [];
  let both = 0, all = true;
  for (let i = 0; i < 64; i++) {
    let own = 0;
    for (const part of parts) { both += own & part.sprites[i] ? 1 : 0; own |= part.sprites[i]; }
    all = all && own === first.wally.sprites[i];
  }
  check(parts.length >= 1 && both === 0 && all, 'init: barvy Wallyho po bodech – '+parts.length+' barev, každý jeho bod má právě jednu');
  const bare = newWorker();
  bare.send({id: 'init', session: 8, initData: {headless: true, seed: 1234, data: Object.assign({}, DATA, {'zx/colours': null})}});
  const frame = bare.take().find((m) => m.id === 'frame');
  check(frame && frame.wally && frame.wally.parts.length === 0 && String(frame.wally.sprites) === String(first.wally.sprites) && same(frame.screen, first.screen),
        'init bez souboru barev: žádné barvy po bodech, obraz i vrstva tytéž');
}

await sleep(120);
check(w.take().length === 0, 'headless: worker sám netiká');

for (let i = 1; i <= 20; i++) {
  w.send({id: 'tick'});
  out = w.take();
  check(out.length === 1 && out[0].pass === i, 'headless: tick '+i+' = jeden snímek');
}

// ------------------------------------------------------------ start v místnosti
for (let room = 0; room < 30; room++) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, room: room, data: DATA}});
  const message = worker.take()[0] || {};
  check(message.room === room, 'room '+room+': číslo místnosti ve snímku');
  check(message.wally && message.wally.x === DATA_BYTE(0xC058+room) && message.wally.y === DATA_BYTE(0xC032+room),
        'room '+room+': Wally na místě návratu místnosti');
}
let bad = newWorker();
bad.send({id: 'init', session: 4, initData: {headless: true, room: 30, data: DATA}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'room 30 ohlásí zpráva error');
bad.send({id: 'init', session: 5, initData: {headless: true}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'init bez dat ohlásí zpráva error');

// ------------------------------------------------------------ M4: záznamy originálu
let replayed = 0, games = 0;
const keysOf = (keys) => ({left: keys.includes('L'), right: keys.includes('R'), jump: keys.includes('J')});
for (const name of RECORDS) {
  const item = record(name);
  const worker = newWorker();
  const random = [];
  for (const pass of item.passes) {
    for (const event of pass.events) {
      if (event[0] === 'r') { random.push(event[1]); }
    }
  }
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, room: item.room, data: DATA, demo: !!item.demo,
                                                  test: {x: item.x, y: item.y, pokes: item.pokes, random: random}}});
  out = worker.take();
  check(out.length === 1 && same(out[0].screen, bytes(item.start.screen)), name+': videopaměť startu jako originál'+(out[0] && out[0].message ? ' ('+out[0].message+')' : ''));
  // M6: hodiny hry – snímek začíná tam, kde minulý skončil (tik, nebo jeho zvuk)
  let clock = out[0] ? out[0].clock+out[0].holdMs : 0;
  // videopaměť originálu po každém průchodu: start a jeho zápisy
  const screen = bytes(item.start.screen);
  let ended = false;
  item.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    const last = number === item.passes.length-1;
    const ends = last && item.end === 'title';
    worker.send(Object.assign({id: 'controls'}, keysOf(pass.keys)));
    // snímky průchodu: zpoždění, krok stírání a první čekání na klávesu;
    // let rakety a závěr podle nasčítaného času originálu (otisk položky
    // závěru záznam nemá)
    const shots = [];
    let elapsed = 0, waits = [];
    for (const event of pass.events) {
      if (event[0] === 'k') { waits.push(event[1]); }
      if (waits.length > 1) { continue; }
      if (event[0] === 'd' || event[0] === 'w' || event[0] === 'k') {
        shots.push(event[1]);
        elapsed = 0;
      } else if (event[0] === 'c') {
        elapsed += SCROLL_STEP_T;
        if (elapsed >= PASS_T) { shots.push(event[1]); elapsed = 0; }
      } else if (event[0] === 'f') {
        for (let k = 0; k < 10; k++) {
          elapsed += FINALE_ITEM_T;
          if (elapsed >= PASS_T) { shots.push(null); elapsed = 0; }
        }
      }
    }
    for (const [address, value] of pass.writes) {
      if (address < 0x5B00) { screen[address-0x4000] = value; }
    }
    // stav po průchodu, když ho poslední snímek neukázal
    const after = fnv(screen);
    if (!ends && (shots.length === 0 || shots[shots.length-1] !== after)) { shots.push(after); }
    const sounds = [];
    const take = (label, hash) => {
      worker.send({id: 'tick'});
      const messages = worker.take();
      const message = messages[0] || {};
      check(message.id === 'frame', what+': '+label+' je snímek');
      if (hash !== null && hash !== undefined) {
        check(message.screen && fnv(message.screen) === hash, what+': '+label+' jako originál');
      }
      (message.sounds || []).forEach((sound) => sounds.push(sound[0] === 'noise' ? 'noise' : sound.join(',')));
      // M6: zápisy na port `$FE` zvuků snímku, jeho místo na hodinách hry
      // a jak dlouho stojí – tik, nebo zvuk, když je delší
      const beeper = message.beeper || [];
      let ordered = beeper.length % 2 === 0;
      for (let k = 2; k < beeper.length; k += 2) { ordered = ordered && beeper[k] > beeper[k-2]; }
      check(Array.isArray(message.beeper) && ordered && (beeper.length === 0 || beeper[beeper.length-2] < message.beeperT),
            what+': '+label+' – zápisy zvuku v pořadí a do jeho délky');
      check((beeper.length > 0) === ((message.sounds || []).length > 0) && (beeper.length > 0) === (message.beeperT > 0),
            what+': '+label+' – zápisy právě se zvuky');
      // ★ Měsíc (místnost 25): běžný průchod má tři obrazovky a ty se dělí
      // o 100 ms (operátor 2026-12-25)
      const tick = message.room === 25 && shots.length === 3 && !message.arcade && !message.end ? 100/3 : PASS_MS;
      check(message.holdMs === Math.max(tick, message.beeperT/3500), what+': '+label+' stojí '+message.holdMs+' ms');
      check(Math.abs(message.clock-clock) < 1e-6, what+': '+label+' na hodinách '+message.clock+', čeká se '+clock);
      clock = message.clock+message.holdMs;
      return messages;
    };
    for (let i = 0; i < shots.length; i++) {
      // uprostřed průchodu se ovládání nečte: jiné klávesy nic nezmění
      if (i === 1 && !ends) { worker.send({id: 'controls', left: !pass.keys.includes('L'), right: false, jump: true}); }
      const messages = take('snímek '+i, shots[i]);
      check(messages[0].demo === !!item.demo, what+': ukázková hra '+messages[0].demo);
      if (last && item.end === 'demo' && i === shots.length-1) {
        // ★ konec skriptu ukázky (`JP $B2C5`): za snímkem zpráva `demoEnd`
        check(messages.length === 2 && messages[1].id === 'demoEnd' && messages[1].session === 1, what+': po konci skriptu demoEnd');
        ended = true;
        continue;
      }
      check(messages.length === 1, what+': zpráv '+messages.length);
      if (i === shots.length-1 && !ends) {
        const next = item.passes[number+1];
        if (next) { check(messages[0].arcade === (next.loop === 'a'), what+': smyčka vložené hry '+messages[0].arcade); }
        check(messages[0].end === null, what+': obrazovka konce '+messages[0].end);
      }
    }
    if (ends) {
      // ★ `$B1A3`: klávesy pustit a stisknout – dvakrát
      check(waits.length === 2, what+': originál čeká na klávesu '+waits.length+'×');
      worker.send({id: 'controls', left: true, right: false, jump: false});
      let messages = take('držená klávesa', waits[0]);
      check(messages[0].end === 'text', what+': obrazovka konce text');
      worker.send({id: 'controls', left: false, right: false, jump: false});
      take('puštěno', waits[0]);
      worker.send({id: 'controls', left: false, right: false, jump: true});
      messages = take('první klávesa', waits[1]);
      check(messages.length === 1 && messages[0].end === 'stats', what+': po první klávese kroky a procenta');
      messages = take('klávesa stále dole', waits[1]);
      check(messages.length === 1, what+': držená klávesa nic neodklepne');
      worker.send({id: 'controls', left: false, right: false, jump: false});
      take('puštěno podruhé', waits[1]);
      worker.send({id: 'controls', left: false, right: true, jump: false});
      messages = take('druhá klávesa', waits[1]);
      const over = messages[1] || {};
      check(messages.length === 2 && over.id === 'gameOver', what+': po druhé klávese gameOver');
      check(over.won === item.won, what+': výhra '+over.won+', originál '+item.won);
      // kroky a procenta z paměti originálu (jako tools/matchrules.mjs)
      const written = pass.writes.find((write) => write[0] === 0x84F3);
      const percent = written && !(item.won && written[1] === 1)
        ? (written[1] >> 4)*10+(written[1] & 15) : (item.won ? 100 : 0);
      check(over.percent === percent, what+': procent '+over.percent+', originál '+percent);
      check(Number.isInteger(over.steps) && over.steps >= 0, what+': kroky '+over.steps);
      ended = true;
      games++;
    }
    const want = pass.events.filter((event) => event[0] === 's' || event[0] === 'n')
      .map((event) => event[0] === 'n' ? 'noise' : event.slice(1).join(','));
    check(sounds.join(' ') === want.join(' '), what+': zvuky '+sounds.join(' ')+', originál '+want.join(' '));
    replayed++;
  });
  if (ended) {
    worker.send({id: 'tick'});
    check(worker.take().length === 0, name+': po gameOver / demoEnd worker stojí');
  }
}
const RECORDED = INDEX.passes+(FULL ? FULL.passes.length : 0)+(DEMO ? DEMO.passes.length : 0);
check(replayed === RECORDED, 'přehráno průchodů '+replayed+', záznamy mají '+RECORDED);
check(DEMO !== null && DEMO.end === 'demo', 'záznam ukázkové hry (build/demo/demo.json)');
check(FULL !== null && FULL.won === true, 'záznam celé dohrané hry od startu (build/entities/fullgame.json)');
console.log(RECORDS.length+' záznamů, '+replayed+' průchodů, '+games+' partií do konce'
            +(FULL ? ', z toho celá hra od startu do závěru '+FULL.passes.length+' průchodů' : '')
            +(DEMO ? ', ukázková hra '+DEMO.passes.length+' průchodů' : ''));

// ------------------------------------------------------------ vývojové parametry
w = newWorker();
w.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: DATA, immortal: true,
                                         pokes: [[0x84EF, 0x42]]}});
w.take();
w.send({id: 'controls', left: false, right: true, jump: false});
for (let i = 0; i < 40; i++) { w.send({id: 'tick'}); }
out = w.take();
check(out.length === 40 && out.every((message) => message.id === 'frame'), 'immortal: hra jde dál');
check(out[39].energy === 32, 'immortal: sklenice plná, je '+out[39].energy);
check((out[0].steps[0] & 0xF0) === 0x40, 'pokes: kroky zapsané před startem, jsou '+out[0].steps);

// ------------------------------------------------------------ ovládání
w = newWorker();
w.send({id: 'init', session: 7, initData: {headless: true, seed: 1234, data: DATA}});
w.take();
w.send({id: 'controls', left: false, right: true, jump: false, bogus: true});
w.send({id: 'tick'});
out = w.take();
check(out[0].wally.x === 0x5A, 'vpravo: Wally o 2 body dál');
check(out[0].controls.right === true && out[0].controls.left === false, 'stav ovládání ve snímku');
check(!('bogus' in out[0].controls), 'neznámý klíč ovládání se zahodí');
// krátký stisk: dolů a nahoru dřív, než průchod vstupy přečte
w.send({id: 'controls', left: false, right: false, jump: false});
w.send({id: 'tick'});
check(w.take()[0].wally.x === 0x5A, 'bez ovládání Wally stojí');
w.send({id: 'controls', left: true, right: false, jump: false});
w.send({id: 'controls', left: false, right: false, jump: false});
w.send({id: 'tick'});
check(w.take()[0].wally.x === 0x58, 'krátký stisk vlevo se do průchodu podrží');
w.send({id: 'tick'});
check(w.take()[0].wally.x === 0x58, 'krátký stisk platí jeden průchod');

// ------------------------------------------------------------ semínko
function run(seed) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: seed, data: DATA}});
  worker.take();
  worker.send({id: 'controls', left: false, right: true, jump: false});
  const numbers = [];
  for (let i = 0; i < 400; i++) {
    if (i === 200) { worker.send({id: 'controls', left: true, right: false, jump: false}); }
    worker.send({id: 'tick'});
    const message = worker.take()[0];
    numbers.push(fnv(message.screen));
  }
  return numbers.join(',');
}
const a = run(42), b = run(42), c = run(43);
check(a === b, 'stejné semínko = stejný běh');
check(a !== c, 'jiné semínko = jiné mrkání');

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
check(passes >= expected-6 && passes <= expected+1, 'hodiny: za 1 s '+expected+' průchodů (−6 / +1), je '+passes);
check(out.every((message, index) => message.pass === index), 'hodiny: průchody jdou po jednom');

w.send({id: 'pause'});
w.take();
await sleep(200);
check(w.take().length === 0, 'pause: hodiny stojí');
w.send({id: 'continue'});
await sleep(200);
passes = w.take().length;
check(passes >= 4 && passes <= 7, 'continue: hodiny jdou dál (za 200 ms 4–7 průchodů), je '+passes);
w.send({id: 'continue'});
await sleep(200);
passes = w.take().length;
check(passes >= 4 && passes <= 7, 'continue bez pause: hodiny nejdou dvakrát, je '+passes);

// zdržení hlavního vlákna: po něm jeden průchod, nic se nedohání (R-046)
out = w.take();
const before = out.length ? out[out.length-1].clock : 0;
const until = Date.now()+300;
while (Date.now() < until) { /* vlákno stojí */ }
await sleep(5);
out = w.take();
passes = out.length;
check(passes === 1, 'po zdržení 300 ms přijde jeden průchod, ne dohánění; přišlo '+passes);
// M6: hodiny hry jdou se skutečným časem – zvuk se podle nich klade
check(passes === 1 && out[0].clock-before >= 250, 'po zdržení jdou hodiny hry o zdržení dál: '+(passes ? out[0].clock-before : '–')+' ms');

// passMs z initData
w.send({id: 'init', session: 3, initData: {seed: 1, passMs: 100, data: DATA}});
await sleep(1000);
passes = w.take().length-1;
check(passes >= 8 && passes <= 10, 'passMs 100: za 1 s 8–10 průchodů, je '+passes);
w.send({id: 'reset'});
await sleep(150);
check(w.take().length === 0, 'reset: hodiny stojí');

console.log('runworker: '+checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
