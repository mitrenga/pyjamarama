#!/usr/bin/env node
/**
 * Akceptace C64-M6: zvuk převodu proti originálu **zápis po zápisu do
 * registrů SID s časem v cyklech**.
 *
 *   ./tools/c64/tracesound.py && ./tools/c64/dumpsound.py && ./tools/c64/matchsound.mjs [záznam …]
 *
 * ★ Zvuk originálu C64 jsou jen zápisy do SID – čip hraje sám a hlavní
 * smyčku zvuk nedrží. Dvě části:
 *
 * **Efekty hry.** `app/c64/gameRules.js` (nad `gameLogic.js`
 * a `roomRenderer.js`) přehrává záznamy `build/c64/sound/*.json` – partie
 * originálu bez záplat kódu, druhý průchod záznamů C64-M4
 * (`tools/c64/tracesound.py`) – a po každém průchodu se drží:
 *
 * - **kolik zápisů** do SID průchod měl
 * - u každého **registr, bajt a čas**: cykly od předchozího zápisu téhož
 *   efektu. Efekt = zápisy, mezi kterými je v originálu méně než `GROUP`
 *   cyklů (jedno místo kódu, šest nebo sedm zápisů); první zápis efektu má
 *   v převodu čas 0 a kde v průchodu originál efekt dělá, se **neporovnává**
 *   – převod cykly průchodu nepočítá, worker dává efekty na začátek snímku
 *   (nástroj vypíše, kde v průchodu je originál má)
 * - počet událostí průchodu (zpoždění, kroky, náhoda – jejich obsah a celou
 *   paměť drží `matchrules` / `matchentities`)
 * - zápisy `$4AD8` před startem hry proti stroji (`chip.json`)
 *
 * **Hudba úvodu** (`app/c64/titleTune.js` proti `build/c64/sound/tune.json`
 * – start `$0A6F` a obsluha IRQ `$0AB4` volané v simulátoru): každý zápis
 * (cyklus od vstupu, registr, bajt) a délka každého volání, přes celou
 * melodii do zopakování stavu přehrávače; perioda přerušení. Je-li svědek
 * z VICE (`tracesound.py --vice` → `vice.json`): perioda přerušení změřená
 * ve VICE a bajty každého přerušení proti přehrávači (časy uvnitř obsluhy
 * ne – ve stroji bere procesoru cykly VIC, simulátor to nemodeluje).
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` / `PYJ_TUNE` = kopie se
 * záměrnou chybou (`PYJ_TUNE` musí ležet v projektu – ES modul).
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, json, Counter } from './matchlib.mjs';

const { TitleTune } = await import(process.env.PYJ_TUNE || path.join(ROOT, 'app/c64/titleTune.js'));

const counter = new Counter('matchsound');
const DIR = 'build/c64/sound';
// seznam záznamů vzniká až na konci `tracesound.py`; vyjmenované záznamy jdou i bez něj
const index = fs.existsSync(path.join(ROOT, DIR, 'index.json')) ? json(DIR+'/index.json') : {records: [], passes: 0};
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const SOUND = json('data/c64/sound.json');
// zápisy dál od sebe než tolik cyklů jsou dva efekty
const GROUP = 64;
const CLOCK = 985248;

const hex = (n, width = 2) => '$'+n.toString(16).toUpperCase().padStart(width, '0');
const VOICE = (register) => register < 7 ? 1 : register < 14 ? 2 : register < 21 ? 3 : 0;

// --- efekty hry ---------------------------------------------------------

// `$4AD8` před startem hry: tři hlasy zticha (převod ho volá v `newRules()`)
const START = json(DIR+'/chip.json');
{
  const logic = newRules();
  let cycle = 0;
  const mine = logic.sid.map((write) => { cycle += write[2]; return [cycle, write[0], write[1]]; });
  counter.check(JSON.stringify(mine) === JSON.stringify(START.game),
                () => 'zápisy $4AD8: '+JSON.stringify(mine)+', originál '+JSON.stringify(START.game));
}

let passes = 0, written = 0, effects = 0, loud = 0, several = 0;
const kinds = new Map();
for (const name of names) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, DIR, name+'.json'), 'utf8'));
  const logic = newRules();
  const memory = logic.memory;
  logic.sid = [];
  logic.start4B09(record.room, record.x, record.y, () => {
    for (const [address, value] of record.pokes) { memory[address] = value; }
  });
  counter.check(logic.sid.length === 0, () => name+': start hry píše do SID '+JSON.stringify(logic.sid));
  let events, feed;
  const count = () => { events++; };
  logic.onDelay = count;
  logic.onScrollStep = count;
  logic.onFinaleStep = count;
  logic.onKeyWait = count;
  logic.random = () => { events++; return feed.length ? feed.shift() : -1; };

  record.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    logic.controls = {left: pass.keys.includes('L'), right: pass.keys.includes('R'), jump: pass.keys.includes('J')};
    for (const [address, value] of pass.pokes || []) { memory[address] = value; }
    events = 0;
    feed = pass.events.filter((event) => event[0] === 'r').map((event) => event[1]);
    logic.sid = [];
    logic.pass();
    passes++;
    const mine = logic.sid;
    if (logic.end !== null) {
      // ★ `$51D0` dvakrát: obrazovky konce, pak úvodní obrazovka
      logic.endKey();
      logic.endKey();
    }
    // události bez zápisů do SID (ty jsou tady zvlášť, s časem)
    const others = pass.events.filter((event) => event[0] !== 's').length;
    counter.check(events === others, () => what+': událostí '+events+', originál '+others);
    // [cyklus od začátku průchodu, registr, bajt, adresa další instrukce] × n
    const heard = pass.sound;
    counter.check(mine.length === heard.length/4, () => what+': zápisů do SID '+mine.length+', originál '+heard.length/4);
    let started = 0, site = null, kind = null;
    for (let i = 0; i < heard.length; i += 4) {
      const n = i/4;
      const since = i ? heard[i]-heard[i-4] : Infinity;
      const gap = since < GROUP ? since : 0;
      if (gap === 0) {
        // nový efekt: místo kódu = adresa jeho prvního zápisu
        started++;
        effects++;
        site = hex(heard[i+3]-3, 4);
        kind = kinds.get(site) || {count: 0, voice: VOICE(heard[i+1]), writes: 0, min: Infinity, max: 0, gaps: []};
        kind.count++;
        kind.writes = 0;
        kind.min = Math.min(kind.min, heard[i]);
        kind.max = Math.max(kind.max, heard[i]);
        kinds.set(site, kind);
      }
      kind.gaps[kind.writes++] = gap;
      written++;
      const write = mine[n];
      if (!write) { continue; }
      const label = what+', zápis '+n+' ('+site+')';
      counter.check(write[0] === heard[i+1], () => label+': registr '+hex(write[0])+', originál '+hex(heard[i+1]));
      counter.check(write[1] === heard[i+2], () => label+': bajt '+hex(write[1])+', originál '+hex(heard[i+2]));
      counter.check(write[2] === gap, () => label+': '+write[2]+' cyklů od předchozího, originál '+gap);
    }
    if (started) { loud++; }
    if (started > 1) { several++; }
  });
}

// --- hudba úvodu --------------------------------------------------------

/** jedno volání: zápisy a délka proti originálu */
function compare(what, mine, writes, length) {
  counter.check(mine.length === length, () => what+': délka '+mine.length+' cyklů, originál '+length);
  counter.check(mine.writes.length === writes.length,
                () => what+': zápisů '+mine.writes.length/3+', originál '+writes.length/3);
  for (let i = 0; i < writes.length; i += 3) {
    counter.check(mine.writes[i] === writes[i], () => what+', zápis '+i/3+': cyklus '+mine.writes[i]+', originál '+writes[i]);
    counter.check(mine.writes[i+1] === writes[i+1],
                  () => what+', zápis '+i/3+': registr '+hex(mine.writes[i+1] || 0)+', originál '+hex(writes[i+1]));
    counter.check(mine.writes[i+2] === writes[i+2],
                  () => what+', zápis '+i/3+': bajt '+hex(mine.writes[i+2] || 0)+', originál '+hex(writes[i+2]));
  }
}

const TUNE = json(DIR+'/tune.json');
const player = new TitleTune(SOUND.tune);
compare('start $0A6F', player.init(), TUNE.init.writes, TUNE.init.length);
let tuneWrites = 0;
const states = [];
TUNE.irqs.forEach((irq, n) => {
  states.push(JSON.stringify([player.index, player.counter]));
  compare('obsluha $0AB4 číslo '+n, player.irq(), irq.slice(1), irq[0]);
  tuneWrites += (irq.length-1)/3;
});
// stav přehrávače se po melodii zopakuje tam, kde originálu
const [loopFrom, loopTo] = TUNE.loop;
counter.check(JSON.stringify([player.index, player.counter]) === states[loopFrom],
              'stav přehrávače po '+loopTo+' přerušeních není stav po '+loopFrom);
counter.check(TUNE.irqs.length === loopTo, 'záznam má '+TUNE.irqs.length+' přerušení, smyčka končí na '+loopTo);
// start hry (stroj): úvod začíná zápisy `$0A6F`
const startWrites = player.init().writes;
for (let i = 0; i < startWrites.length; i += 3) {
  const pair = START.title[i/3] || [];
  counter.check(pair[0] === startWrites[i+1] && pair[1] === startWrites[i+2],
                () => 'úvod, zápis '+i/3+': '+JSON.stringify(pair)+', převod '+startWrites.slice(i+1, i+3));
}
// skript pro `ChipStream`: první snímek start, pak přerušení po snímku
{
  const again = new TitleTune(SOUND.tune);
  const frames = again.script(200, true);
  const check = new TitleTune(SOUND.tune);
  const init = check.init().writes;
  counter.check(frames.length === 202, 'skript: snímků '+frames.length);
  counter.check(JSON.stringify(frames[0].flat()) === JSON.stringify(init), 'skript: první snímek není start $0A6F');
  for (let n = 0; n < 200; n++) {
    counter.check(JSON.stringify(frames[n+1].flat()) === JSON.stringify(check.irq().writes), () => 'skript: snímek '+(n+1));
  }
  counter.check(frames[201].some((write) => write[1] === 0x18 && write[2] === 0), 'skript: konec nestahuje hlasitost');
}
// perioda přerušení: časovač A CIA 1 podteče jednou za záchytný registr + 1
counter.check(player.period === TUNE.timer+1, 'perioda '+player.period+', časovač má '+TUNE.timer);

let witness = 'svědek z VICE chybí (tools/c64/tracesound.py --vice)';
if (fs.existsSync(path.join(ROOT, DIR, 'vice.json'))) {
  const vice = json(DIR+'/vice.json');
  const entries = vice.entries;
  const mean = (entries[entries.length-1]-entries[0])/(entries.length-1);
  counter.check(Math.abs(mean-player.period) < 0.01, 'perioda přerušení ve VICE '+mean.toFixed(3)+' cyklů, převod '+player.period);
  const fresh = new TitleTune(SOUND.tune);
  let at = 0;
  const take = (until) => {
    const out = [];
    while (at < vice.writes.length && vice.writes[at][0] < until) { out.push(vice.writes[at].slice(1)); at++; }
    return JSON.stringify(out);
  };
  const pairs = (writes) => {
    const out = [];
    for (let i = 0; i < writes.length; i += 3) { out.push([writes[i+1], writes[i+2]]); }
    return JSON.stringify(out);
  };
  counter.check(take(entries[0]) === pairs(fresh.init().writes), 'VICE: zápisy startu $0A6F');
  entries.forEach((entry, n) => {
    const mine = pairs(fresh.irq().writes);
    const theirs = take(n+1 < entries.length ? entries[n+1] : Infinity);
    counter.check(mine === theirs, () => 'VICE, přerušení '+n+': '+theirs+', převod '+mine);
  });
  witness = 'svědek VICE: '+entries.length+' přerušení ('+(entries.length*player.period/CLOCK).toFixed(1)+' s), '
            +vice.writes.length+' zápisů, perioda '+mean.toFixed(3)+' cyklů';
}

if (names.length === index.records.length) {
  counter.check(passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);
}
console.log('efekty hry (místo kódu, hlas: kolikrát, cykly mezi zápisy, kde v průchodu originálu začínají):');
[...kinds.entries()].sort((a, b) => b[1].count-a[1].count).forEach(([site, kind]) => {
  console.log('  '+site+'  hlas '+kind.voice+String(kind.count).padStart(8)+'×  '+kind.gaps.slice(1).join(' ').padEnd(14)
              +' cyklus '+kind.min+'–'+kind.max);
});
console.log(names.length+' záznamů, '+passes+' průchodů, '+effects+' efektů, '+written+' zápisů do SID; průchodů se zvukem '
            +loud+', s více efekty '+several);
console.log('hudba úvodu: start $0A6F '+TUNE.init.writes.length/3+' zápisů, '+TUNE.irqs.length+' přerušení ('
            +(loopTo-loopFrom)+' do zopakování = '+((loopTo-loopFrom)*player.period/CLOCK).toFixed(2)+' s), '+tuneWrites
            +' zápisů; perioda '+player.period+' cyklů = '+(CLOCK/player.period).toFixed(3)+' Hz');
console.log(witness);
counter.done();
