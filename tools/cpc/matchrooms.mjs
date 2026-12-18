#!/usr/bin/env node
/**
 * Akceptace CPC-M2, místnosti: stavba obrazovky převodem proti originálu.
 *
 *   ./tools/cpc/tracerooms.py && ./tools/cpc/matchrooms.mjs
 *
 * `app/cpc/roomRenderer.js` nad pamětí z `data/cpc/*.json` proti záznamu
 * `build/cpc/rooms/rooms.json`:
 *
 * - **start programu** `$2000`: rozbalená tabulka `$0041`–`$1F00`,
 *   videopaměť a volání firmwaru proti stroji na `$202C`
 * - **start hry v každé z 30 místností** a ve variantách příznaků seznamu:
 *   celá videopaměť po stavbě místnosti a před kreslením Wallyho, volání
 *   firmwaru v pořadí (režim, rámeček, pera) a každý bajt, který originál
 *   zapsal jinam (stav, operandy instrukcí)
 * - **místnost mimo data originálu** (prvek bez vlastní barvy, `$F4` / `$F3`
 *   uvnitř seznamu) – zápisem do volné paměti jako v záznamu
 * - **přechod do další místnosti** (`$4978`): totéž
 *
 * `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, checkStart, json, Counter } from './matchlib.mjs';

const counter = new Counter('matchrooms (CPC)');
const cases = json('build/cpc/rooms/rooms.json').cases;
const started = {};
checkStart(counter);

/** kontrola uprostřed: na místě, kde originál volá Wallyho, nebo před panelem */
function hook(renderer, name, check) {
  const original = renderer[name];
  renderer[name] = function() {
    renderer[name] = original;
    check();
    return original.apply(renderer, arguments);
  };
}

for (const item of cases) {
  let renderer, what;
  if (item.kind === 'start') {
    what = 'start v místnosti '+item.room+(item.flags.length ? ' s příznakem' : '');
    renderer = newRenderer();
    // příznaky zápisem jako v záznamu: před stavbou místnosti, po stavu nové hry
    hook(renderer, 'room4457', () => {
      for (const [address, value] of item.flags) { renderer.memory[address] = value; }
    });
    hook(renderer, 'panel43EB', () => counter.video(renderer, item.built, what+', po stavbě'));
    let end = false;
    hook(renderer, 'wally5815', () => {
      counter.item(renderer, item, what, [0x4456]);
      end = true;
    });
    renderer.start33D0(item.room);
    counter.check(end, what+': start došel k Wallymu');
    counter.check(renderer.calls.length === item.calls.length+1 && renderer.calls[item.calls.length][0] === 0xBB03,
                  what+': po Wallym KM RESET');
    if (!item.flags.length) { started[item.room] = renderer; }
  } else {
    what = 'přechod '+item.from+' → '+item.room;
    renderer = started[item.from];
    renderer.calls.length = 0;
    renderer.memory[0x4456] = item.room;
    hook(renderer, 'wally5815', () => counter.video(renderer, item.built, what+', po stavbě'));
    renderer.change4978();
    counter.item(renderer, item, what, [0x4456]);
  }
}
counter.check(cases.length >= 64, 'záznam má všech 30 místností, přechody a místnost mimo data');
counter.done();
