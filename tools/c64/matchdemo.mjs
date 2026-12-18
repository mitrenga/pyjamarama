#!/usr/bin/env node
/**
 * Ukázková hra originálu C64 `$50B3` proti převodu, průchod po průchodu.
 *
 *   ./tools/c64/tracedemo.py && ./tools/c64/dumpgame.py && ./tools/c64/matchdemo.mjs
 *
 * `GameRules.demo50B3` a `pass50E4` (`app/c64/gameRules.js`) nad pamětí
 * z `data/c64/*.json` přehrávají záznam `build/c64/demo/demo.json` – originál
 * v simulátoru 6502 bez záplat kódu, od čekání úvodní obrazovky, bez kláves
 * (`tools/c64/tracedemo.py`). Drží se totéž co u `matchrules.mjs`
 * (`tools/c64/ruleslib.mjs`): start (obraz, sprajty a každý bajt, který
 * originál od `$50B3` po první příchod na smyčku zapsal), a po každém
 * průchodu smyčky `$50E4` události v pořadí (zpoždění a kroky rakety
 * s otiskem obrazu, zápisy do SID, bajty náhody), celá paměť
 * `$0002`–`$FFFF` a registry VIC – a že převod skončí ve stejném průchodu
 * jako skript originálu.
 *
 * Navíc čísla, která má aplikace z originálu: čekání úvodní obrazovky
 * a průchod ukázky (`ScreenLayout.TITLE_WAIT_MS`, `DEMO_MS`) proti svědkovi
 * VICE (`build/c64/demo/vice.json`), a že ukázka nedělá žádný zvuk hry
 * (hudbu hraje přerušení – `matchsound.mjs`).
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou
 * chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { json, Counter, ROOT } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { ScreenLayout } = await import(url.pathToFileURL(process.env.PYJ_LAYOUT || path.join(ROOT, 'app/c64/screenLayout.js')));

const counter = new Counter('matchdemo');
const index = json('build/c64/demo/index.json');
const { passes, kinds } = matchRecords('build/c64/demo', index.records, counter);
counter.check(passes === index.passes, 'průchodů '+passes+', záznam má '+index.passes);
counter.check(!kinds.s, 'ukázka píše do SID: '+kinds.s+' zápisů');
// časy, které má aplikace jako čísla: ze svědka VICE (`tracedemo.py --vice`)
const VICE = 'build/c64/demo/vice.json';
if (fs.existsSync(path.join(ROOT, VICE))) {
  const vice = json(VICE);
  const ms = (cycles) => Math.round(cycles*1000/ScreenLayout.CLOCK);
  counter.check(ScreenLayout.TITLE_WAIT_MS === Math.round(ms(vice.titleCycles)/10)*10,
                'čekání úvodní obrazovky '+ScreenLayout.TITLE_WAIT_MS+' ms, VICE '+ms(vice.titleCycles));
  counter.check(ScreenLayout.DEMO_MS === ms(vice.passCyclesMedian),
                'průchod ukázky '+ScreenLayout.DEMO_MS+' ms, VICE '+ms(vice.passCyclesMedian));
  counter.check(vice.passes === index.passes, 'VICE prošel smyčkou '+vice.passes+'krát, simulátor '+index.passes);
  // simulátor nebere cykly VIC: jeho čekání je kratší, ale o jednotky procent
  const ratio = vice.titleCycles/index.titleCycles;
  counter.check(ratio > 1.03 && ratio < 1.10, 'čekání úvodní obrazovky VICE / simulátor '+ratio.toFixed(4));
  console.log('VICE: čekání úvodní obrazovky '+ms(vice.titleCycles)+' ms, průchod ukázky '+ms(vice.passCyclesMedian)
              +' ms, ukázka '+(vice.demoCycles/ScreenLayout.CLOCK).toFixed(2)+' s');
} else {
  counter.check(false, 'chybí svědek času '+VICE+' (tools/c64/tracedemo.py --vice)');
}
console.log(passes+' průchodů ukázkové hry, '+(index.cycles/985248).toFixed(2)+' s originálu v simulátoru');
console.log('události: '+Object.keys(kinds).sort().map((kind) => kind+' '+kinds[kind]).join(', '));
console.log('pokrytí kódu ukázky originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
