#!/usr/bin/env node
/**
 * Akceptace M6: zvuk převodu proti originálu **zápis po zápisu na port
 * `$FE` v T-stavech**.
 *
 *   ./tools/tracesound.py && ./tools/dumpsound.py && ./tools/matchsound.mjs [záznam …]
 *
 * `app/zx/gameRules.js` (nad `gameLogic.js`) přehrává záznamy
 * `build/sound/*.json` – partie originálu bez záplat kódu, druhý průchod
 * záznamů M4 a celá dohraná hra (`tools/tracesound.py`) – a po každém
 * průchodu se drží:
 *
 * - **kolik volání zvuku** průchod měl a **které** každé je: efekt `$AFB5`
 *   s BC, DE, HL, nebo šum `$AFE2` s ukazatelem `($AFE0)`
 * - **každý zápis** volání: čas od první instrukce rutiny a bajt
 * - **délka volání** v T-stavech (o tolik originál stojí)
 * - počet událostí průchodu (zpoždění, kroky, náhoda – jejich obsah a celou
 *   paměť drží `matchrules` / `matchentities`)
 *
 * Šum čte bajty programu: data hry a její stav má převod sám, bajty
 * instrukcí (v `data/zx/sound.json` jen adresy, remake tam má vlastní
 * výplň) dodá `build/sound/noise.json`.
 *
 * Mimo hru (`app/zx/titleTune.js` proti `build/sound/tune.json`): úvodní
 * melodie `$F678` a pípnutí `$B499` – každý zápis a délka; ukázka dialogu
 * SOUNDS je začátek melodie.
 *
 * Vypíše přehled efektů (parametry, délka, kolikrát) a kolik průchodů má
 * zvuk delší než tik remaku.
 *
 * `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_TUNE` = kopie se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, RoomRenderer, newRules, json, bytes, Counter } from './matchlib.mjs';

const { TitleTune } = await import(process.env.PYJ_TUNE || path.join(ROOT, 'app/zx/titleTune.js'));

const counter = new Counter('matchsound');
// seznam záznamů vzniká až na konci `tracesound.py`; vyjmenované záznamy jdou i bez něj
const index = fs.existsSync(path.join(ROOT, 'build/sound/index.json')) ? json('build/sound/index.json') : {records: [], passes: 0};
const names = process.argv.slice(2).length ? process.argv.slice(2) : index.records;
const SOUND = json('data/zx/sound.json');
const NOISE = json('build/sound/noise.json');
const noise = bytes(NOISE.bytes);
const PASS_T = 30*3500;

const hex = (n, width = 4) => '$'+n.toString(16).toUpperCase().padStart(width, '0');

/** jedno volání: zápisy a délka proti originálu */
function compare(what, mine, writes, length) {
  counter.check(mine.length === length, () => what+': délka '+mine.length+' T, originál '+length);
  counter.check(mine.writes.length === writes.length,
                () => what+': zápisů '+mine.writes.length/2+', originál '+writes.length/2);
  for (let i = 0; i < writes.length; i += 2) {
    counter.check(mine.writes[i] === writes[i], () => what+', zápis '+i/2+': čas '+mine.writes[i]+', originál '+writes[i]);
    counter.check(mine.writes[i+1] === writes[i+1],
                  () => what+', zápis '+i/2+': bajt '+hex(mine.writes[i+1] || 0, 2)+', originál '+hex(writes[i+1], 2));
  }
}

let passes = 0, effects = 0, noises = 0, written = 0, soundT = 0, passT = 0, long = 0, longest = 0;
const kinds = new Map();
for (const name of names) {
  const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/sound', name+'.json'), 'utf8'));
  const logic = newRules();
  const memory = logic.memory;
  // bajty šumu: data ze souboru zvuku, v úsecích instrukcí originál
  logic.load(SOUND.segments);
  for (const filler of SOUND.filler) {
    const from = RoomRenderer.address(filler.key);
    for (let a = from; a < from+filler.length; a++) { memory[a] = noise[a-NOISE.address]; }
  }
  logic.startB301(record.room, record.x, record.y, () => {
    for (const [address, value] of record.pokes) { memory[address] = value; }
  });
  const run = {t: 0, writes: []};
  logic.beeper = run;
  let calls, events, feed;
  const count = () => { events++; };
  logic.onDelay = count;
  logic.onWipeStep = count;
  logic.onScrollStep = count;
  logic.onFinaleStep = count;
  logic.onArcadeDelay = count;
  logic.onKeyWait = count;
  logic.onSound = (bc, de, hl) => { events++; calls.push({kind: 's', params: [bc, de, hl], t: run.t, at: run.writes.length}); };
  logic.onNoise = (pointer) => { events++; calls.push({kind: 'n', params: [pointer], t: run.t, at: run.writes.length}); };
  logic.random = () => { events++; return feed.length ? feed.shift() : 0; };

  record.passes.forEach((pass, number) => {
    const what = name+', průchod '+number;
    logic.controls = {left: pass.keys.includes('L'), right: pass.keys.includes('R'), jump: pass.keys.includes('J')};
    for (const [address, value] of pass.pokes || []) { memory[address] = value; }
    calls = [];
    events = 0;
    feed = pass.events.filter((event) => event[0] === 'r').map((event) => event[1]);
    run.t = 0;
    run.writes = [];
    logic.pass();
    passes++;
    if (logic.end !== null) {
      // ★ `$B1A3` dvakrát: obrazovky konce, pak titulka
      logic.endKey();
      logic.endKey();
    }
    counter.check(events === pass.events.length, () => what+': událostí '+events+', originál '+pass.events.length);
    counter.check(calls.length === pass.sound.length, () => what+': volání zvuku '+calls.length+', originál '+pass.sound.length);
    let total = 0;
    pass.sound.forEach((heard, i) => {
      // ['s', kdy, BC, DE, HL, délka, zápisy] / ['n', kdy, ukazatel, délka, zápisy]
      const call = calls[i];
      const writes = heard[heard.length-1], length = heard[heard.length-2];
      const params = heard.slice(2, heard.length-2);
      const label = what+', zvuk '+i+' ('+heard[0]+' '+params.map((p) => hex(p)).join(' ')+')';
      total += length;
      written += writes.length/2;
      if (heard[0] === 's') { effects++; } else { noises++; }
      const key = heard[0] === 's' ? params.map((p) => hex(p)).join(' ') : 'šum $AFE2';
      const kind = kinds.get(key) || {count: 0, min: Infinity, max: 0};
      kind.count++;
      kind.min = Math.min(kind.min, length);
      kind.max = Math.max(kind.max, length);
      kinds.set(key, kind);
      if (!call) { return; }
      counter.check(call.kind === heard[0], () => label+': převod má '+call.kind);
      params.forEach((param, k) => counter.check(call.params[k] === param, () => label+': parametr '+k+' je '+hex(call.params[k] || 0)));
      const next = calls[i+1];
      const end = next ? next.t : run.t;
      const mine = run.writes.slice(call.at, next ? next.at : run.writes.length);
      for (let k = 0; k < mine.length; k += 2) { mine[k] -= call.t; }
      compare(label, {writes: mine, length: end-call.t}, writes, length);
    });
    // zvuky průchodu jdou ve snímku workeru za sebou: jejich čas je součet délek
    counter.check(run.t === total, () => what+': zvuk průchodu '+run.t+' T, originál '+total);
    soundT += total;
    passT += pass.t;
    if (total > PASS_T) { long++; }
    longest = Math.max(longest, total);
  });
}

// mimo hru: úvodní melodie a pípnutí
const tunes = json('build/sound/tune.json');
const player = new TitleTune(SOUND.tune);
const tune = player.tune();
compare('melodie $F678', tune, tunes.tune.writes, tunes.tune.length);
compare('pípnutí $B499', TitleTune.beep(), tunes.beep.writes, tunes.beep.length);
// ukázka dialogu SOUNDS: začátek melodie, zápis po zápisu
const SAMPLE = 11;
const sample = player.tune(SAMPLE);
counter.check(sample.writes.length > 0 && sample.writes.length < tune.writes.length, 'ukázka: zápisů '+sample.writes.length/2);
for (let i = 0; i < sample.writes.length; i++) {
  counter.check(sample.writes[i] === tunes.tune.writes[i], () => 'ukázka, položka '+i);
}

if (names.length === index.records.length) {
  counter.check(passes === index.passes, 'průchodů '+passes+', záznamy mají '+index.passes);
}
const ms = (t) => (t/3500).toFixed(2);
console.log('efekty $AFB5 (BC DE HL: kolikrát, délka v ms):');
[...kinds.entries()].sort((a, b) => b[1].count-a[1].count).forEach(([key, kind]) => {
  console.log('  '+key.padEnd(18)+String(kind.count).padStart(7)+'×  '
              +(kind.min === kind.max ? ms(kind.min) : ms(kind.min)+'–'+ms(kind.max))+' ms');
});
console.log(names.length+' záznamů, '+passes+' průchodů, '+effects+' volání $AFB5, '+noises+' volání $AFE2, '+written+' zápisů na port');
console.log('zvuk je '+(100*soundT/passT).toFixed(2)+' % času průchodů; delší než tik remaku (30 ms) ho má '+long
            +' průchodů, nejdelší '+ms(longest)+' ms');
console.log('melodie $F678: '+tune.writes.length/2+' zápisů, '+(tune.length/3.5e6).toFixed(2)+' s; ukázka '
            +(sample.length/3.5e6).toFixed(2)+' s; pípnutí $B499 '+ms(tunes.beep.length)+' ms');
counter.done();
