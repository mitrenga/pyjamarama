/**
 * Přehrání záznamů celé hry originálu CPC proti převodu – společné
 * `tools/cpc/matchrules.mjs` (CPC-M4) a nástrojům nad ním.
 *
 * `app/cpc/gameRules.js` (nad `gameLogic.js` a `roomRenderer.js`) nad pamětí
 * složenou z `data/cpc/*.json` přehrává záznamy `tools/cpc/tracerules.py`
 * – originál v simulátoru Z80 s firmwarem, **bez záplat kódu**:
 *
 * - **start** (`$33D0` → první `$341F`) a pak **každý průchod** – hlavní
 *   smyčky (`$341F`), smyčky vložené hry (`$55B6`), obrazovky konce (do
 *   návratu z čekání na klávesu `$3295`): každá adresa, kterou originál za
 *   záznam zapsal, každá změna paměti převodu mimo videopaměť, celých
 *   16 KB videopaměti, 16 per (blikající pero: jedna z jeho dvou barev),
 *   rámeček a režim
 * - **volání firmwaru v pořadí**: `MC WAIT FLYBACK`, `SCR SET INK`,
 *   `KM RESET`, `KM TEST KEY`, `SOUND QUEUE` s adresou bloku
 * - klávesnice a náhoda: převod dostává výsledky `KM TEST KEY` a bajty
 *   registru R ze záznamu a musí si jich v každém průchodu vzít právě tolik
 * - **ve které smyčce hra je**: po průchodu je převod tam, kde originál
 *   (hlavní smyčka / vložená hra / obrazovka konce); záznam, který došel
 *   na titulku, končí v převodu `gameOver`
 * - **zpoždění závěru**: časy, které převod hlásí `onDelay`, dají s čekáním
 *   na snímek čas průchodu originálu (do 10 %)
 *
 * Paměť, kterou data nemají, je `$A5` (worker tam má nulu). `PYJ_RULES`,
 * `PYJ_LOGIC`, `PYJ_RENDERER` = kopie se záměrnou chybou, `PYJ_ALL` = po
 * rozdílu pokračovat, `PYJ_SHOWN` = kolik rozdílů vypsat, `PYJ_BEFORE` =
 * (jen při vývoji) paměť mimo data ze záznamu, ne `$A5`.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const require = createRequire(import.meta.url);
const loadClassicScript = require(path.join(ROOT, 'app/svision/tools/classicScript.cjs'));
globalThis.RoomRenderer = loadClassicScript(path.resolve(ROOT, process.env.PYJ_RENDERER || 'app/cpc/roomRenderer.js'));
globalThis.GameLogic = loadClassicScript(path.resolve(ROOT, process.env.PYJ_LOGIC || 'app/cpc/gameLogic.js'));
export const GameLogic = globalThis.GameLogic;
export const GameRules = loadClassicScript(path.resolve(ROOT, process.env.PYJ_RULES || 'app/cpc/gameRules.js'));

export const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const SHOWN = Number(process.env.PYJ_SHOWN || 16);
export const counts = {checks: 0, diffs: 0, shown: 0, passes: 0, waits: 0, tests: 0, sounds: 0, randoms: 0,
                       arcade: 0, screens: 0, over: 0, won: 0, delays: 0};
export function check(ok, what) {
  counts.checks++;
  if (!ok) {
    counts.diffs++;
    if (counts.shown++ < SHOWN) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
  return c >>> 0;
});
function crc32(memory, from, to) {
  let c = 0xFFFFFFFF;
  for (let i = from; i < to; i++) { c = CRC[(c ^ memory[i]) & 0xFF] ^ (c >>> 8); }
  return (c ^ 0xFFFFFFFF) >>> 0;
}
const hex = (value) => '$'+value.toString(16).toUpperCase().padStart(2, '0');

const RAM = 0x0040, STACK = 0xA890, VIDEO = 0xC000, FRAME_US = 19968;
export const DATA = ['rooms', 'sprites', 'panel', 'game'].map((name) => json('data/cpc/'+name+'.json'));
const inData = new Set();
for (const file of DATA) {
  for (const seg of file.segments) {
    const from = RoomRenderer.address(seg.key), size = Buffer.from(seg.bytes, 'base64').length;
    for (let i = 0; i < size; i++) { inData.add(from+i); }
  }
}

/** převod nad pamětí z dat, jak ho mají nástroje: výplň `$A5` */
export function newLogic() {
  const logic = new GameRules(new Uint8Array(0x10000).fill(0xA5));
  for (const file of DATA) {
    logic.load(file.segments);
    logic.preset(file.operands);
  }
  logic.init2000();
  return logic;
}

/**
 * Přehraje jeden záznam.
 * @param {string} directory - Adresář záznamů pod kořenem projektu.
 * @param {string} name - Jméno záznamu.
 */
export function play(directory, name) {
  const record = json(directory+'/'+name+'.json');
  const logic = newLogic();
  const memory = logic.memory;

  const before = record.before;
  const ram = bytes(before.ram);
  const video = bytes(before.video);
  const written = new Set();
  for (const step of [record.start, ...record.passes]) {
    // `$A890`–`$A89F` je dno zásobníku programu (`$A8DC` dolů): originál tam
    // sáhne jen přerušením v nejhlubším volání – převod zásobník nemá
    for (const [address] of step.w) { if (address < STACK) { written.add(address); } }
  }
  const addresses = [...written].sort((a, b) => a-b);
  // co originál zapíše dřív, než to čte, v datech není: ať tam převod najde
  // totéž co originál, a ne výplň nástroje
  for (const address of addresses) {
    if (memory[address] === 0xA5 && !inData.has(address)) { memory[address] = ram[address-RAM]; }
  }
  if (process.env.PYJ_BEFORE) {
    for (let address = 0x2000; address < RAM+ram.length; address++) {
      if (!inData.has(address)) { memory[address] = ram[address-RAM]; }
    }
  }
  const shadow = memory.slice(0, VIDEO);

  let randoms = [], keys = [], delay = 0;
  logic.random = () => {
    check(randoms.length > 0, name+': převod čte R, originál v tom průchodu už ne');
    counts.randoms++;
    return randoms.length ? randoms.shift() : 0;
  };
  logic.onKey = () => {
    check(keys.length > 0, name+': převod se ptá na klávesu, originál v tom průchodu už ne');
    return keys.length ? keys.shift() : 0;
  };
  // stav uprostřed průchodu: otisk videopaměti při každém čekání na snímek
  // a při každém zpoždění závěru, otisk bloku při každém `SOUND QUEUE`
  let hashes = [];
  const videoNow = () => crc32(memory, VIDEO, 0x10000);
  logic.onDelay = (us) => { delay += us; counts.delays++; hashes.push(videoNow()); };
  const push = logic.calls.push;
  logic.calls.push = function (call) {
    if (call[0] === 0xBD19) { hashes.push(videoNow()); }
    if (call[0] === 0xBCAA) { hashes.push(crc32(memory, call[1], call[1]+9)); }
    return push.call(this, call);
  };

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
        const there = address >= RAM && address-RAM < ram.length ? ram[address-RAM] : -1;
        check(own.has(address) || memory[address] === there,
              () => what+': převod změnil '+hex(address)+' ('+hex(shadow[address])+' → '+hex(memory[address])+'), originál tam má '+hex(there));
        shadow[address] = memory[address];
      }
    }
    counts.checks += VIDEO;
    let bad = 0;
    for (let i = 0; i < video.length; i++) {
      if (memory[VIDEO+i] !== video[i]) { bad++; }
    }
    counts.checks += video.length;
    if (bad) {
      counts.diffs += bad;
      if (counts.shown++ < SHOWN) {
        const i = video.findIndex((v, k) => memory[VIDEO+k] !== v);
        console.log('  ROZDÍL: '+what+': videopaměť '+bad+' bajtů, první '+hex(VIDEO+i)+' je '+hex(memory[VIDEO+i])+', originál '+hex(video[i]));
      }
    }
    for (let pen = 0; pen < 16; pen++) {
      // pero se dvěma barvami bliká: originál ukazuje jednu z nich
      check(logic.inks[pen] === step.inks[pen] || logic.inks2[pen] === step.inks[pen],
            () => what+': pero '+pen+' je '+logic.inks[pen]+' / '+logic.inks2[pen]+', originál '+step.inks[pen]);
    }
    check(logic.border === step.border, what+': rámeček');
    check(logic.mode === step.mode, what+': režim');
    const got = logic.calls;
    check(got.length === step.c.length, () => what+': '+got.length+' volání firmwaru, originál '+step.c.length);
    for (let i = 0; i < Math.min(got.length, step.c.length); i++) {
      check(got[i].join() === step.c[i].join(),
            () => what+': volání '+i+' je '+got[i].map(hex).join(' ')+', originál '+step.c[i].map(hex).join(' '));
    }
    if (step.h) {
      check(hashes.length === step.h.length, () => what+': '+hashes.length+' stavů uprostřed průchodu, originál '+step.h.length);
      for (let i = 0; i < Math.min(hashes.length, step.h.length); i++) {
        check(hashes[i] === step.h[i], () => what+': stav '+i+' uprostřed průchodu (čekání na snímek, zvuk nebo zpoždění) jiný než originál');
      }
    }
    check(randoms.length === 0, what+': originál četl R o '+randoms.length+' víckrát');
    check(keys.length === 0, what+': originál se ptal na klávesu o '+keys.length+' víckrát');
  }

  function run(what, step, action) {
    randoms = step.r.slice();
    keys = step.k.slice();
    delay = 0;
    hashes = [];
    logic.calls.length = 0;
    try {
      action();
    } catch (error) {
      check(false, what+': '+(error && error.message || error));
      return false;
    }
    compare(what, step);
    return counts.diffs === 0 || process.env.PYJ_ALL;
  }

  if (!run(name+', start', record.start, () => logic.game33D0({pokes: record.pokes, late: record.late}))) { return; }
  for (let number = 0; number < record.passes.length; number++) {
    const step = record.passes[number];
    const what = name+', průchod '+number+' (místnost '+memory[0x4456]+', klávesy „'+step.keys+'“, '+step.at+')';
    const screen = logic.end !== null;
    // zápis do dat uprostřed záznamu (místa mimo dosah běžné hry)
    for (const [address, value] of (step.pokes || [])) {
      memory[address] = value; shadow[address] = value; ram[address-RAM] = value;
    }
    if (!run(what, step, () => { if (screen) { logic.endKey(); } else { logic.pass(); } })) { return; }
    counts.passes++;
    let waits = 0;
    for (const call of step.c) {
      if (call[0] === 0xBD19) { waits++; } else if (call[0] === 0xBB1E) { counts.tests++; } else if (call[0] === 0xBCAA) { counts.sounds++; }
    }
    counts.waits += waits;
    const at = logic.end !== null ? 'key' : (logic.arcade ? 'arcade' : 'loop');
    check(at === step.at, () => what+': převod je v „'+at+'“, originál v „'+step.at+'“');
    check(!logic.gameOver, what+': konec hry před obrazovkami konce');
    check(!logic.escaped, what+': ESC');
    if (step.at === 'arcade') { counts.arcade++; }
    if (step.at === 'key') { counts.screens++; }
    if (delay) {
      const us = delay+waits*FRAME_US;
      check(us <= step.us && us >= 0.9*step.us,
            () => what+': zpoždění a čekání na snímek dají '+us+' µs, průchod originálu trval '+step.us+' µs');
    }
  }
  if (record.end === 'title') {
    // klávesa na poslední obrazovce: originál jde na titulku
    try {
      check(logic.end === 'stats', name+': záznam došel na titulku, převod není na poslední obrazovce');
      logic.endKey();
    } catch (error) {
      check(false, name+', konec: '+(error && error.message || error));
    }
    check(logic.gameOver && logic.end === null, name+': záznam došel na titulku, převod nemá konec hry');
    // čísla pro síň slávy proti paměti originálu: kroky BCD `$24B5`–`$24B8`,
    // procenta BCD v `$24B9` (sto procent originál neukládá – jen tiskne)
    const bcd = (value) => 10*(value >> 4)+(value & 0x0F);
    let steps = 0;
    for (let address = 0x24B8; address >= 0x24B5; address--) { steps = 100*steps+bcd(ram[address-RAM]); }
    check(logic.steps === steps, () => name+': kroků '+logic.steps+', originál '+steps);
    check(logic.percent === 100 ? ram[0x24B9-RAM] <= 1 : logic.percent === bcd(ram[0x24B9-RAM]),
          () => name+': procent '+logic.percent+', originál má v $24B9 '+hex(ram[0x24B9-RAM]));
    counts.over++;
    if (logic.won) { counts.won++; }
  } else {
    check(!logic.gameOver, name+': konec hry, záznam ne');
  }
}
