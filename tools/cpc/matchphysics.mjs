#!/usr/bin/env node
/**
 * Akceptace CPC-M3: hlavní smyčka převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/cpc/tracephysics.py && ./tools/cpc/dumpgame.py && ./tools/cpc/matchphysics.mjs [záznam …]
 *
 * `app/cpc/gameLogic.js` (nad `roomRenderer.js`) nad pamětí složenou
 * z `data/cpc/*.json` přehrává záznamy `build/cpc/physics/*.json` – originál
 * v simulátoru Z80 s firmwarem, se skriptem kláves, bez nepřátel
 * (`tools/cpc/tracephysics.py`):
 *
 * - **start** (`$33D0` → první `$341F`) a pak **každý průchod** (`$341F` →
 *   `$341F`): každá adresa, kterou originál za záznam zapsal, každá změna
 *   paměti převodu mimo videopaměť (zápis na adresu, kam originál nepsal),
 *   celých 16 KB videopaměti, 16 per, rámeček a režim
 * - **volání firmwaru v pořadí**: `MC WAIT FLYBACK`, `SCR SET INK` s perem
 *   a barvami, `KM RESET`, `KM TEST KEY` s číslem klávesy, `SOUND QUEUE`
 *   s adresou bloku (na startu i režim, rámeček a blikání)
 * - klávesnice a náhoda: převod dostává výsledky `KM TEST KEY` a bajty
 *   registru R ze záznamu a musí si jich v každém průchodu vzít právě tolik
 * - **konec**: konec hry (`$3380`) ve stejném průchodu; záznam, který končí
 *   na akci z CPC-M4, ji v dalším průchodu musí zavolat
 *
 * Paměť, kterou data nemají, je `$A5` (worker tam má nulu).
 * `PYJ_LOGIC`, `PYJ_RENDERER` = kopie se záměrnou chybou, `PYJ_ALL` = po
 * rozdílu pokračovat, `PYJ_SHOWN` = kolik rozdílů vypsat.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const require = createRequire(import.meta.url);
const loadClassicScript = require(path.join(ROOT, 'app/svision/tools/classicScript.cjs'));
globalThis.RoomRenderer = loadClassicScript(path.resolve(ROOT, process.env.PYJ_RENDERER || 'app/cpc/roomRenderer.js'));
const GameLogic = loadClassicScript(path.resolve(ROOT, process.env.PYJ_LOGIC || 'app/cpc/gameLogic.js'));

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const SHOWN = Number(process.env.PYJ_SHOWN || 16);
let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (shown++ < SHOWN) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}
const hex = (value) => '$'+value.toString(16).toUpperCase().padStart(2, '0');

const index = json('build/cpc/physics/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const RAM = 0x0040, VIDEO = 0xC000;
const DATA = ['rooms', 'sprites', 'panel', 'game'].map((name) => json('data/cpc/'+name+'.json'));
const inData = new Set();
for (const file of DATA) {
  for (const seg of file.segments) {
    const from = RoomRenderer.address(seg.key), size = Buffer.from(seg.bytes, 'base64').length;
    for (let i = 0; i < size; i++) { inData.add(from+i); }
  }
}

let passes = 0, waits = 0, tests = 0, sounds = 0;

function play(name) {
  const record = json('build/cpc/physics/'+name+'.json');
  // --- převod nad pamětí z dat ------------------------------------------------
  const logic = new GameLogic(new Uint8Array(0x10000).fill(0xA5));
  for (const file of DATA) {
    logic.load(file.segments);
    logic.preset(file.operands);
  }
  logic.enemies = false;
  logic.init2000();
  const memory = logic.memory;

  // --- co originál: paměť a videopaměť, jak jdou průchody -----------------------
  const before = record.before;
  const ram = bytes(before.ram);
  const video = bytes(before.video);
  const written = new Set();
  for (const step of [record.start, ...record.passes]) {
    for (const [address] of step.w) { written.add(address); }
  }
  const addresses = [...written].sort((a, b) => a-b);
  // co originál zapíše dřív, než to čte, v datech není: ať tam převod najde
  // totéž co originál, a ne výplň nástroje
  for (const address of addresses) {
    if (memory[address] === 0xA5 && !inData.has(address)) { memory[address] = ram[address-RAM]; }
  }
  const shadow = memory.slice(0, VIDEO);

  let randoms = [], keys = [], m4 = [];
  logic.random = () => {
    check(randoms.length > 0, name+': převod čte R, originál v tom průchodu už ne');
    return randoms.length ? randoms.shift() : 0;
  };
  logic.onKey = () => {
    check(keys.length > 0, name+': převod se ptá na klávesu, originál v tom průchodu už ne');
    return keys.length ? keys.shift() : 0;
  };
  logic.onActionM4 = (action) => { m4.push(action); };

  function compare(what, step) {
    for (const [address, value] of step.w) { ram[address-RAM] = value; }
    for (const [offset, value] of step.v) { video[offset] = value; }
    for (const address of addresses) {
      check(memory[address] === ram[address-RAM],
            () => what+': '+hex(address)+' je '+hex(memory[address])+', originál '+hex(ram[address-RAM]));
    }
    const own = new Set(step.w.map((pair) => pair[0]));
    for (let address = RAM; address < VIDEO; address++) {
      if (memory[address] !== shadow[address]) {
        // originál tam v tom kroku psal, nebo tam tutéž hodnotu má (zápis
        // téže hodnoty záznam nevidí)
        const there = address >= RAM && address-RAM < ram.length ? ram[address-RAM] : -1;
        check(own.has(address) || memory[address] === there,
              () => what+': převod změnil '+hex(address)+' ('+hex(shadow[address])+' → '+hex(memory[address])+'), originál tam má '+hex(there));
        shadow[address] = memory[address];
      }
    }
    checks += VIDEO;
    let bad = 0;
    for (let i = 0; i < video.length; i++) {
      if (memory[VIDEO+i] !== video[i]) { bad++; }
    }
    checks += video.length;
    if (bad) {
      diffs += bad;
      if (shown++ < SHOWN) {
        const i = video.findIndex((v, k) => memory[VIDEO+k] !== v);
        console.log('  ROZDÍL: '+what+': videopaměť '+bad+' bajtů, první '+hex(VIDEO+i)+' je '+hex(memory[VIDEO+i])+', originál '+hex(video[i]));
      }
    }
    for (let pen = 0; pen < 16; pen++) {
      check(logic.inks[pen] === step.inks[pen], () => what+': pero '+pen+' je '+logic.inks[pen]+', originál '+step.inks[pen]);
    }
    check(logic.border === step.border, what+': rámeček');
    check(logic.mode === step.mode, what+': režim');
    // volání firmwaru v pořadí
    const got = logic.calls;
    check(got.length === step.c.length, () => what+': '+got.length+' volání firmwaru, originál '+step.c.length);
    for (let i = 0; i < Math.min(got.length, step.c.length); i++) {
      check(got[i].join() === step.c[i].join(),
            () => what+': volání '+i+' je '+got[i].map(hex).join(' ')+', originál '+step.c[i].map(hex).join(' '));
    }
    check(randoms.length === 0, what+': originál četl R o '+randoms.length+' víckrát');
    check(keys.length === 0, what+': originál se ptal na klávesu o '+keys.length+' víckrát');
  }

  function run(what, step, action) {
    randoms = step.r.slice();
    keys = step.k.slice();
    logic.calls.length = 0;
    try {
      action();
    } catch (error) {
      check(false, what+': '+error.message);
      return false;
    }
    if (step.c) { compare(what, step); }
    return diffs === 0 || process.env.PYJ_ALL;
  }

  if (!run(name+', start', record.start, () => logic.game33D0({pokes: record.pokes, late: record.late}))) { return; }
  for (let number = 0; number < record.passes.length; number++) {
    const step = record.passes[number];
    const what = name+', průchod '+number+' (místnost '+memory[0x4456]+', klávesy „'+step.keys+'“)';
    if (!run(what, step, () => logic.pass341F())) { return; }
    passes++;
    for (const call of step.c) {
      if (call[0] === 0xBD19) { waits++; } else if (call[0] === 0xBB1E) { tests++; } else if (call[0] === 0xBCAA) { sounds++; }
    }
    const last = number === record.passes.length-1;
    check(logic.gameOver === (last && record.end === 'gameOver'),
          () => what+': konec hry '+logic.gameOver+', záznam končí '+record.end);
    check(m4.length === 0, () => what+': akce CPC-M4 '+m4);
    check(!logic.escaped, what+': ESC');
  }
  if (record.end === 'm4') {
    // průchod, který originál nedokončil: převod musí dojít k téže akci
    m4 = [];
    run(name+', průchod za záznamem', record.m4, () => logic.pass341F());
    check(m4.length === 1 && m4[0] === record.m4.action,
          () => name+': po záznamu akce '+m4+', originál '+record.m4.action);
  }
}

for (const name of names) { play(name); }
check(names.length < index.records.length || passes === index.passes,
      'průchodů '+passes+', záznamy mají '+index.passes);
console.log(names.length+' záznamů, '+passes+' průchodů ('+waits+' čekání na snímek, '+tests+' dotazů na klávesu, '
            +sounds+' zvuků); pokrytí kódu CPC-M3 originálu '+index.covered+' z '+index.instructions+' instrukcí');
console.log('matchphysics: '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
