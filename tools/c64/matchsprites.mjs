#!/usr/bin/env node
/**
 * Akceptace C64-M2, sprity: rutiny sprajtů převodem proti originálu.
 *
 *   ./tools/c64/tracesprites.py && ./tools/c64/matchsprites.mjs
 *
 * `app/c64/roomRenderer.js` proti záznamu `build/c64/sprites/sprites.json`,
 * každé volání nad stavem hry na začátku hlavní smyčky (místnost 1):
 *
 * - **`$542D`** všech 205 tvarů do bloku sprajtu: celé bloky `$C000`–`$CBFF`
 * - **`$57B8`** všech 205 tvarů do bitmapy: celá bitmapa a barvy
 * - **`$3DF6`**, **`$3E46`** osm sprajtů × 256 poloh: registry VIC
 * - **`$42E4`** Wally: bloky, registry VIC, ukazatele
 *
 * a u každého volání každý bajt, který originál zapsal jinam.
 * `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, save, load, json, Counter } from './matchlib.mjs';

const counter = new Counter('matchsprites (C64)');
const cases = json('build/c64/sprites/sprites.json').cases;
const renderer = newRenderer();
renderer.start4B09();
const base = save(renderer);
const kinds = {};

for (const item of cases) {
  load(renderer, base);
  for (const [address, value] of item.pokes || []) { renderer.memory[address] = value; }
  kinds[item.kind] = (kinds[item.kind] || 0)+1;
  let what;
  switch (item.kind) {
    case 'copy':
      what = 'tvar '+item.shape+' do bloku '+item.block;
      renderer.copy542D(item.a, item.x, item.y);
      break;
    case 'draw':
      what = 'tvar '+item.shape+' do bitmapy '+item.col+', '+item.row;
      renderer.draw57B8(item.a, item.x, item.y);
      break;
    case 'position':
      what = 'poloha $3DF6 sprajtu '+item.sprite+' na '+item.px+', '+item.py;
      renderer.vic[0x10] = item.msb;
      renderer.position3DF6(item.sprite, item.px, item.py);
      break;
    case 'position2':
      what = 'poloha $3E46 sprajtu '+item.sprite+' na '+item.px+', '+item.py;
      renderer.vic[0x10] = item.msb;
      renderer.position3E46(item.sprite, item.px, item.py);
      break;
    case 'wally':
      what = 'Wally fáze '+item.phase+', skok '+item.jump+', bloky '+item.pair;
      renderer.wally42E4(item.x);
      break;
    default:
      counter.check(false, 'neznámý případ '+item.kind);
      continue;
  }
  counter.sprites(renderer, item.sprites, what);
  if (item.blocks) { counter.blocks(renderer, item.blocks, what); }
  if (item.screen) { counter.screen(renderer, item.screen, what); }
  counter.writes(renderer, item.writes, what);
}
counter.check(kinds.copy === 205 && kinds.draw === 205, 'záznam má všech 205 tvarů');
counter.check(kinds.position === 2048 && kinds.position2 === 2048, 'záznam má všechny polohy');
counter.check(kinds.wally >= 128, 'záznam má Wallyho');
counter.done();
