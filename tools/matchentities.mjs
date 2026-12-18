#!/usr/bin/env node
/**
 * Akceptace M5: nepřátelé a zařízení místností **po druzích**, místa mimo
 * dosah běžné hry a celá dohraná hra od startu – převod proti originálu
 * **bez záplat kódu**, průchod po průchodu.
 *
 *   ./tools/traceentities.py && ./tools/matchentities.mjs [záznam …]
 *
 * `app/zx/gameRules.js` přehrává záznamy `build/entities/*.json`
 * (`tools/traceentities.py`) stejně jako `matchrules.mjs` záznamy M4
 * (`tools/ruleslib.mjs`): po každém průchodu celá videopaměť a celý program
 * `$8200`–`$FEFF`, události v pořadí, vrstva Wallyho, obrazovky konce.
 * Navíc drží, co má M5 doložit:
 *
 * - **každý druh zvlášť**: z vlastních záznamů druhu je provedená každá
 *   instrukce jeho rutin, druh má aspoň jeden dotyk s Wallym (kolize
 *   `$8470` volaná jeho rutinou – kde ji volá) a aspoň jednu ztrátu života
 * - **pokrytí instrukcí kódu nepřátel** vypsané po rutinách
 * - **místa mimo dosah běžné hry** ze zápisů do dat uprostřed záznamu
 *   (`$F3FA`, `$BDB4`) jsou provedená a převod je přehrál
 * - **celá hra od startu originálu** (`fullgame`): žádný zápis do dat,
 *   konec závěrem, převod vyhrál ve stejném průchodu
 * - **náhoda nepřátel jde z dosazeného zdroje**: táž hra se semínkem dá
 *   podruhé týž obraz, s jiným semínkem jiný; `Math.random()` převod za
 *   celý běh nezavolá
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou
 * chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, json, Counter } from './matchlib.mjs';
import { matchRecords } from './ruleslib.mjs';

const counter = new Counter('matchentities');
const all = process.argv.slice(2).length === 0;
const index = all ? json('build/entities/index.json') : {records: []};
const names = all ? index.records : process.argv.slice(2);
const hex = (n) => '$'+n.toString(16).toUpperCase().padStart(4, '0');

// převod si náhodu jinde než z dosazeného zdroje brát nesmí
let mathRandom = 0;
const realRandom = Math.random;
Math.random = () => { mathRandom++; return realRandom(); };

const { passes, games, won, arcade, kinds, pokes } = matchRecords('build/entities', names, counter);

/** otisk obrazu po každém průchodu hry se seedovaným zdrojem náhody */
function seeded(name, seed) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/entities', name+'.json'), 'utf8'));
  const logic = newRules();
  const memory = logic.memory;
  logic.startB301(record.room, record.x, record.y, () => {
    for (const [address, value] of record.pokes) { memory[address] = value; }
  });
  let state = (Math.imul(seed+1, 0x9E3779B1) >>> 0) || 1, drawn = 0;
  logic.random = () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    drawn++;
    return (state >>> 8) & 0xFF;
  };
  let h = 0x811C9DC5;
  for (const pass of record.passes) {
    if (logic.end !== null) { break; }
    logic.controls = {left: pass.keys.includes('L'), right: pass.keys.includes('R'), jump: pass.keys.includes('J')};
    logic.pass();
    for (let a = 0x4000; a < 0x5B00; a++) { h = Math.imul(h ^ memory[a], 0x01000193) >>> 0; }
  }
  return {h, drawn};
}

if (all) {
  counter.check(passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);

  // každý druh zvlášť
  console.log('\ndruh               záznamů průchodů    volání   dotyků životů  instrukcí');
  for (const kind of index.kinds) {
    console.log(kind.kind.padEnd(18)+' '+String(kind.records).padStart(7)+' '+String(kind.passes).padStart(8)+' '
                +String(kind.calls).padStart(9)+' '+String(kind.hits).padStart(8)+' '+String(kind.lost).padStart(6)
                +'  '+kind.covered+' z '+kind.instructions
                +'  ('+kind.code.map(([from, to]) => hex(from)+'–'+hex(to-1)).join(', ')+')');
    counter.check(kind.records > 0, kind.kind+': žádný záznam');
    counter.check(kind.missed.length === 0,
                  kind.kind+': neprovedené instrukce '+kind.missed.map(hex).join(' '));
    // druhy, které kolizi `$8470` nevolají (balon, výtah, pás, zámek), dotyk nemají
    counter.check(kind.calls === 0 || kind.hits > 0, kind.kind+': žádný dotyk s Wallym');
    counter.check(kind.lost > 0, kind.kind+': žádná ztráta života v jeho záznamech');
    for (const name of index.records) {
      if (index.recordKinds[name].includes(kind.kind)) {
        counter.check(fs.existsSync(path.join(ROOT, 'build/entities', name+'.json')), name+': záznam chybí');
      }
    }
  }
  for (const part of index.shared) {
    console.log(part.kind.padEnd(18)+' '.repeat(42)+'  '+part.covered+' z '+part.instructions);
    counter.check(part.missed.length === 0, part.kind+': neprovedené instrukce '+part.missed.map(hex).join(' '));
  }
  console.log('kód nepřátel celkem: '+index.enemyCovered+' z '+index.enemyInstructions+' instrukcí');
  counter.check(index.enemyCovered === index.enemyInstructions,
                'kód nepřátel: neprovedené '+index.enemyMissed.map(hex).join(' '));

  // místa mimo dosah běžné hry
  for (const [address, done] of Object.entries(index.outOfReach)) {
    counter.check(done, 'místo mimo dosah $'+address+' záznamy neprovedly');
  }
  counter.check(pokes > 0, 'žádný zápis do dat uprostřed záznamu');
  console.log('místa mimo dosah běžné hry: '+Object.keys(index.outOfReach).map((a) => '$'+a).join(', ')
              +' provedená; zápisů do dat uprostřed záznamu '+pokes);

  // celá hra od startu originálu
  const full = index.fullGame;
  counter.check(full !== null, 'záznam celé hry od startu chybí (tools/mkfullgame.py)');
  if (full) {
    const record = json('build/entities/fullgame.json');
    counter.check(record.room === 1 && record.x === null && record.pokes.length === 0
                  && record.passes.every((pass) => !pass.pokes),
                  'celá hra: start není start originálu');
    counter.check(record.end === 'title' && record.won === true, 'celá hra: originál nedohrál ('+record.end+')');
    const rooms = new Set([1]);
    const objects = new Set();
    for (const pass of record.passes) {
      for (const [address, value] of pass.writes) {
        if (address === 0xE538) { rooms.add(value); }
        if (address === 0x89D0 || address === 0x89D1) { objects.add(value); }
      }
    }
    console.log('celá hra od startu: '+record.passes.length+' průchodů, '+rooms.size+' místností, '
                +objects.size+' sebraných předmětů, ztracených životů '+full.lost+', konec závěrem');
  }

  // náhoda nepřátel z dosazeného zdroje
  for (const name of index.records.filter((n) => /^(k15_28a|k16_28a|arcade1brave|arcade4dodge)$/.test(n))) {
    const first = seeded(name, 1), again = seeded(name, 1), other = seeded(name, 2);
    counter.check(first.drawn > 0, name+': hra se semínkem si žádnou náhodu nevzala');
    counter.check(first.h === again.h && first.drawn === again.drawn, name+': táž hra s týmž semínkem dala jiný obraz');
    counter.check(first.h !== other.h, name+': jiné semínko dalo týž obraz');
  }
  counter.check(mathRandom === 0, 'převod volal Math.random() '+mathRandom+'×');
}

console.log(names.length+' záznamů, '+passes+' průchodů ('+arcade+' vložené hry), '+games+' partií do konce ('+won+' vyhraných)');
console.log('události: '+Object.keys(kinds).sort().map((kind) => kind+' '+kinds[kind]).join(', '));
counter.done();
