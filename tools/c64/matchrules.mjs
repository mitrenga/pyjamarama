#!/usr/bin/env node
/**
 * Akceptace C64-M4 (a jádro C64-M5): celá hra převodu proti originálu **bez
 * záplat kódu**, průchod po průchodu.
 *
 *   ./tools/c64/tracerules.py && ./tools/c64/dumpgame.py && ./tools/c64/matchrules.mjs [záznam …]
 *
 * `app/c64/gameRules.js` (nad `gameLogic.js` a `roomRenderer.js`) nad pamětí
 * z `data/c64/*.json` přehrává záznamy `build/c64/rules/*.json` – originál
 * v simulátoru 6502, který běží sám: nepřátelé a zařízení místností, jídlo,
 * raketa, jízda po zábradlí, vložená hra, závěr, obrazovky konce
 * (`tools/c64/tracerules.py`):
 *
 * - **start**: bitmapa, barvy, registry VIC, ukazatele sprajtů a každý bajt,
 *   který originál do příchodu na `$4B3E` zapsal
 * - **každý průchod** hlavní smyčky `$4B3E` i smyčky vložené hry `$8CCE`:
 *   smyčka, ve které průchod začal; události v pořadí – zpoždění `$4260`,
 *   kroky rakety, kroky závěru a čekání na klávesu s otiskem obrazu (banka
 *   VIC a registry VIC), zápisy do SID (registr, bajt), bajty náhody (převod
 *   je dostává ze záznamu) – a potom **celá paměť** `$0002`–`$FFFF` bajt po
 *   bajtu a **registry VIC** `$D000`–`$D02E`
 * - **konec**: poslední průchod partie končí skokem na úvodní obrazovku
 *   originálu – převod musí ve stejném průchodu dojít na obrazovky konce
 *   (prohra / výhra), po dvou klávesách na konec, a říct stejné kroky
 *   a procenta jako originál
 * - změřené délky originálu, které převod má jako čísla (krok rakety, krok
 *   závěru, průchod vložené hry)
 *
 * Co se neporovnává: zásobník a `$0D`, `$0E` (jako `matchphysics.mjs`).
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou
 * chybou, `PYJ_SHOWN` = kolik rozdílů vypsat.
 */
import { newRules, json, Counter } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

const counter = new Counter('matchrules');
const index = json('build/c64/rules/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const { passes, games, won, arcade, kinds } = matchRecords('build/c64/rules', names, counter);

// změřené délky originálu, které má převod jako čísla (worker podle nich
// ukazuje let rakety, závěr a vloženou hru)
const Rules = newRules().constructor;
if (names.length === index.records.length) {
  counter.check(passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);
  counter.check(games === index.games && won === index.won,
                'partií do konce '+games+' ('+won+' vyhraných), záznamy mají '+index.games+' ('+index.won+')');
  counter.check(Rules.SCROLL_STEP_CYCLES === Math.round(index.scrollStepCycles),
                'krok rakety '+Rules.SCROLL_STEP_CYCLES+' cyklů, originál '+index.scrollStepCycles);
  counter.check(Rules.FINALE_STEP_CYCLES === Math.round(index.finaleStepCycles),
                'krok závěru '+Rules.FINALE_STEP_CYCLES+' cyklů, originál '+index.finaleStepCycles);
  counter.check(Rules.ARCADE_PASS_CYCLES === Math.round(index.arcadePassCycles),
                'průchod vložené hry '+Rules.ARCADE_PASS_CYCLES+' cyklů, originál '+index.arcadePassCycles);
}
console.log(names.length+' záznamů, '+passes+' průchodů ('+arcade+' vložené hry), '+games+' partií do konce ('+won+' vyhraných)');
console.log('události: '+Object.keys(kinds).sort().map((kind) => kind+' '+kinds[kind]).join(', '));
console.log('pokrytí kódu hry originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
