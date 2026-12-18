#!/usr/bin/env node
/**
 * Akceptace M3: hlavní smyčka převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/tracephysics.py && ./tools/dumpgame.py && ./tools/matchphysics.mjs [záznam …]
 *
 * `app/zx/gameLogic.js` nad pamětí z `data/zx/*.json` přehrává záznamy
 * `build/physics/*.json` (originál v simulátoru se skriptem kláves, bez
 * nepřátel – `tools/tracephysics.py`):
 *
 * - **start**: celá videopaměť a každý bajt, který originál do příchodu na
 *   `$B33F` zapsal
 * - **každý průchod**: události v pořadí – zpoždění `$AC3C` a kroky stírání
 *   s otiskem videopaměti, zvuky `$AFB5` s parametry, bajty náhody (převod
 *   je dostává ze záznamu) – a potom **celá videopaměť a celý program**
 *   `$8200`–`$FEFF` bajt po bajtu proti paměti, do které se zapisuje to, co
 *   zapsal originál
 * - **vrstva Wallyho**: obraz, ze kterého zobrazení Wallyho vyjme, proti
 *   mazání originálu `$AE3B`
 * - **konec**: konec hry (`$B293`) ve stejném průchodu; záznam, který končí
 *   na akci z M4, ji v dalším průchodu musí zavolat
 *
 * `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newLogic, json, bytes, Counter, STACK_POINTER } from './matchlib.mjs';

window.srcVersion = window.srcVersion || '';
const { GameAreaEntity } = await import(path.join(ROOT, 'app/zx/gameAreaEntity.js'));

const counter = new Counter('matchphysics');
const index = json('build/physics/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
// co se porovnává po každém průchodu (tools/tracephysics.py RANGES)
const RANGES = [[0x4000, 0x5B00], [0x8200, 0xFF00]];

/** otisk FNV-1a videopaměti, jako v tools/tracephysics.py */
function fnv(memory) {
  let h = 0x811C9DC5;
  for (let a = 0x4000; a < 0x5B00; a++) {
    h = Math.imul(h ^ memory[a], 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Vrstva Wallyho (`ZADANI.md` §10/3): zobrazení ho z obrazu snímku vyjme –
 * XOR jeho dvou spritů a atributy zpod něj (`GameAreaEntity.layer`, data
 * `GameLogic.wallyShown()`). Musí vyjít totéž, co udělá **mazání originálu**
 * `$AE3B` nad kopií paměti.
 */
function layer(logic, what) {
  const wally = logic.wallyShown();
  if (!wally) { return; }
  const screen = logic.memory.slice(0x4000, 0x5B00);
  for (const item of GameAreaEntity.layer(wally)) { screen[item.offset] ^= item.bits; }
  const rows = (wally.y & 7) !== 0 ? 5 : 4;
  const cell = 6144+(wally.y >> 3)*32+(wally.x >> 3);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 3; col++) {
      if (cell+row*32+col < 6912) { screen[cell+row*32+col] = wally.attributes[row*3+col]; }
    }
  }
  const copy = new logic.constructor(logic.memory.slice());
  copy.eraseAE3B();
  counter.checks += 6912;
  for (let i = 0; i < 6912; i++) {
    if (screen[i] !== copy.memory[0x4000+i]) {
      counter.checks--;
      counter.check(false, what+', vrstva Wallyho: '+hex(0x4000+i)+' je '+hex(screen[i])+', mazání originálu dá '+hex(copy.memory[0x4000+i]));
    }
  }
}

const hex = (n) => '$'+n.toString(16).toUpperCase();
let passes = 0;

for (const name of names) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/physics', name+'.json'), 'utf8'));
  const logic = newLogic();
  const memory = logic.memory;
  let m4 = [];
  logic.actionM4 = (action) => { m4.push(action); };
  logic.startB301(record.room, record.x, record.y, () => {
    for (const [address, value] of record.pokes) { memory[address] = value; }
  });
  counter.screen(memory, bytes(record.start.screen), name+', start');
  counter.writes(memory, record.start.writes, name+', start', STACK_POINTER);

  // paměť originálu: začíná pamětí převodu a dostává zápisy originálu
  const expected = memory.slice();
  let events, feed;
  logic.onDelay = () => events.push(['d', fnv(memory)]);
  logic.onWipeStep = () => events.push(['w', fnv(memory)]);
  logic.onSound = (bc, de, hl) => events.push(['s', bc, de, hl]);
  logic.random = () => {
    const value = feed.length ? feed.shift() : -1;
    events.push(['r', value & 0x1F]);
    return value;
  };

  record.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    logic.controls = {left: pass.keys.includes('L'), right: pass.keys.includes('R'), jump: pass.keys.includes('J')};
    events = [];
    // náhoda ze záznamu: bajt, který originál vzal z registru R (zapsaný po
    // masce `$1F` je až výsledek; převod maskuje sám)
    feed = pass.events.filter((event) => event[0] === 'r').map((event) => event[1]);
    logic.passB33F();
    passes++;
    counter.check(events.length === pass.events.length,
                  () => what+': událostí '+events.length+', originál '+pass.events.length);
    pass.events.forEach((event, i) => {
      const mine = events[i] || [];
      for (let k = 0; k < event.length; k++) {
        const want = event[0] === 'r' && k === 1 ? event[k] & 0x1F : event[k];
        counter.check(mine[k] === want,
                      () => what+', událost '+i+' ('+event[0]+'): '+JSON.stringify(mine)+', originál '+JSON.stringify(event));
      }
    });
    for (const [address, value] of pass.writes) { expected[address] = value; }
    // ukazatel zásobníku rutiny spritu převod nemá
    expected[STACK_POINTER[0]] = memory[STACK_POINTER[0]];
    expected[STACK_POINTER[1]] = memory[STACK_POINTER[1]];
    for (const [from, to] of RANGES) {
      counter.checks += to-from;
      for (let a = from; a < to; a++) {
        if (memory[a] !== expected[a]) {
          counter.checks--;
          counter.check(false, what+': ('+hex(a)+') je '+hex(memory[a])+', originál '+hex(expected[a]));
          // dál s hodnotou originálu, ať se chyba nehlásí v každém průchodu
          memory[a] = expected[a];
        }
      }
    }
    layer(logic, what);
    const last = number === record.passes.length-1;
    counter.check(logic.gameOver === (last && record.end === 'gameOver'),
                  () => what+': konec hry '+logic.gameOver+', záznam končí '+record.end);
  });
  counter.check(m4.length === 0, () => name+': akce M4 '+m4+' uprostřed záznamu');
  if (record.end === 'm4') {
    // průchod, který originál nedokončil: převod musí dojít k téže akci
    m4 = [];
    logic.controls = {left: record.m4.keys.includes('L'), right: record.m4.keys.includes('R'), jump: record.m4.keys.includes('J')};
    events = [];
    feed = [];
    logic.passB33F();
    counter.check(m4[0] === record.m4.action, () => name+': po záznamu akce '+m4+', originál '+record.m4.action);
  }
}
counter.check(names.length < index.records.length || passes === index.passes,
              'průchodů '+passes+', záznamy mají '+index.passes);
console.log(names.length+' záznamů, '+passes+' průchodů; pokrytí kódu M3 originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
