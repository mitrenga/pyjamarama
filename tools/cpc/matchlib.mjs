/**
 * Společné pro nástroje `match*` verze CPC od CPC-M2: převod rutin originálu
 * (`app/cpc/roomRenderer.js`, klasický skript workeru) nad pamětí složenou
 * z `data/cpc/*.json`, a porovnání s tím, co zaznamenal `trace*`.
 *
 * `PYJ_RENDERER` = jiný soubor převodu (zkouška nástroje záměrnou chybou).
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
  process.env.PYJ_RENDERER || path.join(ROOT, 'app/cpc/roomRenderer.js'));

export const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
export const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));

const DATA = ['data/cpc/rooms.json', 'data/cpc/sprites.json', 'data/cpc/panel.json'].map(json);
const START = json('build/cpc/rooms/start.json');

export const VIDEO = 0xC000, LOW = 0x0041;

/**
 * Nový převod nad pamětí z dat: úseky všech tří souborů, stav v operandech
 * a start programu `$2000` převodem (`checkStart` ho drží proti stroji na
 * `$202C`). **Zbytek paměti je `$A5`, ne nula** – co převod přečte a v datech
 * to není, nebo co originál vynuloval a převod ne, se tak projeví jako
 * rozdíl (worker má zbytek nulový).
 * @returns {RoomRenderer}
 */
export function newRenderer() {
  const renderer = new RoomRenderer(new Uint8Array(0x10000).fill(0xA5));
  const memory = renderer.memory;
  for (const file of DATA) {
    renderer.load(file.segments);
    for (const [address, value] of (file.operands || [])) { memory[address] = value; }
  }
  renderer.init2000();
  renderer.calls.length = 0;
  return renderer;
}

/** kopie stavu převodu, ke které se dá vrátit */
export function save(renderer) {
  return {memory: renderer.memory.slice(), inks: renderer.inks.slice(), mode: renderer.mode, border: renderer.border};
}

export function load(renderer, state) {
  renderer.memory.set(state.memory);
  renderer.inks = state.inks.slice();
  renderer.mode = state.mode;
  renderer.border = state.border;
  renderer.calls.length = 0;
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
      if (this.shown++ < 12) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
    }
  }

  range(memory, from, expected, what) {
    for (let i = 0; i < expected.length; i++) {
      this.check(memory[from+i] === expected[i],
                 () => what+': '+hex(from+i)+' je '+hex(memory[from+i])+', originál '+hex(expected[i]));
    }
  }

  /** celá videopaměť bajt po bajtu */
  video(renderer, expected, what) {
    this.range(renderer.memory, VIDEO, bytes(expected), what+', videopaměť');
  }

  /** volání firmwaru v pořadí: vstup a registry */
  calls(renderer, expected, what) {
    const calls = renderer.calls;
    this.check(calls.length === expected.length, what+': volání firmwaru '+calls.length+', originál '+expected.length);
    for (let i = 0; i < expected.length; i++) {
      const mine = calls[i] || [];
      this.check(mine.length === expected[i].length && expected[i].every((value, k) => value === mine[k]),
                 () => what+': volání firmwaru '+i+' je ['+mine.map(hex)+'], originál ['+expected[i].map(hex)+']');
    }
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

  /** videopaměť, volání firmwaru a zápisy jednoho případu */
  item(renderer, item, what, skip = []) {
    this.video(renderer, item.video, what);
    this.calls(renderer, item.calls, what);
    this.writes(renderer, item.writes, what, skip);
  }

  done() {
    console.log(this.name+': '+this.checks+' kontrol, **'+this.diffs+' rozdílů**');
    process.exit(this.diffs ? 1 : 0);
  }
}

/** start programu převodem proti stroji originálu na `$202C` */
export function checkStart(counter) {
  const renderer = new RoomRenderer(new Uint8Array(0x10000).fill(0xA5));
  for (const file of DATA) { renderer.load(file.segments); }
  renderer.init2000();
  counter.range(renderer.memory, LOW, bytes(START.low), 'start programu, rozbalená tabulka');
  counter.video(renderer, START.video, 'start programu');
  counter.calls(renderer, START.calls, 'start programu');
}

/** stav hry před kreslením Wallyho (`$341C`, místnost 1): odtud volají `tracesprites` a `tracepanel` */
export function atLoop() {
  const renderer = newRenderer();
  renderer.start33D0();
  renderer.calls.length = 0;
  return renderer;
}
