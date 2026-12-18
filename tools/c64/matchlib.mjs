/**
 * Společné pro nástroje `match*` verze C64 od M2: převod rutin originálu
 * (`app/c64/roomRenderer.js`, klasický skript workeru) nad pamětí složenou
 * z `data/c64/*.json`, a porovnání s tím, co zaznamenal `trace*`.
 *
 * `PYJ_RENDERER` = jiný soubor převodu (zkouška nástroje záměrnou chybou),
 * `PYJ_STOP` = skončit na prvním rozdílu.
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

export const RoomRenderer = loadClassicScript(
  process.env.PYJ_RENDERER || path.join(ROOT, 'app/c64/roomRenderer.js'));

export const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
export const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));

const DATA = ['data/c64/rooms.json', 'data/c64/sprites.json', 'data/c64/panel.json'].map(json);
// hra (C64-M3): skripty, tabulky a výchozí hodnoty proměnných
const GAME = 'data/c64/game.json';
const START = json('build/c64/rooms/start.json');

export const BITMAP = 0xE000, MATRIX = 0xCC00, BLOCKS = 0xC000;

/**
 * Nový převod nad pamětí z dat: úseky všech tří souborů, stav v operandech,
 * start programu `$0A02` a `$4AD8` převodem (`checkStart` ho drží proti
 * stroji na `$4B09`). **Zbytek paměti je `$A5`, ne
 * nula** – co převod přečte a v datech to není, nebo co originál vynuloval
 * a převod ne, se tak projeví jako rozdíl (worker má zbytek nulový).
 * Obrazovka je ta, kterou hra na `$4B09` najde (menu originálu, které se
 * nepřevádí – `build/c64/rooms/start.json`).
 * @returns {RoomRenderer}
 */
export function newRenderer(Class = RoomRenderer, files = DATA) {
  const renderer = new Class(new Uint8Array(0x10000).fill(0xA5));
  const memory = renderer.memory;
  for (const file of files) {
    renderer.load(file.segments);
    for (const [address, value] of (file.operands || []).concat(file.state || [])) { memory[address] = value; }
  }
  // ukazatele sprajtů leží za tím, co `$41E8` maže; po zapnutí jsou nulové
  memory.fill(0, MATRIX+0x3F8, MATRIX+0x400);
  renderer.init0A02();
  renderer.game4AD8();
  const screen = bytes(START.screen);
  memory.set(screen.subarray(0, 8000), BITMAP);
  memory.set(screen.subarray(8000), MATRIX);
  return renderer;
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
  CRC_TABLE[n] = c >>> 0;
}

/**
 * CRC-32 jako `zlib.crc32` v Pythonu (nástroje `trace*` jím dělají otisk
 * obrazu); `crc` je otisk toho, co předcházelo.
 */
export function crc32(data, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < data.length; i++) { c = CRC_TABLE[(c ^ data[i]) & 0xFF] ^ (c >>> 8); }
  return ~c >>> 0;
}

let GameLogic = null;

/**
 * Nová hra (`app/c64/gameLogic.js` nad `roomRenderer.js`) nad pamětí z dat
 * včetně `data/c64/game.json`, jinak jako `newRenderer()`. `PYJ_LOGIC` =
 * jiný soubor převodu hry (zkouška nástroje záměrnou chybou).
 * @returns {GameLogic}
 */
export function newLogic() {
  if (!GameLogic) {
    // klasický skript workeru: třídu, ze které dědí, bere z globálního jména
    globalThis.RoomRenderer = RoomRenderer;
    GameLogic = loadClassicScript(process.env.PYJ_LOGIC || path.join(ROOT, 'app/c64/gameLogic.js'));
  }
  return newRenderer(GameLogic, DATA.concat([json(GAME)]));
}

let GameRules = null;

/**
 * Nová celá hra (`app/c64/gameRules.js` nad `gameLogic.js`), jinak jako
 * `newLogic()`. `PYJ_RULES` = jiný soubor převodu pravidel (zkouška nástroje
 * záměrnou chybou).
 * @returns {GameRules}
 */
export function newRules() {
  if (!GameRules) {
    globalThis.RoomRenderer = RoomRenderer;
    if (!GameLogic) {
      GameLogic = loadClassicScript(process.env.PYJ_LOGIC || path.join(ROOT, 'app/c64/gameLogic.js'));
    }
    globalThis.GameLogic = GameLogic;
    GameRules = loadClassicScript(process.env.PYJ_RULES || path.join(ROOT, 'app/c64/gameRules.js'));
  }
  return newRenderer(GameRules, DATA.concat([json(GAME)]));
}

/** kopie stavu převodu, ke které se dá vrátit */
export function save(renderer) {
  return {memory: renderer.memory.slice(), vic: renderer.vic.slice()};
}

export function load(renderer, state) {
  renderer.memory.set(state.memory);
  renderer.vic.set(state.vic);
  renderer.sid.length = 0;
}

const hex = (value) => '$'+value.toString(16).toUpperCase();

export class Counter {
  constructor(name) {
    this.name = name;
    this.checks = 0;
    this.diffs = 0;
    this.shown = 0;
  }

  check(ok, what) {
    this.checks++;
    if (!ok) {
      this.diffs++;
      if (this.shown++ < (Number(process.env.PYJ_SHOWN) || 12)) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
      // zkouška nástroje záměrnou chybou: první rozdíl stačí
      if (process.env.PYJ_STOP) { process.exit(1); }
    }
  }

  range(memory, from, expected, what) {
    for (let i = 0; i < expected.length; i++) {
      this.check(memory[from+i] === expected[i],
                 () => what+': '+hex(from+i)+' je '+hex(memory[from+i])+', originál '+hex(expected[i]));
    }
  }

  /** celá bitmapa a barvy bajt po bajtu */
  screen(renderer, expected, what) {
    const want = bytes(expected);
    this.range(renderer.memory, BITMAP, want.subarray(0, 8000), what+', bitmapa');
    this.range(renderer.memory, MATRIX, want.subarray(8000), what+', barvy');
  }

  /** registry VIC `$D000`–`$D02E` a osm ukazatelů sprajtů */
  sprites(renderer, expected, what) {
    const want = bytes(expected);
    this.range(renderer.vic, 0, want.subarray(0, 0x2F), what+', VIC');
    this.range(renderer.memory, MATRIX+0x3F8, want.subarray(0x2F), what+', ukazatele');
  }

  /** bloky sprajtů `$C000`–`$CBFF` */
  blocks(renderer, expected, what) {
    this.range(renderer.memory, BLOCKS, bytes(expected), what+', bloky');
  }

  /** všechno, co originál zapsal jinam: převod tam musí mít totéž */
  writes(renderer, writes, what, skip = []) {
    const memory = renderer.memory;
    for (const [address, value] of writes) {
      if (skip.includes(address)) { continue; }
      this.check(memory[address] === value,
                 () => what+': ('+hex(address)+') je '+hex(memory[address])+', originál '+hex(value));
    }
  }

  done() {
    console.log(this.name+': '+this.checks+' kontrol, **'+this.diffs+' rozdílů**');
    process.exit(this.diffs ? 1 : 0);
  }
}

/** stav převodu po `newRenderer()` proti stroji originálu na `$4B09` */
export function checkStart(counter) {
  const renderer = newRenderer();
  counter.range(renderer.vic, 0, Uint8Array.from(START.vic), 'start, VIC');
  counter.range(renderer.memory, MATRIX+0x3F8, Uint8Array.from(START.pointers), 'start, ukazatele');
  counter.range(renderer.memory, BLOCKS, bytes(START.blocks), 'start, bloky');
}
