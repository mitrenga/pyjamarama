#!/usr/bin/env node
/**
 * Akceptace C64-M2, místnosti: stavba obrazovky převodem proti originálu.
 *
 *   ./tools/c64/tracerooms.py && ./tools/c64/matchrooms.mjs
 *
 * `app/c64/roomRenderer.js` nad pamětí z `data/c64/*.json` proti záznamu
 * `build/c64/rooms/rooms.json`:
 *
 * - **start programu** `$0A02` a `$4AD8`: registry VIC, ukazatele a bloky
 *   sprajtů proti stroji na `$4B09`
 * - **start hry v každé z 30 místností** a ve variantách příznaků seznamu:
 *   celá bitmapa a barvy po stavbě místnosti a na začátku hlavní smyčky,
 *   registry VIC a ukazatele sprajtů, a každý bajt, který originál zapsal
 *   jinam (stav, nulová stránka, operandy instrukcí, bloky sprajtů)
 * - **přechod do další místnosti** (`$458D`, `$4558`): totéž
 *
 * `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, checkStart, json, Counter } from './matchlib.mjs';

const counter = new Counter('matchrooms (C64)');
const cases = json('build/c64/rooms/rooms.json').cases;
const started = {};
checkStart(counter);

/** stavba místnosti s kontrolou uprostřed: `$4558` po `$1F18` */
function entry(renderer, item, what) {
  const wally = renderer.wally42E4;
  renderer.wally42E4 = function(x) {
    counter.screen(renderer, item.built.screen, what+', po stavbě');
    counter.sprites(renderer, item.built.sprites, what+', po stavbě');
    renderer.wally42E4 = wally;
    renderer.wally42E4(x);
  };
  renderer.entry4558();
}

for (const item of cases) {
  let renderer, what;
  if (item.kind === 'start') {
    what = 'start v místnosti '+item.room+(item.flags.length ? ' s příznakem' : '');
    renderer = newRenderer();
    const memory = renderer.memory;
    // `$4B09`–`$4B31` jako `start4B09`, pak místnost a příznaky zápisem jako v záznamu
    memory[0x1C] = 1;
    renderer.clear4168(1, 0x80, 0);
    renderer.newGame8A89();
    memory[0x0B] = 0x29;
    memory[0x0C] = 0x48;
    memory[0x8C84] = 1;
    renderer.print3D37(1, 0);
    renderer.lives8ABB();
    renderer.glassEmpty192C();
    memory[0x13] = 0x62;
    memory[0x14] = 0x98;
    memory[0x1C] = item.room;
    for (const [address, value] of item.flags) { memory[address] = value; }
    renderer.enter458D();
    entry(renderer, item, what);
    memory[0x87B3] = 0;
    // totéž jedním voláním, jak to dělá worker
    const whole = newRenderer();
    for (const [address, value] of item.flags) { whole.memory[address] = value; }
    if (!item.flags.length) {
      whole.start4B09(item.room);
      counter.check(Buffer.compare(whole.memory, memory) === 0 && Buffer.compare(whole.vic, renderer.vic) === 0,
                    what+': start4B09 dá totéž co kroky');
      started[item.room] = renderer;
    }
  } else {
    what = 'přechod '+item.from+' → '+item.room;
    renderer = started[item.from];
    renderer.memory[0x1C] = item.room;
    renderer.enter458D();
    entry(renderer, item, what);
  }
  counter.screen(renderer, item.end.screen, what);
  counter.sprites(renderer, item.end.sprites, what);
  counter.writes(renderer, item.writes.filter(([address]) => address !== 0x1C), what);
}
counter.check(cases.length >= 60, 'záznam má všech 30 místností a přechodů');
counter.done();
