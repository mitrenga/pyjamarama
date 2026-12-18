/**
 * Společné pro nástroje `match*` verze ZX od M2: převod rutin originálu
 * (`app/zx/roomRenderer.js`, klasický skript workeru) nad pamětí složenou
 * z `data/zx/*.json`, a porovnání s tím, co zaznamenal `trace*`.
 *
 * `PYJ_RENDERER` = jiný soubor převodu (zkouška nástroje záměrnou chybou);
 * `PYJ_LOGIC` totéž pro `app/zx/gameLogic.js`.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const require = createRequire(import.meta.url);
const loadClassicScript = require(path.join(ROOT, 'app/svision/tools/classicScript.cjs'));

export const RoomRenderer = loadClassicScript(
  process.env.PYJ_RENDERER || path.join(ROOT, 'app/zx/roomRenderer.js'));

export const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
export const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));

const DATA = ['data/zx/rooms.json', 'data/zx/sprites.json', 'data/zx/panel.json'].map(json);

/**
 * Nový převod hry (`app/zx/gameLogic.js`, M3) nad pamětí z dat, zbytek
 * `$A5` jako u `newRenderer()`. `PYJ_LOGIC` = kopie se záměrnou chybou.
 * @returns {GameLogic}
 */
export function newLogic() {
  if (!GameLogic) {
    // klasický skript čeká RoomRenderer jako globální jméno (ve workeru ho
    // tam dá importScripts)
    globalThis.RoomRenderer = RoomRenderer;
    GameLogic = loadClassicScript(process.env.PYJ_LOGIC || path.join(ROOT, 'app/zx/gameLogic.js'));
    GAME = json('data/zx/game.json');
  }
  const logic = new GameLogic(new Uint8Array(0x10000).fill(0xA5));
  for (const file of DATA.concat([GAME])) {
    logic.load(file.segments);
    for (const [address, value] of (file.operands || []).concat(file.state || [])) {
      logic.memory[address] = value;
    }
  }
  return logic;
}
let GameLogic = null;
let GAME = null;

/**
 * Nový převod celé hry (`app/zx/gameRules.js`, M4) nad pamětí z dat, zbytek
 * `$A5`. `PYJ_RULES` = kopie se záměrnou chybou.
 * @returns {GameRules}
 */
export function newRules() {
  if (!GameRules) {
    newLogic();
    globalThis.GameLogic = GameLogic;
    GameRules = loadClassicScript(process.env.PYJ_RULES || path.join(ROOT, 'app/zx/gameRules.js'));
  }
  const rules = new GameRules(new Uint8Array(0x10000).fill(0xA5));
  for (const file of DATA.concat([GAME])) {
    rules.load(file.segments);
    for (const [address, value] of (file.operands || []).concat(file.state || [])) {
      rules.memory[address] = value;
    }
  }
  return rules;
}
let GameRules = null;

/**
 * Nový převod nad pamětí z dat: úseky všech tří souborů, stav v operandech
 * a výchozí stav. **Zbytek paměti je `$A5`, ne nula** – co převod přečte
 * a v datech to není, nebo co originál vynuloval a převod ne, se tak
 * projeví jako rozdíl (worker má zbytek nulový).
 * @returns {RoomRenderer}
 */
export function newRenderer() {
  const renderer = new RoomRenderer(new Uint8Array(0x10000).fill(0xA5));
  for (const file of DATA) {
    renderer.load(file.segments);
    for (const [address, value] of (file.operands || []).concat(file.state || [])) {
      renderer.memory[address] = value;
    }
  }
  return renderer;
}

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
    }
  }

  /** celá videopaměť bajt po bajtu */
  screen(memory, expected, what) {
    for (let i = 0; i < 6912; i++) {
      this.check(memory[0x4000+i] === expected[i],
                 () => what+': $'+(0x4000+i).toString(16)+' je $'+memory[0x4000+i].toString(16)+', originál $'+expected[i].toString(16));
    }
  }

  /**
   * Všechno, co originál zapsal mimo videopaměť: převod tam musí mít totéž.
   * `skip` = adresy, které převod nemá (ukazatel zásobníku).
   */
  writes(memory, writes, what, skip = []) {
    for (const [address, value] of writes) {
      if (skip.includes(address)) { continue; }
      this.check(memory[address] === value,
                 () => what+': ($'+address.toString(16)+') je $'+memory[address].toString(16)+', originál $'+value.toString(16));
    }
  }

  done() {
    console.log(this.name+': '+this.checks+' kontrol, **'+this.diffs+' rozdílů**');
    process.exit(this.diffs ? 1 : 0);
  }
}

/** ★ `$AAEE`: sem si rutina spritu ukládá SP; převod zásobník nemá */
export const STACK_POINTER = [0xAAEE, 0xAAEF];
