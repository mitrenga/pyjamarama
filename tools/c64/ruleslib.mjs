/**
 * Společné pro `tools/c64/matchrules.mjs` (C64-M4) a `matchentities.mjs`
 * (C64-M5): záznamy originálu z `tools/c64/tracerules.py` přehrané převodem
 * `app/c64/gameRules.js`, průchod po průchodu.
 *
 * Co se u každého záznamu drží, popisuje `matchrules.mjs`. Navíc: průchod
 * se zápisy nástroje do dat (`pass.pokes`, C64-M5 – místa mimo dosah běžné
 * hry) dostane tytéž zápisy před svým provedením.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, crc32 } from './matchlib.mjs';

// co se porovnává po každém průchodu: celá paměť bez zásobníku a bez
// úschovny registrů X a Y (`$0D`, `$0E` – viz matchphysics.mjs)
const RANGES = [[0x0002, 0x000D], [0x000F, 0x0100], [0x0200, 0x10000]];
const SHOWN = [[0xC000, 0xCC00], [0xCC00, 0xCFE8], [0xCFF8, 0xD000], [0xE000, 0xFE00]];

/** otisk obrazu jako v tools/c64/tracephysics.py */
function shown(logic) {
  let crc = 0;
  for (const [from, to] of SHOWN) { crc = crc32(logic.memory.subarray(from, to), crc); }
  return crc32(logic.vic, crc);
}

const hex = (n) => '$'+n.toString(16).toUpperCase();

const bcd = (memory) => {
  let steps = 0;
  for (let i = 3; i >= 0; i--) { steps = steps*100+(memory[0x4C48+i] >> 4)*10+(memory[0x4C48+i] & 15); }
  return steps;
};

/**
 * Přehraje záznamy `names` z adresáře `dir` (od kořene projektu).
 * @returns {{passes, games, won, arcade, kinds, pokes}} počty
 */
export function matchRecords(dir, names, counter) {
  let passes = 0, games = 0, won = 0, arcade = 0, pokes = 0;
  const kinds = {};
  for (const name of names) {
    const record = JSON.parse(fs.readFileSync(path.join(ROOT, dir, name+'.json'), 'utf8'));
    const logic = newRules();
    const memory = logic.memory;
    let events = [], feed = [];
    logic.sid = {push: (...writes) => { for (const [register, value] of writes) { events.push(['s', register, value]); } },
                 length: 0};
    if (record.demo) {
      // ukázková hra originálu (tools/c64/tracedemo.py): start `$50B3` nad
      // obrazem úvodní obrazovky, který na něm originál nechal
      const before = Uint8Array.from(Buffer.from(record.before.screen, 'base64'));
      memory.set(before.subarray(0, before.length-1000), 0xE000);
      memory.set(before.subarray(before.length-1000), 0xCC00);
      logic.demo50B3();
    } else {
      logic.start4B09(record.room, record.x, record.y, () => {
        for (const [address, value] of record.pokes) { memory[address] = value; }
      });
    }
    counter.screen(logic, record.start.screen, name+', start');
    counter.sprites(logic, record.start.sprites, name+', start');
    counter.writes(logic, record.start.writes, name+', start', [0x0D, 0x0E]);

    // paměť originálu: začíná pamětí převodu a dostává zápisy originálu
    const expected = memory.slice();
    const vic = logic.vic.slice();
    logic.onDelay = () => events.push(['d', shown(logic)]);
    logic.onScrollStep = () => events.push(['c', shown(logic)]);
    logic.onFinaleStep = () => events.push(['f', shown(logic)]);
    logic.onKeyWait = () => events.push(['k', shown(logic)]);
    logic.random = () => {
      // řádek rastru, který originál přečetl; když ho převod chce a originál
      // ho nečetl, je to rozdíl v událostech
      const value = feed.length ? feed.shift() : -1;
      events.push(['r', value]);
      return value;
    };

    record.passes.forEach((pass, number) => {
      const what = name+', průchod '+number;
      const last = number === record.passes.length-1;
      logic.controls = {left: pass.keys.includes('L'), right: pass.keys.includes('R'), jump: pass.keys.includes('J')};
      for (const [address, value] of pass.pokes || []) {
        // zápis nástroje do dat před průchodem (C64-M5)
        memory[address] = value;
        expected[address] = value;
        pokes++;
      }
      events = [];
      feed = pass.events.filter((event) => event[0] === 'r').map((event) => event[1]);
      const loop = logic.demo ? 'd' : (logic.arcade ? 'a' : 'm');
      counter.check(loop === pass.loop, () => what+': smyčka '+loop+', originál '+pass.loop);
      if (pass.loop === 'a') { arcade++; }
      logic.pass();
      passes++;
      counter.check(!!logic.demoOver === (last && record.end === 'demo'),
                    () => what+': konec ukázky '+logic.demoOver+', záznam končí '+record.end);
      const ends = last && record.end === 'title';
      counter.check((logic.end !== null) === ends,
                    () => what+': obrazovky konce '+logic.end+', záznam končí '+record.end);
      if (logic.end !== null) {
        // ★ `$51D0` dvakrát: po textu kroky a procenta, po nich úvodní obrazovka
        counter.check(logic.won === record.won, () => what+': výhra '+logic.won+', originál '+record.won);
        logic.endKey();
        counter.check(logic.end === 'stats' && !logic.gameOver, () => what+': po první klávese '+logic.end);
        // co obrazovka říká, proti originálu: kroky `$4C48`, procenta z `$4CAE`
        const steps = bcd(memory);
        counter.check(steps === record.steps, () => what+': kroků v paměti '+steps+', originál '+record.steps);
        counter.check(logic.result && logic.result.steps === record.steps && logic.result.percent === record.percent,
                      () => what+': výsledek '+JSON.stringify(logic.result)+', originál '+record.steps+' kroků a '+record.percent+' %');
        logic.endKey();
        counter.check(logic.end === 'title' && logic.gameOver, () => what+': po druhé klávese '+logic.end);
        games++;
        if (logic.won) { won++; }
      } else {
        counter.check(!logic.gameOver, () => what+': konec hry uprostřed záznamu');
      }
      counter.check(events.length === pass.events.length,
                    () => what+': událostí '+events.length+', originál '+pass.events.length
                          +' ('+events.map((e) => e[0]).join('').slice(0, 60)+' / '+pass.events.map((e) => e[0]).join('').slice(0, 60)+')');
      pass.events.forEach((event, i) => {
        const mine = events[i] || [];
        kinds[event[0]] = (kinds[event[0]] || 0)+1;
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
    });
  }
  return {passes, games, won, arcade, kinds, pokes};
}
