#!/usr/bin/env node
/**
 * Akceptace CPC-M5: nepřátelé a zařízení místností **po druzích** a místa
 * mimo dosah běžné hry – převod proti originálu **bez záplat kódu**,
 * průchod po průchodu.
 *
 *   ./tools/cpc/traceentities.py && ./tools/cpc/matchentities.mjs [záznam …]
 *
 * `app/cpc/gameRules.js` přehrává záznamy `build/cpc/entities/*.json`
 * (`tools/cpc/traceentities.py`) stejně jako `matchrules.mjs` záznamy CPC-M4
 * (`tools/cpc/ruleslib.mjs` – tam je, co se po každém průchodu porovnává:
 * paměť, videopaměť, pera, volání firmwaru v pořadí, otisky uprostřed
 * průchodu, klávesy a náhoda). Navíc drží, co má CPC-M5 doložit:
 *
 * - **každý druh zvlášť**: z vlastních záznamů druhu je provedená každá
 *   instrukce jeho rutin, druh má aspoň jeden zásah Wallyho (dotyk
 *   `$2429` volaný jeho rutinou – kde ho volá) a aspoň jednu ztrátu života
 * - **pokrytí instrukcí kódu nepřátel** vypsané po rutinách; instrukce,
 *   kterou hra provést nemůže (`unreachable`), nesmí být provedená ani
 *   v záznamech
 * - **místa mimo dosah běžné hry** ze zápisů do dat uprostřed záznamu jsou
 *   provedená a převod je přehrál
 * - **celá hra od startu originálu** (`fullgame`), je-li nahraná: žádný
 *   zápis do dat, konec závěrem
 * - **náhoda nepřátel jde z dosazeného zdroje** (originál: registr R):
 *   táž hra se semínkem dá podruhé týž obraz, s jiným semínkem jiný;
 *   `Math.random()` převod za celý běh nezavolá
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou
 * chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, play, check, counts, json, newLogic } from './ruleslib.mjs';

const DIRECTORY = 'build/cpc/entities';
const all = process.argv.slice(2).length === 0;
const index = all ? json(DIRECTORY+'/index.json') : {records: []};
const names = all ? index.records : process.argv.slice(2);
const hex = (n) => '$'+n.toString(16).toUpperCase().padStart(4, '0');
// čísla kláves firmwaru podle ovládání záznamu (`tools/cpc/tracephysics.py` `KEYMAPS`)
const KEYMAPS = [{L: 34, R: 27, J: 47}, {L: 8, R: 1, J: 0}, {L: 74, R: 75, J: 76}, {L: 67, R: 59, J: 47},
                 {L: 15, R: 7, J: 0}];

// převod si náhodu jinde než z dosazeného zdroje brát nesmí
let mathRandom = 0;
const realRandom = Math.random;
Math.random = () => { mathRandom++; return realRandom(); };

for (const name of names) { play(DIRECTORY, name); }

/** otisk obrazu po každém průchodu hry se seedovaným zdrojem náhody */
function seeded(name, seed) {
  const record = json(DIRECTORY+'/'+name+'.json');
  const logic = newLogic();
  const memory = logic.memory;
  const keymap = KEYMAPS[record.keymap];
  let state = (Math.imul(seed+1, 0x9E3779B1) >>> 0) || 1, drawn = 0, held = [];
  logic.random = () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    drawn++;
    return (state >>> 8) & 0xFF;
  };
  logic.onKey = (key) => (held.includes(key) ? 1 : 0);
  logic.onDelay = () => {};
  logic.game33D0({pokes: record.pokes, late: record.late});
  let h = 0x811C9DC5;
  for (const pass of record.passes) {
    if (logic.end !== null) { break; }
    held = [...pass.keys].map((k) => keymap[k]);
    logic.calls.length = 0;
    logic.pass();
    for (let a = 0xC000; a < 0x10000; a++) { h = Math.imul(h ^ memory[a], 0x01000193) >>> 0; }
    for (let pen = 0; pen < 16; pen++) { h = Math.imul(h ^ logic.inks[pen], 0x01000193) >>> 0; }
  }
  return {h, drawn};
}

if (all) {
  check(counts.passes === index.passes, 'průchodů '+counts.passes+', záznamy mají '+index.passes);

  // každý druh zvlášť
  console.log('\ndruh             záznamů průchodů   volání  zásahů životů  instrukcí');
  for (const kind of index.kinds) {
    console.log(kind.kind.padEnd(16)+' '+String(kind.records).padStart(7)+' '+String(kind.passes).padStart(8)+' '
                +String(kind.calls).padStart(8)+' '+String(kind.hits).padStart(7)+' '+String(kind.lost).padStart(6)
                +'  '+kind.covered+' z '+kind.instructions
                +'  ('+kind.code.map(([from, to]) => hex(from)+'–'+hex(to-1)).join(', ')+')');
    check(kind.records > 0, kind.kind+': žádný záznam');
    check(kind.missed.length === 0, kind.kind+': neprovedené instrukce '+kind.missed.map(hex).join(' '));
    // druhy, které dotyk `$2429` nevolají (balony, pás, zámek), zásah nemají
    check(kind.calls === 0 || kind.hits > 0, kind.kind+': žádný zásah Wallyho');
    check(kind.lost > 0, kind.kind+': žádná ztráta života v jeho záznamech');
    for (const name of index.records) {
      if (index.recordKinds[name].includes(kind.kind)) {
        check(fs.existsSync(path.join(ROOT, DIRECTORY, name+'.json')), name+': záznam chybí');
      }
    }
  }
  for (const part of index.shared) {
    console.log(part.kind.padEnd(16)+' '.repeat(41)+'  '+part.covered+' z '+part.instructions);
    check(part.missed.length === 0, part.kind+': neprovedené instrukce '+part.missed.map(hex).join(' '));
  }
  console.log('kód nepřátel celkem: '+index.enemyCovered+' z '+index.enemyInstructions+' instrukcí');
  check(index.enemyCovered === index.enemyInstructions,
        'kód nepřátel: neprovedené '+index.enemyMissed.map(hex).join(' '));
  for (const [address, done] of Object.entries(index.unreachable)) {
    console.log('  mimo to $'+address+': instrukce, kterou hra provést nemůže');
    check(!done, 'instrukci $'+address+' záznamy provedly – není mimo hru');
  }

  // místa mimo dosah běžné hry
  for (const [address, done] of Object.entries(index.outOfReach)) {
    check(done, 'místo mimo dosah $'+address+' záznamy neprovedly');
  }
  let pokes = 0;
  for (const name of index.midRecords) {
    for (const pass of json(DIRECTORY+'/'+name+'.json').passes) { pokes += (pass.pokes || []).length; }
  }
  check(pokes > 0, 'žádný zápis do dat uprostřed záznamu');
  console.log('místa mimo dosah běžné hry: '+Object.keys(index.outOfReach).map((a) => '$'+a).join(', ')
              +' provedená; zápisů do dat uprostřed záznamu '+pokes);

  // celá hra od startu originálu
  const full = index.fullGame;
  if (full) {
    const record = json(DIRECTORY+'/fullgame.json');
    check(record.pokes.length === 1 && record.pokes[0][1] === 1 && record.late.length === 0
          && record.passes.every((pass) => !pass.pokes), 'celá hra: start není start originálu');
    check(record.end === 'title' && full.won === true, 'celá hra: originál nedohrál ('+record.end+')');
    console.log('celá hra od startu: '+record.passes.length+' průchodů, ztracených životů '+full.lost+', konec závěrem');
  } else {
    console.log('celá hra od startu: záznam není (tools/cpc/fullgame.json chybí)');
  }

  // náhoda nepřátel z dosazeného zdroje
  for (const name of index.records.filter((n) => /^(k15_28a|k16_28a|arcade1brave|arcade4dodge)$/.test(n))) {
    const first = seeded(name, 1), again = seeded(name, 1), other = seeded(name, 2);
    check(first.drawn > 0, name+': hra se semínkem si žádnou náhodu nevzala');
    check(first.h === again.h && first.drawn === again.drawn, name+': táž hra s týmž semínkem dala jiný obraz');
    check(first.h !== other.h, name+': jiné semínko dalo týž obraz');
  }
  check(mathRandom === 0, 'převod volal Math.random() '+mathRandom+'×');
}

console.log(names.length+' záznamů, '+counts.passes+' průchodů (z toho '+counts.arcade+' vložené hry a '
            +counts.screens+' obrazovek konce; '+counts.over+' partií do konce, '+counts.won+' vyhraných); '
            +counts.waits+' čekání na snímek, '+counts.tests+' dotazů na klávesu, '+counts.sounds+' zvuků, '
            +counts.randoms+' bajtů náhody');
console.log('matchentities: '+counts.checks+' kontrol, **'+counts.diffs+' rozdílů**');
process.exit(counts.diffs ? 1 : 0);
