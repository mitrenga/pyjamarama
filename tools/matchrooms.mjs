#!/usr/bin/env node
/**
 * Akceptace M2, místnosti: stavba obrazovky převodem proti originálu.
 *
 *   ./tools/tracerooms.py && ./tools/matchrooms.mjs
 *
 * `app/zx/roomRenderer.js` nad pamětí z `data/zx/*.json` proti záznamu
 * `build/rooms/rooms.json`:
 *
 * - **start hry v každé z 30 místností** a ve variantách příznaků seznamu:
 *   celá videopaměť po stavbě místnosti a po panelu, a každý bajt, který
 *   originál zapsal mimo ni (stav, operandy instrukcí)
 * - **přechod do další místnosti**: videopaměť po každém z osmi kroků
 *   stírání `$E21B`, po stavbě a po panelu, a zápisy
 *
 * `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, bytes, Counter, STACK_POINTER } from './matchlib.mjs';

const counter = new Counter('matchrooms');
const cases = json('build/rooms/rooms.json').cases;
// obrazovky startu v místnosti, ze kterých vycházejí přechody
const started = {};

for (const item of cases) {
  if (item.kind === 'start') {
    const what = 'start v místnosti '+item.room+(item.flags.length ? ' s příznakem' : '');
    const renderer = newRenderer();
    const memory = renderer.memory;
    // `$B301`-`$B31E`, pak místnost a příznaky zápisem jako v záznamu
    memory[0xE538] = 1;
    renderer.setWord(0xF458, 0xF44B);
    renderer.setWord(0xF38D, 0x7A75);
    renderer.setWord(0xF38B, 0x7675);
    memory[0xF391] = 0;
    renderer.clearAFA0();
    renderer.initF178();
    memory[0xE538] = item.room;
    for (const [address, value] of item.flags) { memory[address] = value; }
    renderer.roomE539();
    counter.screen(memory, bytes(item.roomScreen), what+', po stavbě');
    renderer.printE18F(0x826C, 0, 1);
    renderer.objectsE4DF();
    renderer.livesAB6A();
    renderer.glass83C2();
    counter.screen(memory, bytes(item.screen), what+', po panelu');
    counter.writes(memory, item.writes.filter(([address]) => address !== 0xE538), what, STACK_POINTER);
    if (!item.flags.length) { started[item.room] = renderer; }
  } else {
    const what = 'přechod '+item.from+' → '+item.room;
    const renderer = started[item.from];
    const memory = renderer.memory;
    memory[0xE538] = item.room;
    const steps = [];
    renderer.onWipeStep = () => steps.push(renderer.screen());
    renderer.wipeE21B();
    counter.check(steps.length === item.wipe.length, what+': kroků stírání '+steps.length);
    item.wipe.forEach((expected, index) => {
      const shot = steps[index] || new Uint8Array(6912);
      const want = bytes(expected);
      for (let i = 0; i < 6912; i++) {
        counter.check(shot[i] === want[i], () => what+', stírání '+index+': $'+(0x4000+i).toString(16));
      }
    });
    renderer.roomE539();
    counter.screen(memory, bytes(item.roomScreen), what+', po stavbě');
    renderer.objectsE4DF();
    counter.screen(memory, bytes(item.screen), what+', po panelu');
    counter.writes(memory, item.writes, what, STACK_POINTER);
  }
}
counter.check(cases.length >= 60, 'záznam má všech 30 místností a přechodů');
counter.done();
