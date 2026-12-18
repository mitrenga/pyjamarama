#!/usr/bin/env node
/**
 * Akceptace CPC-M2, panel: převod proti originálu.
 *
 *   ./tools/cpc/tracepanel.py && ./tools/cpc/matchpanel.mjs
 *
 * `app/cpc/roomRenderer.js` nad pamětí z `data/cpc/*.json` proti záznamu
 * `build/cpc/panel/panel.json`, každé volání nad stavem hry před kreslením
 * Wallyho (místnost 1):
 *
 * - **`$43EB`**: všech 32 × 32 dvojic nesených předmětů, `FULL` / `EMPTY`
 *   podle tří příznaků
 * - **`$30FA`**, **`$30CC`**: životy; **`$2319`**: sklenice mléka
 * - **mazání** `$43C6`, `$41CF`, `$3142` nad obrazovkou hry i nad popsanou
 * - **`$5F55`**: řetězec ve volné paměti, rutina znaku a rutina opakování
 *   ve čtyřech kombinacích
 * - **`$51BD`**: stav nové hry; **`$2057`**: barvy
 *
 * U každého volání celá videopaměť, volání firmwaru v pořadí a každý bajt,
 * který originál zapsal jinam.
 *
 * `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { atLoop, save, load, json, Counter } from './matchlib.mjs';

const counter = new Counter('matchpanel (CPC)');
const cases = json('build/cpc/panel/panel.json').cases;
const renderer = atLoop();
const base = save(renderer);
const kinds = {};
const CLEAR = {0x43C6: 'clear43C6', 0x41CF: 'clear41CF', 0x3142: 'clear3142'};

for (const item of cases) {
  load(renderer, base);
  for (const [address, value] of item.pokes) { renderer.memory[address] = value; }
  kinds[item.kind] = (kinds[item.kind] || 0)+1;
  let what = item.kind;
  switch (item.kind) {
    case 'panel':
      what = 'panel s předměty '+item.first+' a '+item.second+(item.flag ? ' a příznakem $'+item.flag.toString(16) : '');
      renderer.panel43EB();
      break;
    case 'lives': renderer.lives30FA(); break;
    case 'life': renderer.life30CC(item.life); break;
    case 'glass': renderer.glass2319(); break;
    case 'clear': renderer[CLEAR[item.address]](); break;
    case 'newgame': renderer.newGame51BD(); break;
    case 'colors': renderer.colors2057(); break;
    case 'print':
      what = 'tisk sadou $'+item.font.toString(16)+' na x '+item.x+', y '+item.y;
      renderer.print5F55(item.regs.HL, item.regs.C, item.regs.D, item.regs.E);
      break;
    default: counter.check(false, 'neznámý případ '+item.kind);
  }
  counter.item(renderer, item, what);
}
counter.check(kinds.panel >= 1024 && kinds.life === 3 && kinds.clear === 6 && kinds.print >= 100, 'záznam má všechny případy');
counter.done();
