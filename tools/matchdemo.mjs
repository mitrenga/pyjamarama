#!/usr/bin/env node
/**
 * Ukázková hra originálu `$F80E` proti převodu, průchod po průchodu.
 *
 *   ./tools/tracedemo.py && ./tools/dumpgame.py && ./tools/matchdemo.mjs
 *
 * `GameRules.demoF80E` a `passF834` (`app/zx/gameRules.js`) nad pamětí
 * z `data/zx/*.json` přehrávají záznam `build/demo/demo.json` – originál
 * v simulátoru bez záplat kódu, od `$F80E` nad pamětí po nahrání, bez kláves
 * (`tools/tracedemo.py`). Drží se totéž co u `matchrules.mjs`
 * (`tools/ruleslib.mjs`): start, a po každém průchodu smyčky `$F834`
 * události v pořadí (zpoždění, kroky stírání a rakety s otiskem
 * videopaměti, zvuky, bajty náhody), celá videopaměť a celý program
 * `$8200`–`$FEFF`, vrstva Wallyho a vrstva nepřátel – a že převod skončí
 * ve stejném průchodu jako skript originálu.
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou
 * chybou.
 */
import { json, Counter } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

const counter = new Counter('matchdemo');
const index = json('build/demo/index.json');
const { passes, kinds } = matchRecords('build/demo', index.records, counter);
counter.check(passes === index.passes, 'průchodů '+passes+', záznam má '+index.passes);
console.log(passes+' průchodů ukázkové hry, '+(index.t/3500000).toFixed(2)+' s originálu');
console.log('události: '+Object.keys(kinds).sort().map((kind) => kind+' '+kinds[kind]).join(', '));
console.log('pokrytí kódu ukázky originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
