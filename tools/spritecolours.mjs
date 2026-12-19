/**
 * Vlastní barvy nepřátel a zařízení pro `COLOURS: NO CLASH`
 * (`GameLogic.SPRITE_COLOURS` v `app/zx/gameLogic.js`): originál jim barvu
 * nedává, berou inkoust buněk, přes které jdou. Nástroj přehraje záznamy
 * `build/rules` a `build/entities` nad převodem a každému spritu spočítá,
 * v jaké barvě je po průchodech originálu nejčastěji (barva většiny jeho
 * buněk, `GameLogic.colourAt`) – tu vypíše jako tabulku k vložení. Tabulka
 * je pravidlo remaku a smí se upravit ručně.
 *
 *   node tools/spritecolours.mjs            # tabulka
 *   node tools/spritecolours.mjs --stats    # i rozložení barev a místnosti
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, Counter } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

const STATS = process.argv.includes('--stats');
const seen = {};

// po každém průchodu: sprity vrstvy, které barvu nemají, a barva jejich buněk
const Rules = newRules().constructor;
const pass = Rules.prototype.pass;
Rules.prototype.pass = function() {
  pass.call(this);
  if (this.tally === false) { return; }
  const room = this.memory[0xE538];
  this.layered.forEach((colour, key) => {
    if (colour !== null) { return; }
    const name = Math.floor(key/0x1000000).toString(16).toUpperCase();
    const item = seen[name] || (seen[name] = {colours: {}, rooms: new Set()});
    const at = this.colourAt(key & 0xFF, (key >> 8) & 0xFFFF);
    item.colours[at] = (item.colours[at] || 0)+1;
    item.rooms.add(room);
  });
};

const counter = new Counter('spritecolours');
const log = console.log;
console.log = () => {};
for (const dir of ['build/rules', 'build/entities']) {
  const names = JSON.parse(fs.readFileSync(path.join(ROOT, dir, 'index.json'), 'utf8')).records;
  matchRecords(dir, names, counter);
}
console.log = log;

const hex = (value) => '0x'+value.toString(16).toUpperCase().padStart(2, '0');
const lines = [];
for (const name of Object.keys(seen).sort((a, b) => parseInt(a, 16)-parseInt(b, 16))) {
  const item = seen[name];
  // černý inkoust není barva spritu, pokud je v obrazech i jinak
  const order = Object.keys(item.colours).map(Number).sort((a, b) => item.colours[b]-item.colours[a]);
  const best = order.find((colour) => (colour & 0x07) !== 0) ?? order[0];
  let line = "  '"+name+"': "+hex(best)+',';
  if (STATS) {
    line += '  // místnosti '+[...item.rooms].sort((a, b) => a-b).join(' ')+'; '+order.map((colour) => hex(colour)+' '+item.colours[colour]+'×').join(', ');
  }
  lines.push(line);
}
console.log(lines.join('\n'));
