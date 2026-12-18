#!/usr/bin/env node
/**
 * Akceptace CPC-M4: celá hra převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/cpc/tracerules.py && ./tools/cpc/dumpgame.py && ./tools/cpc/matchrules.mjs [záznam …]
 *
 * Záznamy `build/cpc/rules/*.json` (originál **bez záplat kódu**) přehrává
 * `tools/cpc/ruleslib.mjs` – tam je, co se porovnává. Navíc: časy zpoždění
 * závěru v převodu (`GameRules.BEEP_US`, `TICK_US`) proti změřeným
 * v `build/cpc/rules/index.json`.
 */
import { play, check, counts, json, GameRules } from './ruleslib.mjs';

const index = json('build/cpc/rules/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
for (const name of names) { play('build/cpc/rules', name); }
check(names.length < index.records.length || counts.passes === index.passes,
      'průchodů '+counts.passes+', záznamy mají '+index.passes);
check(GameRules.BEEP_US === index.beepUs, 'GameRules.BEEP_US '+GameRules.BEEP_US+', změřeno '+index.beepUs);
check(GameRules.TICK_US === index.tickUs, 'GameRules.TICK_US '+GameRules.TICK_US+', změřeno '+index.tickUs);
console.log(names.length+' záznamů, '+counts.passes+' průchodů (z toho '+counts.arcade+' vložené hry a '
            +counts.screens+' obrazovek konce; '+counts.over+' partií do konce, '+counts.won+' vyhraných); '
            +counts.waits+' čekání na snímek, '+counts.tests+' dotazů na klávesu, '+counts.sounds+' zvuků, '
            +counts.randoms+' bajtů náhody, '+counts.delays+' zpoždění');
console.log('pokrytí kódu hry originálu '+index.covered+' z '+index.instructions+' instrukcí');
console.log('matchrules: '+counts.checks+' kontrol, **'+counts.diffs+' rozdílů**');
process.exit(counts.diffs ? 1 : 0);
