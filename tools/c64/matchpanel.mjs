#!/usr/bin/env node
/**
 * Akceptace C64-M2, panel: nesené předměty, životy a sklenice mléka
 * převodem proti originálu.
 *
 *   ./tools/c64/tracepanel.py && ./tools/c64/matchpanel.mjs
 *
 * `app/c64/roomRenderer.js` proti záznamu `build/c64/panel/panel.json`, nad
 * stavem hry na začátku hlavní smyčky (místnost 1):
 *
 * - **`$7DF8`** všech 32 × 32 dvojic nesených předmětů a `FULL` / `EMPTY`
 * - **`$8ABB`** životy
 * - **sklenice** `$192C`, `$1937`, `$1997` v řadách volání od prázdné po
 *   plnou a zpět, včetně zápisů do SID
 *
 * Po každém volání celá bitmapa a barvy a každý bajt, který originál
 * zapsal jinam. `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, save, load, json, Counter } from './matchlib.mjs';

const counter = new Counter('matchpanel (C64)');
const cases = json('build/c64/panel/panel.json').cases;
const renderer = newRenderer();
renderer.start4B09();
const base = save(renderer);
const kinds = {};

for (const item of cases) {
  kinds[item.kind] = (kinds[item.kind] || 0)+1;
  let what;
  if (item.kind === 'objects' || item.kind === 'lives' || item.first) { load(renderer, base); }
  renderer.sid.length = 0;
  for (const [address, value] of item.pokes) { renderer.memory[address] = value; }
  switch (item.kind) {
    case 'objects':
      what = 'předměty '+item.first+', '+item.second+(item.pokes.length > 2 ? ' s příznakem' : '');
      renderer.objects7DF8();
      break;
    case 'lives':
      what = 'životy';
      renderer.lives8ABB();
      break;
    case 'glassEmpty':
      what = 'sklenice prázdná';
      renderer.glassEmpty192C();
      break;
    case 'glassFill':
      what = 'sklenice + '+item.amount+', krok '+item.step;
      renderer.glassFill1937(item.amount);
      break;
    case 'glassDrink':
      what = 'sklenice − '+item.amount+', krok '+item.step;
      renderer.glassDrink1997(item.amount);
      break;
    default:
      counter.check(false, 'neznámý případ '+item.kind);
      continue;
  }
  counter.screen(renderer, item.screen, what);
  counter.writes(renderer, item.writes, what);
  // třetí položka zápisu je čas v cyklech – drží ho matchsound.mjs (C64-M6)
  const sid = renderer.sid.map((write) => [write[0], write[1]]);
  counter.check(JSON.stringify(sid) === JSON.stringify(item.sid),
                () => what+': zápisy do SID '+JSON.stringify(sid)+', originál '+JSON.stringify(item.sid));
}
counter.check(kinds.objects >= 1024, 'záznam má všechny dvojice předmětů');
counter.check(kinds.glassFill > 0 && kinds.glassDrink > 0, 'záznam má sklenici');
counter.done();
