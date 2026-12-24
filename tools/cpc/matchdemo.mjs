#!/usr/bin/env node
/**
 * Ukázková hra verze CPC: převod proti originálu.
 *
 *   ./tools/cpc/tracedemo.py && ./tools/cpc/dumpgame.py && ./tools/cpc/matchdemo.mjs
 *
 * `app/cpc/gameLogic.js` (nad `roomRenderer.js`) nad pamětí složenou
 * z `data/cpc/*.json` proti záznamu `build/cpc/demo/demo.json` – originál
 * bez záplat kódu od titulky po konec skriptu ukázky:
 *
 * - **start** (`$3509` → první `$353B`) a pak **každý průchod** (`$353B` →
 *   `$353B`): každá adresa, kterou originál za ukázku zapsal, každá změna
 *   paměti převodu mimo videopaměť (zápis na adresu, kam originál nepsal), celých 16 KB
 *   videopaměti, 16 per, rámeček a režim
 * - volání firmwaru v pořadí: `SCR SET INK` s perem a barvami, `MC WAIT
 *   FLYBACK`
 * - náhoda: převod dostává bajty registru R ze záznamu a musí si jich
 *   v každém průchodu vzít právě tolik
 * - konec: skript skončí ve stejném průchodu
 * - čísla aplikace: čekání titulky a tempo ukázky v `ScreenLayout` proti
 *   změřeným časům originálu
 *
 * Paměť, kterou data nemají, je `$A5` (worker tam má nulu).
 * `PYJ_LOGIC`, `PYJ_RENDERER` = kopie se záměrnou chybou.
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
const { ScreenLayout } = await import(path.join(ROOT, 'app/cpc/screenLayout.js'));

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (shown++ < 16) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}
const hex = (value) => '$'+value.toString(16).toUpperCase().padStart(2, '0');

const record = json('build/cpc/demo/demo.json');
const index = json('build/cpc/demo/index.json');
const RAM = 0x0040, VIDEO = 0xC000;

// --- převod nad pamětí z dat --------------------------------------------------
const logic = new GameLogic(new Uint8Array(0x10000).fill(0xA5));
const inData = new Set();
for (const name of ['rooms', 'sprites', 'panel', 'game']) {
  const file = json('data/cpc/'+name+'.json');
  logic.load(file.segments);
  for (const seg of file.segments) {
    const from = RoomRenderer.address(seg.key), size = Buffer.from(seg.bytes, 'base64').length;
    for (let i = 0; i < size; i++) { inData.add(from+i); }
  }
  logic.preset(file.operands);
}
logic.init2000();
logic.title34E5();

// --- co originál: paměť a videopaměť, jak jdou průchody --------------------------
const before = record.before;
const ram = bytes(before.ram);
const video = bytes(before.video);
// titulku kreslí skladatel obrazovek; ukázka ji hned maže
const written = new Set();
for (const step of [record.start, ...record.passes]) {
  for (const [address] of step.w) { written.add(address); }
}
const addresses = [...written].sort((a, b) => a-b);
// co originál zapíše dřív, než to čte, v datech není: ať tam převod najde
// totéž co originál, a ne výplň nástroje
for (const address of addresses) {
  if (logic.memory[address] === 0xA5 && !inData.has(address)) { logic.memory[address] = ram[address-RAM]; }
}

// paměť převodu mimo videopaměť po minulém kroku: co převod změní jinde než
// originál, je rozdíl (zápis na cizí adresu)
const shadow = logic.memory.slice(0, VIDEO);

let randoms = [];
logic.random = () => {
  check(randoms.length > 0, 'převod čte R, originál v tom průchodu už ne');
  return randoms.length ? randoms.shift() : 0;
};

function compare(what, step) {
  for (const [address, value] of step.w) { ram[address-RAM] = value; }
  for (const [offset, value] of step.v) { video[offset] = value; }
  const memory = logic.memory;
  for (const address of addresses) {
    check(memory[address] === ram[address-RAM],
          () => what+': '+hex(address)+' je '+hex(memory[address])+', originál '+hex(ram[address-RAM]));
  }
  const own = new Set(step.w.map((pair) => pair[0]));
  for (let address = 0; address < VIDEO; address++) {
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
    if (shown++ < 16) {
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
  const want = step.e.filter((e) => e[0] !== 'r').map((e) => e[0] === 'i' ? [0xBC32, e[1], e[2], e[3]] : [0xBD19]);
  const got = logic.calls.filter((c) => c[0] === 0xBC32 || c[0] === 0xBD19);
  check(got.length === want.length, () => what+': '+got.length+' volání firmwaru, originál '+want.length);
  for (let i = 0; i < Math.min(got.length, want.length); i++) {
    check(got[i].join() === want[i].join(), () => what+': volání '+i+' je '+got[i].map(hex).join(' ')+', originál '+want[i].map(hex).join(' '));
  }
  check(randoms.length === 0, what+': originál četl R o '+randoms.length+' víckrát');
}

function run(what, step, action) {
  randoms = step.e.filter((e) => e[0] === 'r').map((e) => e[1]);
  logic.calls.length = 0;
  try {
    action();
  } catch (error) {
    check(false, what+': '+error.message);
    return false;
  }
  compare(what, step);
  return diffs === 0 || process.env.PYJ_ALL;
}

let passes = 0, waits = 0;
if (run('start', record.start, () => logic.demo3509())) {
  for (const step of record.passes) {
    passes++;
    const last = passes === record.passes.length;
    if (!run('průchod '+passes+' (místnost '+logic.memory[0x4456]+')', step, () => logic.pass353B())) { break; }
    waits += logic.calls.filter((c) => c[0] === 0xBD19).length;
    check(logic.demoOver === last, 'průchod '+passes+': konec ukázky '+logic.demoOver);
    if (logic.demoOver) { break; }
  }
}
check(passes === index.passes, 'průchodů '+passes+', originál '+index.passes);

// --- čísla aplikace --------------------------------------------------------------
check(ScreenLayout.TITLE_WAIT_MS === Math.round(index.titleUs/10000)*10,
      'TITLE_WAIT_MS '+ScreenLayout.TITLE_WAIT_MS+', originál '+index.titleUs/1000+' ms');
check(ScreenLayout.DEMO_MS === Math.round(index.passUsMedian/1000),
      'DEMO_MS '+ScreenLayout.DEMO_MS+', medián originálu '+index.passUsMedian/1000+' ms');

console.log('ukázka CPC: '+passes+' průchodů z '+index.passes+', '+waits+' čekání na snímek, '+addresses.length+' sledovaných adres');
console.log(checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
