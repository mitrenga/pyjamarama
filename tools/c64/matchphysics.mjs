#!/usr/bin/env node
/**
 * Akceptace C64-M3: hlavní smyčka převodu proti originálu, průchod po průchodu.
 *
 *   ./tools/c64/tracephysics.py && ./tools/c64/dumpgame.py && ./tools/c64/matchphysics.mjs [záznam …]
 *
 * `app/c64/gameLogic.js` nad pamětí z `data/c64/*.json` přehrává záznamy
 * `build/c64/physics/*.json` (originál v simulátoru 6502 se skriptem kláves,
 * bez nepřátel – `tools/c64/tracephysics.py`):
 *
 * - **start**: bitmapa, barvy, registry VIC, ukazatele sprajtů a každý bajt,
 *   který originál do příchodu na `$4B3E` zapsal
 * - **každý průchod**: události v pořadí – zpoždění `$4260` s otiskem obrazu
 *   (banka VIC a registry VIC), zápisy do SID (registr, bajt), bajty náhody
 *   (převod je dostává ze záznamu) – a potom **celá paměť** `$0002`–`$FFFF`
 *   bajt po bajtu proti paměti, do které se zapisuje to, co zapsal originál,
 *   a **registry VIC** `$D000`–`$D02E`
 * - **konec**: konec hry (`$4A90`) ve stejném průchodu; záznam, který končí
 *   na akci z C64-M4, ji v dalším průchodu musí zavolat
 *
 * Co se neporovnává: zásobník `$0100`–`$01FF` (převod žádný nemá) a `$0D`,
 * `$0E` – úschovna registrů X a Y, do které zpoždění `$4260` píše, co
 * v registrech zrovna je; převod registry nevede a nic je odtud nečte dřív,
 * než je zapíše.
 *
 * `PYJ_LOGIC` / `PYJ_RENDERER` = kopie převodu se záměrnou chybou,
 * `PYJ_SHOWN` = kolik rozdílů vypsat.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newLogic, json, Counter, crc32 } from './matchlib.mjs';

const counter = new Counter('matchphysics');
const index = json('build/c64/physics/index.json');
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
// co se porovnává po každém průchodu
const RANGES = [[0x0002, 0x000D], [0x000F, 0x0100], [0x0200, 0x10000]];
const SHOWN = [[0xC000, 0xCC00], [0xCC00, 0xCFE8], [0xCFF8, 0xD000], [0xE000, 0xFE00]];

/**
 * Otisk obrazu jako v tools/c64/tracephysics.py: CRC-32 toho, co VIC
 * ukazuje – bloky sprajtů, barvy, ukazatele sprajtů, bitmapa bez posledního
 * řádku – a jeho registrů.
 */
function shown(logic) {
  let crc = 0;
  for (const [from, to] of SHOWN) { crc = crc32(logic.memory.subarray(from, to), crc); }
  return crc32(logic.vic, crc);
}

const hex = (n) => '$'+n.toString(16).toUpperCase();
let passes = 0;

for (const name of names) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/c64/physics', name+'.json'), 'utf8'));
  const logic = newLogic();
  const memory = logic.memory;
  let m4 = [];
  let events = [], feed = [];
  logic.actionM4 = (action) => { m4.push(action); };
  logic.sid = {push: (...writes) => { for (const [register, value] of writes) { events.push(['s', register, value]); } },
               length: 0};
  logic.start4B09(record.room, record.x, record.y, () => {
    for (const [address, value] of record.pokes) { memory[address] = value; }
  });
  counter.screen(logic, record.start.screen, name+', start');
  counter.sprites(logic, record.start.sprites, name+', start');
  counter.writes(logic, record.start.writes, name+', start', [0x0D, 0x0E]);

  // paměť originálu: začíná pamětí převodu a dostává zápisy originálu
  const expected = memory.slice();
  const vic = logic.vic.slice();
  logic.onDelay = () => events.push(['d', shown(logic)]);
  logic.random = () => {
    const value = feed.length ? feed.shift() : -1;
    events.push(['r', value]);
    return value;
  };

  record.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    logic.controls = {left: pass.keys.includes('L'), right: pass.keys.includes('R'), jump: pass.keys.includes('J')};
    events = [];
    // náhoda ze záznamu: řádek rastru, který originál přečetl
    feed = pass.events.filter((event) => event[0] === 'r').map((event) => event[1]);
    logic.pass4B3E();
    passes++;
    counter.check(events.length === pass.events.length,
                  () => what+': událostí '+events.length+', originál '+pass.events.length);
    pass.events.forEach((event, i) => {
      const mine = events[i] || [];
      for (let k = 0; k < event.length; k++) {
        counter.check(mine[k] === event[k],
                      () => what+', událost '+i+' ('+event[0]+'): '+JSON.stringify(mine)+', originál '+JSON.stringify(event));
      }
    });
    for (const [address, value] of pass.writes) { expected[address] = value; }
    for (const [register, value] of pass.vic) { vic[register] = value; }
    for (const [from, to] of RANGES) {
      counter.checks += to-from;
      for (let a = from; a < to; a++) {
        if (memory[a] !== expected[a]) {
          counter.checks--;
          counter.check(false, what+': ('+hex(a)+') je '+hex(memory[a])+', originál '+hex(expected[a]));
          // dál s hodnotou originálu, ať se chyba nehlásí v každém průchodu
          memory[a] = expected[a];
        }
      }
    }
    for (let r = 0; r < 0x2F; r++) {
      counter.check(logic.vic[r] === vic[r],
                    () => what+': registr VIC '+hex(0xD000+r)+' je '+hex(logic.vic[r])+', originál '+hex(vic[r]));
      logic.vic[r] = vic[r];
    }
    const last = number === record.passes.length-1;
    counter.check(logic.gameOver === (last && record.end === 'gameOver'),
                  () => what+': konec hry '+logic.gameOver+', záznam končí '+record.end);
  });
  counter.check(m4.length === 0, () => name+': akce M4 '+m4+' uprostřed záznamu');
  if (record.end === 'm4') {
    // průchod, který originál nedokončil: převod musí dojít k téže akci
    m4 = [];
    logic.controls = {left: record.m4.keys.includes('L'), right: record.m4.keys.includes('R'), jump: record.m4.keys.includes('J')};
    events = [];
    feed = [];
    logic.pass4B3E();
    counter.check(m4[0] === record.m4.action, () => name+': po záznamu akce '+m4+', originál '+record.m4.action);
  }
}
counter.check(names.length < index.records.length || passes === index.passes,
              'průchodů '+passes+', záznamy mají '+index.passes);
console.log(names.length+' záznamů, '+passes+' průchodů; pokrytí kódu C64-M3 originálu '+index.covered+' z '+index.instructions+' instrukcí');
counter.done();
