#!/usr/bin/env node
/**
 * `data/zx/colours.json` – barvy spritů po bodech pro `COLOURS: NO CLASH`
 * verze ZX (Wally), ve formátu editoru spritů svision (`/spriteEditor`,
 * R-068): paleta znak → barva a obrazy jako řádky znaků. Soubor upravuje
 * editor; tenhle nástroj hlídá, že **tvar je originál**:
 *
 *   ./tools/mkcolours.mjs            # zkontroluje a soubor srovná s originálem
 *   ./tools/mkcolours.mjs --check    # jen zkontroluje, nic nepíše
 *   ./tools/mkcolours.mjs --seen     # navíc: které dvojice spritů originál
 *                                    # v záznamech kreslí (≈ 5 min)
 *
 * Wally jsou dva sprity sady `$91EB` nad sebou (16 × 16, bez masky) – postava
 * 16 × 32. Které dvojice to jsou a do kterého klipu patří, říká tabulka
 * `GameLogic.WALLY_FIGURES`; klip souboru = její klíč, obraz = dvojice.
 * Ležící Wally (po ztrátě života, i když stoupá z obrazu) je druhý sprite
 * souboru, `wallyLying`: dva sprity vedle sebe, 32 × 16
 * (`GameLogic.LYING_FIGURES`).
 *
 * Bod kresby originálu, který v souboru barvu nemá, dostane barvu těla
 * (`Y` – jasně žlutá jako originál); bod, který v kresbě není, je mezera.
 * Barvy, které v souboru jsou, zůstávají. Když soubor není, vznikne celý
 * v barvě těla.
 *
 * Paleta je pevná (15 barev ZX Spectra) a znaky jsou klíče tabulky
 * `GameLogic.COLOUR_PENS`; barvy v ní jsou jen pro editor.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, json, Counter } from './matchlib.mjs';

const FILE = path.join(ROOT, 'data/zx/colours.json');
const CHECK = process.argv.includes('--check');
const BODY = 'Y';
export const COLORS = {
  ' ': false, 'Y': '#ffe15a', 'y': '#dcb533', 'W': '#ffffff', 'w': '#b8b8b8', 'R': '#fc3b34', 'r': '#b6391e',
  'M': '#fb6ee9', 'm': '#b442b4', 'G': '#53d734', 'g': '#41a329', 'C': '#4ddcfc', 'c': '#4cb7a7',
  'B': '#1e48f7', 'b': '#1435b2', 'k': '#000000'
};
// ★ sada spritů `$91EB`: 32 bajtů na sprite, dva na linku
const SPRITES = 0x91EB;

const logic = newRules();
const memory = logic.memory;
const GameLogic = Object.getPrototypeOf(Object.getPrototypeOf(logic)).constructor;
const FIGURES = GameLogic.WALLY_FIGURES;
// sprity souboru: Wally = dva sprity nad sebou, ležící Wally = dva vedle sebe
const FILE_SPRITES = {
  wally: {width: 16, height: 32, figures: FIGURES},
  wallyLying: {width: 32, height: 16, figures: GameLogic.LYING_FIGURES}
};
let wrong = 0;
const problem = (text) => { wrong++; console.log('  '+text); };

for (const ch of Object.keys(COLORS)) {
  if (ch !== ' ' && GameLogic.COLOUR_PENS[ch] === undefined) { problem(`znak palety '${ch}' není v GameLogic.COLOUR_PENS`); }
}
const old = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
if (old && JSON.stringify(old.colors) !== JSON.stringify(COLORS)) { problem('paleta souboru není paleta nástroje'); }

const sprites = {};
let points = 0, kept = 0, figures = 0;
for (const [key, {width, height, figures: table}] of Object.entries(FILE_SPRITES)) {
  const oldSprite = old && old.sprites && old.sprites[key];
  const oldClips = oldSprite && oldSprite.clips || {};
  if (old && !oldSprite) { problem(`sprite ${key} v souboru není`); }
  if (oldSprite && JSON.stringify(Object.keys(oldClips)) !== JSON.stringify(Object.keys(table))) { problem(`${key}: klipy souboru nejsou klíče tabulky`); }
  const clips = {};
  for (const [name, pairs] of Object.entries(table)) {
    const oldFrames = oldClips[name] ? oldClips[name].sprites : [];
    if (oldSprite && oldFrames.length !== pairs.length) { problem(`${key}/${name}: ${oldFrames.length} obrazů, tabulka jich má ${pairs.length}`); }
    const frames = [];
    pairs.forEach((pair, f) => {
      figures++;
      const rows = [];
      for (let y = 0; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
          // který sprite dvojice a který jeho bod
          const a = SPRITES+pair[(y >> 4)+(x >> 4)]*32+(y & 15)*2+((x & 15) >> 3);
          const was = ((oldFrames[f] || [])[y] || '')[x] || ' ';
          if ((memory[a] >> (7-(x & 7))) & 1) {
            points++;
            if (was !== ' ' && COLORS[was] !== undefined) { kept++; row += was; }
            else {
              if (oldSprite) { problem(`${key}/${name}[${f}], linka ${y}, bod ${x}: bod kresby bez barvy`); }
              row += BODY;
            }
          } else {
            if (was !== ' ') { problem(`${key}/${name}[${f}], linka ${y}, bod ${x}: barva mimo kresbu`); }
            row += ' ';
          }
        }
        rows.push(row);
      }
      frames.push(rows);
    });
    clips[name] = {type: 'sprite', sprites: frames};
  }
  const timelines = oldSprite && oldSprite.timelines
    || Object.fromEntries(Object.keys(table).map((name) => [name, [{duration: 2000, clip: name}]]));
  sprites[key] = {width: width, height: height, colourOnly: true, timelines: timelines, clips: clips};
}
const data = {colors: COLORS, sprites: sprites};
// stejný zápis jako PHP (JSON_PRETTY_PRINT), ať editor nedělá rozdíly v gitu
const text = JSON.stringify(data, null, 4)+'\n';
if (!CHECK && (!old || wrong > 0 || fs.readFileSync(FILE, 'utf8') !== text)) {
  fs.writeFileSync(FILE, text);
  console.log('zapsáno '+path.relative(ROOT, FILE));
}

if (process.argv.includes('--seen')) {
  // dvojice, které originál kreslí: záznamy přehrané převodem (ten je proti
  // originálu držený bajt po bajtu)
  const { matchRecords } = await import('./ruleslib.mjs');
  const proto = GameLogic.prototype;
  const seen = new Set();
  const draw = proto.drawAEF8;
  proto.drawAEF8 = function() { draw.call(this); seen.add(this.shown.top+','+this.shown.bottom); };
  const log = console.log;
  console.log = () => {};
  for (const dir of ['build/rules', 'build/entities']) { matchRecords(dir, json(dir+'/index.json').records, new Counter()); }
  console.log = log;
  const known = new Set(Object.values(FIGURES).flat().map((pair) => pair.join()));
  for (const pair of seen) { if (!known.has(pair)) { problem(`originál kreslí dvojici ${pair}, tabulka ji nemá`); } }
  for (const pair of known) { if (!seen.has(pair)) { problem(`dvojici ${pair} originál v záznamech nekreslí`); } }
  console.log(`  záznamy: ${seen.size} dvojic spritů, tabulka ${known.size}`);
}
console.log(`mkcolours: ${figures} postav, ${points} bodů kresby (${kept} s barvou ze souboru), ${wrong} rozdílů`);
process.exit(CHECK && wrong > 0 ? 1 : 0);
