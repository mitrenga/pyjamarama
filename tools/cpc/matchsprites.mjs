#!/usr/bin/env node
/**
 * Akceptace CPC-M2, sprity a znaky: převod proti originálu.
 *
 *   ./tools/cpc/tracesprites.py && ./tools/cpc/matchsprites.mjs
 *
 * `app/cpc/roomRenderer.js` nad pamětí z `data/cpc/*.json` proti záznamu
 * `build/cpc/sprites/sprites.json`, každé volání nad stavem hry před
 * kreslením Wallyho (místnost 1):
 *
 * - **`$213F`**: všech 131 tvarů na sudém i lichém x, s šířkou 6 i 8 bajtů,
 *   v pěti maskách barvy – XOR přes obrazovku místnosti
 * - **`$5E5D`**, **`$5C68`**: každý znak, který se ve hře tiskne, oběma
 *   rutinami na sudém i lichém x
 *
 * U každého volání celá videopaměť, volání firmwaru a každý bajt, který
 * originál zapsal jinam (operandy `$2177`, `$21B7`, masky `$5F45`).
 *
 * `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { atLoop, save, load, json, Counter } from './matchlib.mjs';

const counter = new Counter('matchsprites (CPC)');
const cases = json('build/cpc/sprites/sprites.json').cases;
const renderer = atLoop();
const base = save(renderer);
const kinds = {};

for (const item of cases) {
  load(renderer, base);
  for (const [address, value] of item.pokes) { renderer.memory[address] = value; }
  kinds[item.kind] = (kinds[item.kind] || 0)+1;
  let what;
  if (item.kind === 'sprite') {
    what = 'tvar '+item.shape+' na x '+item.x+', y '+item.y+', šířka '+item.width;
    renderer.sprite213F(item.regs.A);
  } else {
    what = 'znak '+item.code+' sady $'+item.font.toString(16)+' rutinou $'+item.routine.toString(16)+' na x '+item.x;
    if (item.routine === 0x5E5D) {
      renderer.char5E5D(item.regs.A, item.regs.C, item.regs.D, item.regs.E);
    } else {
      renderer.char5C68(item.regs.A, item.regs.C, item.regs.D, item.regs.E);
    }
  }
  counter.item(renderer, item, what);
}
counter.check(kinds.sprite === 131*4+33*4, 'záznam má všech 131 tvarů ve čtyřech podobách a každý čtvrtý s různými operandy šířky');
counter.check(kinds.char >= 400, 'záznam má znaky oběma rutinami');
counter.done();
