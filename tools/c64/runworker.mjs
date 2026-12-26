#!/usr/bin/env node
/**
 * Smyčka workeru verze C64 bez prohlížeče: nastartuje, tiká, hraje a drží
 * protokol.
 *
 *   ./tools/c64/tracerules.py && ./tools/c64/dumpgame.py && ./tools/c64/runworker.mjs
 *
 * `app/c64/gameWorker.js` se spustí v atrapě prostředí workeru
 * (`postMessage`, `onmessage`, `setTimeout`, `importScripts`) přesně tak,
 * jak ho načte prohlížeč – je to klasický skript bez `import` / `export`,
 * který si `importScripts` bere `roomRenderer.js`, `gameLogic.js`
 * a `gameRules.js`.
 * Kontroluje se (`app/c64/WORKER-PROTOCOL.md`):
 *
 * - skripty nemají `import` ani `export` a nevolají `Math.random()`
 * - `init` s daty `data/c64/*.json`: snímek průchodu 0 s **bankou VIC
 *   a registry startu hry, jak je má originál** (`build/c64/rules/`);
 *   číslo relace se vrací; bez dat zpráva `error`. ★ Poslední řádek bitmapy
 *   (`$FE00`–`$FF3F`) se neporovnává: originál v něm nechává zbytky textů
 *   svého menu, které hra nemaže a které nejsou vidět; remake menu originálu
 *   nemá
 * - **C64-M5 – celá dohraná hra od startu originálu**
 *   (`build/c64/entities/fullgame.json`): worker ji přehraje stejně jako
 *   záznamy C64-M4, od startu bez `test.pokes` až po závěr a `gameOver`
 *   s výhrou
 * - **všechny záznamy `tools/c64/tracerules.py` (celá hra originálu bez
 *   záplat kódu) přehrané přes `controls` a `tick`** (start jako záznam:
 *   `room`, `test.x`, `test.y`, `test.pokes`, náhoda ze záznamu
 *   `test.random`): každé zpoždění originálu je jeden snímek s **týmž
 *   otiskem obrazu** (bloky sprajtů, barvy, ukazatele, bitmapa, registry
 *   VIC) a s **týmiž zápisy do SID**; průchod, který končí bez zpoždění
 *   (ztráta života, hlídač, vložená hra), má navíc snímek se stavem na
 *   konci průchodu
 * - **sekvence bez zpoždění** (let rakety, závěr): snímek, kdykoli změřený
 *   čas originálu naroste na tik, a `holdMs` snímku je ten čas
 * - **vložená hra**: `frame.arcade` podle smyčky originálu, tik 40 ms jako jinde
 * - **konec hry**: dvě obrazovky originálu, každá čeká na puštění a stisk
 *   (`frame.end` = `'text'` / `'stats'`); po druhé zpráva `gameOver`
 *   s `won`, `percent` a `steps` originálu a worker stojí
 * - **ukázková hra** (`initData.demo`, `build/c64/demo/demo.json`): po každém
 *   průchodu smyčky `$50E4` obraz, jak je vidět, počty snímků, žádný zvuk
 *   hry, na konci skriptu `demoEnd`
 * - `room` (`?devRoom=`): start v každé z 30 místností na místě návratu
 * - režim `headless`: každý `tick` je právě jeden snímek
 * - krátký stisk se podrží; `controls` se projeví celé a jen známé klíče
 * - stejné semínko = stejný běh, jiné semínko = jiná čísla; `reset` zahodí stav
 * - `immortal`, `pokes`
 * - **hodiny**: bez `headless` worker tiká sám rekurzivním `setTimeout` po
 *   40 ms (1 s skutečného času: 25 průchodů, tolerance −6 / +1), `pause` je
 *   zastaví a `continue` rozjede; po zdržení hlavního vlákna 300 ms přijde
 *   **jeden** průchod, ne deset (R-046)
 * - `passMs` z `initData` platí; nesmyslné ohlásí zpráva `error`
 *
 * `PYJ_RECORDS` = jen tyhle záznamy (čárkami; ukázka se pak přehraje jen
 * s `PYJ_DEMO=1`), `PYJ_SHOWN` = kolik rozdílů
 * vypsat, `PYJ_WHERE` = u rozdílu obrazu vypsat první lišící se adresy.
 * `PYJ_WORKER` = jiný soubor workeru (zkouška nástroje záměrnou chybou;
 * musí ležet v `app/c64/`, bere si odtud ostatní skripty).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
const FILE = process.env.PYJ_WORKER || path.join(ROOT, 'app/c64/gameWorker.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');
const PASS_MS = 40;

let checks = 0, diffs = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (diffs <= (Number(process.env.PYJ_SHOWN) || 20)) { console.log('  ROZDÍL: '+what); }
  }
}

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const DATA = {'c64/rooms': json('data/c64/rooms.json'), 'c64/sprites': json('data/c64/sprites.json'),
              'c64/panel': json('data/c64/panel.json'), 'c64/game': json('data/c64/game.json')};
const INDEX = json('build/c64/rules/index.json');
// C64-M5: celá dohraná hra od startu originálu (`tools/c64/mkfullgame.py`,
// `tools/c64/traceentities.py`) – worker ji přehraje jako záznamy C64-M4
const FULL_GAME = 'build/c64/entities/fullgame.json';
const FULL = fs.existsSync(path.join(ROOT, FULL_GAME)) ? json(FULL_GAME) : null;
const RECORDS = INDEX.records.concat(FULL ? ['fullgame'] : []);
const record = (name) => (name === 'fullgame' ? FULL : json('build/c64/rules/'+name+'.json'));
const ARCADE_MS = 40;
// ukázková hra tiká jako hra (`ScreenLayout.PASS_MS`, operátor 2026-12-25)
const DEMO_MS = 40;
const CYCLES_PER_MS = 985.248;
const APP = path.join(ROOT, 'app/c64');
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
 * Snímek workeru proti stavu originálu: bitmapa bez posledního řádku,
 * barvy, ukazatele sprajtů a registry VIC.
 */
function same(message, expected) {
  const bank = message.bank, vic = message.vic;
  if (!(bank instanceof Uint8Array) || bank.length !== 0x4000 || !(vic instanceof Uint8Array) || vic.length !== 0x2F) {
    return false;
  }
  const screen = bytes(expected.screen), sprites = bytes(expected.sprites);
  for (let i = 0; i < 7680; i++) {
    if (bank[0x2000+i] !== screen[i]) { return false; }
  }
  for (let i = 0; i < 1000; i++) {
    if (bank[0x0C00+i] !== screen[8000+i]) { return false; }
    // ★ řádek 24 má barvy nulové: zbytky v jeho bitmapě nejsou vidět
    if (i >= 960 && screen[8000+i] !== 0) { return false; }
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

const keysOf = (held) => ({left: held.includes('L'), right: held.includes('R'), jump: held.includes('J')});

/**
 * Přehraje záznam originálu workerem: snímek na každé zpoždění se stejným
 * otiskem obrazu a se stejnými zápisy do SID; stav na konci každého
 * průchodu podle zápisů originálu.
 */
function replay(name) {
  const rec = record(name);
  const random = [];
  for (const pass of rec.passes) {
    for (const event of pass.events) {
      if (event[0] === 'r') { random.push(event[1]); }
    }
  }
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, room: rec.room, data: DATA,
                                                 test: {x: rec.x, y: rec.y, pokes: rec.pokes, random: random}}});
  let out = worker.take();
  const first = out[0] || {};
  check(out.length === 1 && first.id === 'frame' && same(first, rec.start),
        name+': start jako originál'+(first.message ? ' ('+first.message+')' : ''));
  if (first.id !== 'frame') { return 0; }
  // obraz originálu: začíná obrazem workeru a dostává zápisy originálu
  const bank = first.bank.slice(), vic = first.vic.slice();
  let frames = 0;
  let print = shown(bank, vic);
  // hodiny hry: snímek začíná tam, kde minulý skončil
  let clock = first.clock+first.holdMs;
  /** jeden tik: snímek s otiskem, zápisy do SID a dobou */
  const tick = (want, what, messages = 1) => {
    worker.send({id: 'tick'});
    out = worker.take();
    const message = out[0] || {};
    frames++;
    const ok = message.id === 'frame' && shown(message.bank, message.vic) === want.print;
    check(ok, what+': otisk obrazu');
    if (!ok && process.env.PYJ_WHERE && message.id === 'frame' && want.last) {
      const where = [];
      for (let a = 0; a < 0x4000 && where.length < 8; a++) {
        if (message.bank[a] !== bank[a]) { where.push('$'+(0xC000+a).toString(16)+': '+message.bank[a]+' / '+bank[a]); }
      }
      for (let a = 0; a < 0x2F; a++) {
        if (message.vic[a] !== vic[a]) { where.push('vic '+a+': '+message.vic[a]+' / '+vic[a]); }
      }
      console.log('    '+where.join(', '));
    }
    // zápisy snímku: [cyklus, registr, bajt] – registr a bajt proti záznamu,
    // cykly mezi zápisy efektu drží matchsound.mjs (C64-M6); tady jen že čas neklesá
    const heard = message.id === 'frame' ? message.sid.map((write) => [write[1], write[2]]) : null;
    check(JSON.stringify(heard) === JSON.stringify(want.sid || []),
          what+': zápisy do SID '+JSON.stringify(message.sid)+', originál '+JSON.stringify(want.sid || []));
    check(message.id === 'frame' && message.sid.every((write, i) => Number.isInteger(write[0]) && write[0] >= (i ? message.sid[i-1][0] : 0)),
          what+': čas zápisů do SID klesá '+JSON.stringify(message.sid));
    check(message.id === 'frame' && Math.abs(message.clock-clock) < 1e-6, what+': hodiny hry '+message.clock+', čeká se '+clock);
    clock = message.id === 'frame' ? message.clock+message.holdMs : clock;
    if (want.ms !== undefined) {
      const ms = want.moon && message.room === 25 ? 100/3 : want.ms;
      check(message.id === 'frame' && Math.abs(message.holdMs-ms) < 0.01,
            what+': snímek drží '+message.holdMs+' ms, čeká se '+ms);
    }
    if (want.end !== undefined) {
      check(message.end === want.end, what+': obrazovka konce '+message.end+', čeká se '+want.end);
    }
    check(out.length === messages, what+': zpráv '+out.length+', čeká se '+messages);
    print = want.print;
    return message;
  };
  /** snímky úseku událostí: zpoždění, čekání na klávesu, čas bez zpoždění */
  const screens = (events) => {
    const expected = [];
    let sid = [], elapsed = 0;
    for (const event of events) {
      if (event[0] === 's') {
        sid.push([event[1], event[2]]);
      } else if (event[0] === 'd' || event[0] === 'k') {
        expected.push({print: event[1], sid: sid});
        sid = [];
        elapsed = 0;
      } else if (event[0] === 'c' || event[0] === 'f') {
        elapsed += event[0] === 'c' ? INDEX.scrollStepCycles : INDEX.finaleStepCycles;
        if (elapsed >= PASS_MS*CYCLES_PER_MS) {
          // ★ sekvence bez zpoždění: snímek drží, co originálu trvá
          expected.push({print: event[1], sid: sid, ms: Math.max(PASS_MS, elapsed/CYCLES_PER_MS)});
          sid = [];
          elapsed = 0;
        }
      }
    }
    return [expected, sid];
  };
  rec.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    for (const [address, value] of pass.writes) {
      if (address >= 0xC000) { bank[address-0xC000] = value; }
    }
    for (const [register, value] of pass.vic) { vic[register] = value; }
    worker.send(Object.assign({id: 'controls'}, keysOf(pass.keys)));
    const last = number === rec.passes.length-1;
    if (last && rec.end === 'title') {
      // ★ konec hry: text (`k` `d`), klávesa (`d`), kroky a procenta
      // (`k` `d`), klávesa (`d`) a úvodní obrazovka originálu
      const first = pass.events.findIndex((event) => event[0] === 'k');
      const [before, left] = screens(pass.events.slice(0, first+2));
      check(left.length === 0, what+': zápisy do SID po posledním snímku');
      before.forEach((want, i) => tick(Object.assign(want, i >= before.length-2 ? {end: 'text'} : {}), what+', snímek '+i));
      const [stats] = screens(pass.events.slice(first+2, first+5));
      const [title] = screens(pass.events.slice(first+5));
      check(stats.length === 3 && title.length === 1 && pass.events.length === first+6, what+': události konce hry');
      // držená klávesa nic neudělá, puštění taky ne; až stisk po puštění
      worker.send({id: 'controls', left: false, right: false, jump: true});
      worker.send({id: 'controls', left: false, right: false, jump: false});
      tick({print: print, end: 'text'}, what+', klávesa z dřívějška');
      tick({print: print, end: 'text'}, what+', čekání na klávesu');
      worker.send({id: 'controls', left: false, right: false, jump: true});
      stats.forEach((want, i) => tick(Object.assign(want, {end: 'stats'}), what+', kroky a procenta '+i));
      tick({print: print, end: 'stats'}, what+', držená klávesa');
      worker.send({id: 'controls', left: false, right: false, jump: false});
      tick({print: print, end: 'stats'}, what+', puštěná klávesa');
      worker.send({id: 'controls', left: true, right: false, jump: false});
      tick(Object.assign(title[0], {end: 'title', last: true}), what+', druhá klávesa', 2);
      const over = out[1] || {};
      check(over.id === 'gameOver' && over.won === rec.won && over.percent === rec.percent && over.steps === rec.steps,
            what+': gameOver '+JSON.stringify(over)+', originál '+rec.won+', '+rec.percent+' %, '+rec.steps+' kroků');
      return;
    }
    // snímky průchodu; stav na konci průchodu, liší-li se od posledního
    // snímku (nebo žádný nebyl)
    const [expected, sid] = screens(pass.events);
    const end = shown(bank, vic);
    if (!expected.length || expected[expected.length-1].print !== end) {
      expected.push({print: end, sid: sid.splice(0)});
    }
    check(sid.length === 0, what+': zápisy do SID po posledním snímku');
    const final = expected[expected.length-1];
    final.last = true;
    // ★ vložená hra nemá zpoždění: její průchod je kratší
    if (!last && final.ms === undefined) {
      final.ms = rec.passes[number+1].loop === 'a' ? ARCADE_MS : PASS_MS;
      // ★ Měsíc (místnost 25): tři obrazovky běžného průchodu se dělí o 100 ms
      // (operátor 2026-12-25); místnost říká snímek
      final.moon = final.ms === PASS_MS && expected.length === 3;
    }
    expected.forEach((want, i) => {
      const message = tick(want, what+', snímek '+i);
      if (want.last && !last) {
        check(message.arcade === (rec.passes[number+1].loop === 'a'), what+': frame.arcade '+message.arcade);
      }
    });
  });
  if (rec.end === 'title') {
    worker.send({id: 'tick'});
    check(worker.take().length === 0, name+': po konci hry worker stojí');
  }
  return frames;
}

/**
 * Ukázková hra originálu (`build/c64/demo/demo.json`, `tools/c64/tracedemo.py`)
 * přehraná workerem v režimu `initData.demo`: po každém průchodu smyčky
 * `$50E4` je obraz workeru **to, co je z obrazu originálu vidět** – bloky
 * sprajtů, barvy, ukazatele a registry VIC celé, bitmapa v buňkách, které
 * mají dvě různé barvy. ★ Originál má v bitmapě zbytek úvodního obrázku
 * v buňkách černých na černé; worker tam má nuly. Mezi průchody: počet
 * snímků (zpoždění, kroky rakety po tiku), žádný zápis do SID, `demo` ve
 * snímku, doba snímku; po konci skriptu `demoEnd` a worker stojí.
 */
function replayDemo() {
  const rec = json('build/c64/demo/demo.json');
  const random = [];
  for (const pass of rec.passes) {
    for (const event of pass.events) {
      if (event[0] === 'r') { random.push(event[1]); }
    }
  }
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, demo: true, passMs: DEMO_MS, data: DATA,
                                                 test: {random: random}}});
  let out = worker.take();
  const first = out[0] || {};
  check(out.length === 1 && first.id === 'frame' && first.demo === true && first.passMs === DEMO_MS,
        'ukázka: první snímek'+(first.message ? ' ('+first.message+')' : ''));
  if (first.id !== 'frame') { return 0; }
  // obraz originálu: bloky sprajtů z workeru (drží je otisky), obraz
  // a sprajty ze záznamu, pak zápisy originálu
  const bank = first.bank.slice();
  const screen = bytes(rec.start.screen), sprites = bytes(rec.start.sprites);
  bank.set(screen.subarray(0, 8000), 0x2000);
  bank.set(screen.subarray(8000), 0x0C00);
  bank.set(sprites.subarray(0x2F), 0x0FF8);
  const vic = sprites.slice(0, 0x2F);
  const visible = (message, what) => {
    let ok = message.id === 'frame' && message.bank instanceof Uint8Array && message.vic instanceof Uint8Array;
    for (let a = 0; ok && a < 0x1000; a++) { ok = message.bank[a] === bank[a] || (a >= 0x0FE8 && a < 0x0FF8); }
    for (let r = 0; ok && r < 0x2F; r++) { ok = message.vic[r] === vic[r]; }
    for (let cell = 0; ok && cell < 1000; cell++) {
      const colours = bank[0x0C00+cell];
      if ((colours >> 4) === (colours & 15)) { continue; }
      for (let k = 0; ok && k < 8; k++) { ok = message.bank[0x2000+cell*8+k] === bank[0x2000+cell*8+k]; }
    }
    check(ok, what+': obraz, jak je vidět');
  };
  visible(first, 'ukázka, start');
  check(first.sid.length === 0 && first.border === 0, 'ukázka, start: žádný zvuk hry, černý rámeček');
  let frames = 0;
  rec.passes.forEach((pass, number) => {
    const what = 'ukázka, průchod '+number;
    const last = number === rec.passes.length-1;
    for (const [address, value] of pass.writes) {
      if (address >= 0xC000) { bank[address-0xC000] = value; }
    }
    for (const [register, value] of pass.vic) { vic[register] = value; }
    // snímky průchodu: zpoždění, a kdykoli čas kroků rakety naroste na tik
    const expected = [];
    let elapsed = 0;
    for (const event of pass.events) {
      if (event[0] === 'd') {
        expected.push({print: event[1]});
        elapsed = 0;
      } else if (event[0] === 'c') {
        elapsed += INDEX.scrollStepCycles;
        if (elapsed >= DEMO_MS*CYCLES_PER_MS) {
          expected.push({print: event[1], ms: elapsed/CYCLES_PER_MS});
          elapsed = 0;
        }
      }
    }
    const end = shown(bank, vic);
    if (!expected.length || expected[expected.length-1].print !== end) {
      expected.push({print: end});
    }
    expected.forEach((want, i) => {
      worker.send({id: 'tick'});
      out = worker.take();
      const message = out[0] || {};
      frames++;
      const final = i === expected.length-1;
      check(out.length === (final && last ? 2 : 1), what+', snímek '+i+': zpráv '+out.length);
      check(message.id === 'frame' && message.demo === true && message.sid.length === 0, what+', snímek '+i+': snímek ukázky bez zvuku hry');
      // ★ Měsíc (místnost 25): tři obrazovky běžného průchodu se dělí o 100 ms
      const tick = message.room === 25 && expected.length === 3 ? 100/3 : DEMO_MS;
      check(message.id === 'frame' && Math.abs(message.holdMs-(want.ms === undefined ? tick : want.ms)) < 0.01,
            what+', snímek '+i+': drží '+message.holdMs+' ms');
      if (final) {
        visible(message, what);
      }
    });
    if (last) {
      check((out[1] || {}).id === 'demoEnd', what+': demoEnd po posledním snímku');
    }
  });
  worker.send({id: 'tick'});
  check(worker.take().length === 0, 'ukázka: po konci worker stojí');
  return frames;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------ init, headless
let w = newWorker();
const START = record('start');
w.send({id: 'init', session: 7, initData: {headless: true, seed: 1234, data: DATA}});
let out = w.take();
for (const source of SOURCES) {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check(!/^\s*(import|export)\b/m.test(code), 'klasický skript: nesmí mít import / export');
  check(!/Math\.random/.test(code), 'worker nesmí volat Math.random()');
}
check(SOURCES.length === 4, 'worker si bere roomRenderer.js, gameLogic.js a gameRules.js');
check(out.length === 1, 'init pošle právě jeden snímek, přišlo '+out.length);
let first = out[0] || {};
check(first.id === 'frame', 'init: zpráva je frame'+(first.message ? ' ('+first.message+')' : ''));
check(first.session === 7, 'init: číslo relace se vrací');
check(first.pass === 0, 'init: průchod 0');
check(first.bank instanceof Uint8Array && first.bank.length === 0x4000, 'init: banka VIC 16 KB');
check(first.vic instanceof Uint8Array && first.vic.length === 0x2F, 'init: 47 registrů VIC');
check(first.border === 0, 'init: rámeček hry je černý');
check(first.seed === 1234, 'init: semínko ve snímku');
check(first.passMs === PASS_MS, 'init: průchod '+PASS_MS+' ms');
check(first.room === 1, 'init: hra začíná v místnosti 1');
check(first.lives === 3 && first.energy === 32, 'init: tři životy a plná energie');
check(first.steps instanceof Uint8Array && first.steps.join() === '0,0,0,0', 'init: nula kroků');
check(Array.isArray(first.sid), 'init: zápisy do SID ve snímku');
check(same(first, START.start), 'init: banka a registry startu hry jako originál');

await sleep(120);
check(w.take().length === 0, 'headless: worker sám netiká');

for (let i = 1; i <= 20; i++) {
  w.send({id: 'tick'});
  out = w.take();
  check(out.length === 1 && out[0].pass === i, 'headless: tick '+i+' = jeden snímek');
}
check(out[0].steps.join() === '1,0,0,0', 'stojící Wally: jeden krok (první průchod)');

// ------------------------------------------------------------ záznamy originálu
let frames = 0, replayed = 0;
for (const name of (process.env.PYJ_RECORDS ? process.env.PYJ_RECORDS.split(',') : RECORDS)) {
  const before = diffs;
  frames += replay(name);
  if (diffs > before) { console.log('  '+name+': '+(diffs-before)+' rozdílů'); }
  replayed += record(name).passes.length;
}
check(process.env.PYJ_RECORDS || replayed === INDEX.passes+(FULL ? FULL.passes.length : 0),
      'záznamy: průchodů '+replayed+', index '+(INDEX.passes+(FULL ? FULL.passes.length : 0)));
check(FULL !== null && FULL.won === true, 'záznam celé dohrané hry od startu (build/c64/entities/fullgame.json)');
console.log((process.env.PYJ_RECORDS ? process.env.PYJ_RECORDS.split(',') : RECORDS).length+' záznamů originálu, '+replayed+' průchodů, '+frames+' snímků'
            +(FULL ? ', z toho celá hra od startu do závěru '+FULL.passes.length+' průchodů' : ''));

// ------------------------------------------------------------ ukázková hra
if ((!process.env.PYJ_RECORDS || process.env.PYJ_DEMO) && fs.existsSync(path.join(ROOT, 'build/c64/demo/demo.json'))) {
  const demoFrames = replayDemo();
  console.log('ukázková hra originálu: '+json('build/c64/demo/demo.json').passes.length+' průchodů, '+demoFrames+' snímků');
} else if (!process.env.PYJ_RECORDS) {
  check(false, 'záznam ukázkové hry (build/c64/demo/demo.json, tools/c64/tracedemo.py)');
}

// ------------------------------------------------------------ start v místnosti
const GAME = DATA['c64/game'].segments.find((segment) => segment.key === 'roomFloorsAndReturns');
const PLACES = bytes(GAME.bytes);
for (let room = 0; room < 30; room++) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: 1, room: room, data: DATA}});
  const message = worker.take()[0] || {};
  check(message.room === room, 'room '+room+': číslo místnosti ve snímku');
  // ★ místo návratu po ztrátě života: `$434A` (y), `$4370` (x)
  check(message.vic && message.vic[0x0B] === ((PLACES[room]+0x32) & 0xFF), 'room '+room+': Wally na místě návratu');
  for (let i = 0; i < 30; i++) { worker.send({id: 'tick'}); }
  out = worker.take();
  check(out.length === 30 && out.every((item) => item.id === 'frame' && item.room === room),
        'room '+room+': 30 průchodů stání');
}
let bad = newWorker();
bad.send({id: 'init', session: 4, initData: {headless: true, room: 30, data: DATA}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'room 30 ohlásí zpráva error');
bad.send({id: 'init', session: 5, initData: {headless: true}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'init bez dat ohlásí zpráva error');
const partial = Object.assign({}, DATA);
delete partial['c64/game'];
bad.send({id: 'init', session: 6, initData: {headless: true, data: partial}});
out = bad.take();
check(out.length === 1 && out[0].id === 'error', 'init bez c64/game ohlásí zpráva error');

// ------------------------------------------------------------ ovládání
/** vodorovná poloha sprajtu 5 (Wally) */
const wallyX = (message) => message.vic[0x0A] | ((message.vic[0x10] >> 5 & 1) << 8);
w = newWorker();
w.send({id: 'init', session: 1, initData: {headless: true, seed: 1, data: DATA}});
let x0 = wallyX(w.take()[0]);
w.send({id: 'controls', left: false, right: true, jump: false, bogus: true});
w.send({id: 'tick'});
out = w.take();
check(wallyX(out[0]) > x0, 'vpravo: Wally jde vpravo');
check(out[0].controls.right === true && out[0].controls.left === false, 'stav ovládání ve snímku');
check(!('bogus' in out[0].controls), 'neznámý klíč ovládání se zahodí');
x0 = wallyX(out[0]);
w.send({id: 'tick'});
out = w.take();
check(wallyX(out[0]) > x0, 'držená klávesa jde dál');
// krátký stisk: dolů a nahoru dřív, než průchod vstupy přečte
w.send({id: 'controls', left: false, right: false, jump: false});
w.send({id: 'tick'});
x0 = wallyX(w.take()[0]);
w.send({id: 'controls', left: true, right: false, jump: false});
w.send({id: 'controls', left: false, right: false, jump: false});
w.send({id: 'tick'});
out = w.take();
check(wallyX(out[0]) < x0, 'krátký stisk vlevo se pro průchod podrží');
x0 = wallyX(out[0]);
w.send({id: 'tick'});
check(wallyX(w.take()[0]) === x0, 'po krátkém stisku Wally stojí');
// skok: sprajt jde nahoru a vrátí se
const y0 = out[0].vic[0x0B];
w.send({id: 'controls', left: false, right: false, jump: true});
w.send({id: 'tick'});
w.send({id: 'controls', left: false, right: false, jump: false});
let top = y0;
const heights = [];
for (let i = 0; i < 20; i++) {
  w.send({id: 'tick'});
  out = w.take();
  heights.push(out[out.length-1].vic[0x0B]);
  top = Math.min(top, heights[i]);
}
check(top === y0-24, 'skok: o 24 bodů výš, je '+(y0-top));
// ★ dopadne, kde je podlaha (matice barev) – výš, nebo tam, odkud skákal
check(heights[19] <= y0 && heights.slice(10).every((y) => y === heights[19]),
      'skok: dopadne a stojí ('+heights.join(' ')+')');

// ------------------------------------------------------------ semínko
function run(seed) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: {headless: true, seed: seed, data: DATA}});
  worker.take();
  const numbers = [];
  // chůze tam a zpět: mrkání bere náhodu
  for (let i = 0; i < 600; i++) {
    if (i % 60 === 0) { worker.send(Object.assign({id: 'controls'}, keysOf(i % 120 ? 'L' : 'R'))); }
    worker.send({id: 'tick'});
    const message = worker.take()[0];
    numbers.push(message.random+':'+shown(message.bank, message.vic));
  }
  return numbers;
}
const a = run(42), b = run(42), c = run(43);
check(a.join() === b.join(), 'stejné semínko = stejný běh');
check(a.join() !== c.join(), 'jiné semínko = jiný běh');
check(new Set(a.map((item) => item.split(':')[0])).size > 4, 'generátor dává různá čísla');

// ------------------------------------------------------------ immortal, pokes
function lives(initData, ticks) {
  const worker = newWorker();
  worker.send({id: 'init', session: 1, initData: Object.assign({headless: true, seed: 1, data: DATA}, initData)});
  let message = worker.take()[0];
  for (let i = 0; i < ticks && message; i++) {
    worker.send({id: 'tick'});
    message = worker.take()[0];
  }
  return message || {};
}
// ★ odpočet kroků `$51B6` na 1 a sklenice na 31: první průchod bere život;
// `immortal` sklenici vyprazdňuje po průchodu, začíná se tedy o řádek níž
const LOW = [[0x51B6, 1], [0x8A78, 0x1F]];
const NEAR = [[0x51B6, 1], [0x8A78, 0x1E]];
out = lives({pokes: LOW}, 300);
check(out.lives === 2 && out.energy === 32, 'pokes: sklenice plná → o život méně, je '+out.lives);
out = lives({pokes: NEAR}, 3);
check(out.lives === 3 && out.energy === 1, 'pokes: sklenice o řádek pod okrajem, energie '+out.energy);
out = lives({pokes: NEAR, immortal: true}, 300);
check(out.lives === 3 && out.energy === 32, 'immortal: život zůstává, je '+out.lives);
out = lives({pokes: [[0x34, 1]]}, 0);
check(out.lives === 1, 'pokes: zápis před vstupem do místnosti');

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

console.log('runworker: '+checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
