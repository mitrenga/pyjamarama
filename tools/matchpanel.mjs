#!/usr/bin/env node
/**
 * Akceptace M2, panel: rutiny panelu převodem proti originálu.
 *
 *   ./tools/tracepanel.py && ./tools/matchpanel.mjs
 *
 * `app/zx/roomRenderer.js` nad pamětí z `data/zx/*.json` proti záznamu
 * `build/panel/panel.json`, vždy z obrazovky po startu hry
 * (`RoomRenderer.startB301`, která musí dát obrazovku záznamu):
 *
 * - nesené předměty `$E4DF`: všech 1 024 dvojic, a nádoby (`FULL` /
 *   `EMPTY`) ve všech kombinacích příznaků
 * - životy `$AB56` / `$AB6A`, sklenice mléka `$83C2`, text panelu `$826C`
 *
 * Po každém volání celá videopaměť a každý bajt, který originál zapsal
 * jinam. `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, bytes, Counter, STACK_POINTER } from './matchlib.mjs';

const counter = new Counter('matchpanel');
const record = json('build/panel/panel.json');

const renderer = newRenderer();
const memory = renderer.memory;
renderer.startB301();
counter.screen(memory, bytes(record.base), 'obrazovka po startu hry');
const base = memory.slice();
const kinds = {};
let lifeChain = false;

for (const item of record.cases) {
  kinds[item.kind] = (kinds[item.kind] || 0)+1;
  let what = item.kind;
  switch (item.kind) {
    case 'objects':
      memory.set(base);
      memory[0x89D0] = item.pockets[0];
      memory[0x89D1] = item.pockets[1];
      for (const [address, value] of item.flags) { memory[address] = value; }
      renderer.objectsE4DF();
      what = 'předměty '+item.pockets.join(',')+' příznaky '+item.flags.map((flag) => flag[1]).join('');
      break;
    case 'life':
      // řetěz: každé volání pokračuje z obrazovky předchozího
      if (!lifeChain) { memory.set(base); lifeChain = true; }
      memory[0xAB55] = item.lives;
      renderer.lifeAB59(memory[0xAB55]);
      what = 'život '+item.lives;
      break;
    case 'lives':
      renderer.livesAB6A();
      break;
    case 'glass':
      memory.set(base);
      memory.fill(0, 0x4000, 0x5800);
      renderer.glass83C2();
      break;
    case 'text':
      memory.set(base);
      renderer.clearAFA0();
      renderer.printE18F(0x826C, 0, 1);
      break;
    default:
      counter.check(false, 'neznámý druh případu '+item.kind);
  }
  counter.screen(memory, bytes(item.screen), what);
  counter.writes(memory, item.writes, what, STACK_POINTER);
}
counter.check(kinds.objects >= 1024 && kinds.life === 6 && kinds.lives === 1 && kinds.glass === 1 && kinds.text === 1,
              'záznam má všechny druhy případů');
counter.done();
