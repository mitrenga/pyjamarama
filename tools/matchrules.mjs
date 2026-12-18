#!/usr/bin/env node
/**
 * Akceptace M4 (a jádro M5): celá hra převodu proti originálu **bez záplat
 * kódu**, průchod po průchodu.
 *
 *   ./tools/tracerules.py && ./tools/dumpgame.py && ./tools/matchrules.mjs [záznam …]
 *
 * `app/zx/gameRules.js` (nad `gameLogic.js` a `roomRenderer.js`) nad pamětí
 * z `data/zx/*.json` přehrává záznamy `build/rules/*.json` – originál
 * v simulátoru, který běží sám: nepřátelé a zařízení místností, jídlo,
 * raketa, zábradlí, vložená hra, závěr, obrazovky konce
 * (`tools/tracerules.py`):
 *
 * - **start**: celá videopaměť a každý bajt, který originál do příchodu na
 *   `$B33F` zapsal
 * - **každý průchod** hlavní smyčky `$B33F` i smyčky vložené hry `$F491`:
 *   smyčka, ve které průchod začal; události v pořadí – zpoždění `$AC3C`,
 *   kroky stírání, kroky rakety, kroky závěru a čekání na klávesu
 *   s otiskem videopaměti, zvuky `$AFB5` s parametry, šum `$AFE2`, zpoždění
 *   vložené hry s počtem nepřátel, bajty náhody (převod je dostává ze
 *   záznamu) – a potom **celá videopaměť a celý program** `$8200`–`$FEFF`
 *   bajt po bajtu
 * - **vrstva Wallyho** proti mazání originálu `$AE3B`
 * - **konec**: poslední průchod partie končí na titulce originálu – převod
 *   musí ve stejném průchodu dojít na obrazovky konce (prohra / výhra),
 *   po dvou klávesách na konec, a říct stejné kroky a procenta, jaké má
 *   originál v paměti
 * - změřené délky originálu, které převod má jako čísla (krok rakety,
 *   položka závěru)
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou
 * chybou.
 */
import { newRules, json, Counter } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

const counter = new Counter('matchrules');
const index = json('build/rules/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const { passes, games, won, arcade, kinds } = matchRecords('build/rules', names, counter);

// změřené délky originálu, které má převod jako čísla (worker podle nich
// ukazuje let rakety a závěr)
const Rules = newRules().constructor;
if (names.length === index.records.length) {
  counter.check(passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);
  counter.check(Rules.SCROLL_STEP_T === Math.round(index.scrollStepT),
                'krok rakety '+Rules.SCROLL_STEP_T+' T, originál '+index.scrollStepT);
  counter.check(Rules.FINALE_ITEM_T === Math.round(index.finaleItemT),
                'položka závěru '+Rules.FINALE_ITEM_T+' T, originál '+index.finaleItemT);
}
console.log(names.length+' záznamů, '+passes+' průchodů ('+arcade+' vložené hry), '+games+' partií do konce ('+won+' vyhraných)');
console.log('události: '+Object.keys(kinds).sort().map((kind) => kind+' '+kinds[kind]).join(', '));
console.log('pokrytí kódu hry originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
