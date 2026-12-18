#!/usr/bin/env node
/**
 * Akceptace CPC-M1, LOAD TAPE: převod zavaděče originálu proti originálu.
 *
 *   ./tools/cpc/traceloading.py && ./tools/cpc/mktape.py && ./tools/cpc/matchtape.mjs
 *
 * `app/cpc/turboLoader.js` dostane tytéž pulzy pásky jako zavaděč originálu
 * `$100E` v simulátoru (`build/cpc/loading/*.json`) a musí udělat totéž:
 *
 * - zapnutí motoru: mikrosekunda od vstupu
 * - okamžiky fází (pilot `$104F`, konec pilotu `$105E`, data `$1070`, součet
 *   `$10C6`, chyba `$10EC`) a příchod na `$2000`
 * - **každý uložený bajt** a mikrosekunda, kdy ho zavaděč ukládá
 * - výsledek součtu, registr B na konci
 * - oba bloky kazety celé (2 162 a 34 976 bajtů) a chybové případy:
 *   obrácený bit (součet), chybějící hrany (přetečení B), krátký pulz
 *   v pilotu, hrany hustší než obrátka smyčky, umělá páska kolem prahů
 *
 * a čísla v `data/cpc/tape.json` (`loader`, `program`, `tape`) proti záznamu:
 * operandy zavaděče pro oba bloky, tvar pásky (pilot, synchronizace, šířky
 * bitů, počty) a časy.
 *
 * a **obrazovky firmwaru a BASICu** (`app/cpc/firmwareScreens.js`) proti
 * stroji v simulátoru (`build/cpc/loading/screens.json`): po zapnutí, po
 * `RUN"`, po klávese, po hlavičce souboru, BASIC před `LOAD` a před `CALL` –
 * 16 KB videopaměti, režim, pera, rámeček a poloha kurzoru.
 *
 * Zkouška nástroje: `PYJ_LOADER=cesta/k/kopii.js` nebo `PYJ_SCREENS=…`
 * podstrčí kopii převodu se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { TurboLoader } = await import(path.resolve(ROOT, process.env.PYJ_LOADER || 'app/cpc/turboLoader.js'));

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const exists = (file) => fs.existsSync(path.join(ROOT, file));
let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (shown++ < 12) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}

const KINDS = fs.readdirSync(path.join(ROOT, 'build/cpc/loading')).filter((name) => name.endsWith('.json') && name !== 'screens.json').map((name) => name.slice(0, -5)).sort();
const records = {};
for (const kind of KINDS) {
  const record = records[kind] = json('build/cpc/loading/'+kind+'.json');
  let index = 0;
  const loader = new TurboLoader(record.params, () => (index < record.widths.length ? record.widths[index++] : Infinity));
  loader.reset(record.level);
  if (record.endUs === null) {
    // umělá páska zavaděč do konce nedovedla: stav v okamžiku, kdy záznam skončil
    loader.run(record.limitUs);
    check(loader.endUs === false, kind+': zavaděč neskončil');
    loader.endUs = null;
    loader.phase = 'failed' in record.marks ? 'failed' : 'done';
    loader.motor = record.motorEnd;
    loader.b = record.registers.b;
  } else {
    loader.finish();
  }
  check(record.motor === false, kind+': motor při vstupu stojí');
  check(loader.motorUs === record.motorUs, kind+': motor v µs '+loader.motorUs+', originál '+record.motorUs);
  for (const name of ['pilot', 'sync', 'data', 'sum', 'failed']) {
    check(loader.marks[name] === record.marks[name], kind+': '+name+' v µs '+loader.marks[name]+', originál '+record.marks[name]);
  }
  check(loader.endUs === record.endUs, kind+': konec v µs '+loader.endUs+', originál '+record.endUs);
  check(loader.phase === ('failed' in record.marks ? 'failed' : 'done'), kind+': konec '+loader.phase);
  check(loader.motor === record.motorEnd, kind+': motor na konci');
  check(loader.b === record.registers.b, kind+': B na konci '+loader.b+', originál '+record.registers.b);
  check(loader.stored === record.storeUs.length, kind+': uložených bajtů '+loader.stored+', originál '+record.storeUs.length);
  const bytes = Uint8Array.from(Buffer.from(record.stored, 'base64'));
  for (let i = 0; i < record.storeUs.length; i++) {
    check(loader.bytes[i] === bytes[i], () => kind+': bajt '+i+' je $'+loader.bytes[i].toString(16)+', originál $'+bytes[i].toString(16));
    check(loader.storeUs[i] === record.storeUs[i], () => kind+': bajt '+i+' v µs '+loader.storeUs[i]+', originál '+record.storeUs[i]);
  }
  check(loader.sumOk === ('sum' in record.marks && !('failed' in record.marks)), kind+': výsledek součtu');
  // převod po kouscích času dá totéž co naráz
  if (kind !== 'program' && record.endUs !== null) {
    index = 0;
    const stepped = new TurboLoader(record.params, () => (index < record.widths.length ? record.widths[index++] : Infinity));
    stepped.reset(record.level);
    for (let us = 0; stepped.endUs === false; us += 16683) { stepped.run(us); }
    check(stepped.endUs === loader.endUs && stepped.stored === loader.stored, kind+': po kouscích času totéž');
  }
}
check(KINDS.length >= 60, 'záznamů zavaděče je '+KINDS.length);
check(records.badsum.marks.sum !== undefined && records.badsum.marks.failed !== undefined, 'badsum došel na součet a ten neseděl');
check(records.timeout.marks.sum === undefined && records.shortpilot.marks.failed !== undefined, 'timeout skončil přetečením B');

// data aplikace proti záznamu
if (exists('data/cpc/tape.json')) {
  const data = json('data/cpc/tape.json');
  for (const [name, kind] of [['loader', 'screen'], ['program', 'program']]) {
    const record = records[kind], params = data[name];
    for (const key of Object.keys(record.params)) {
      check(params[key] === record.params[key], 'tape.json '+name+'.'+key+' = '+params[key]+', stroj '+record.params[key]);
    }
    check(params.level === record.level, 'tape.json '+name+': úroveň pásky při vstupu');
    const tape = data.tape[kind], widths = record.widths;
    let at = 0;
    for (const [width, count] of tape.before) {
      check(widths.slice(at, at+count).every((w) => w === width), kind+': před mezerou '+count+' pulzů po '+width);
      at += count;
    }
    check(widths[at] === tape.gap && tape.gap === Math.max(...widths.slice(0, 200)), kind+': mezera před pilotem '+widths[at]+', data '+tape.gap);
    at++;
    const pilot = widths.slice(at, at+tape.pilotPulses);
    check(pilot.length === tape.pilotPulses && pilot.every((width) => width === tape.pilotWidth), kind+': pilot '+tape.pilotPulses+' pulzů po '+tape.pilotWidth);
    at += tape.pilotPulses;
    check(widths[at] === tape.sync1 && widths[at+1] === tape.sync2, kind+': synchronizace');
    at += 2;
    const bits = widths.slice(at, at+tape.dataPulses);
    check(bits.length === tape.dataPulses && tape.dataPulses === (params.count+2)*16, kind+': počet datových pulzů '+bits.length+', data '+tape.dataPulses);
    check(bits.every((width) => width === tape.zeroWidth || width === tape.oneWidth), kind+': data mají jen dvě šířky pulzu');
    check(bits.filter((width) => width === tape.oneWidth).length === tape.onePulses, kind+': počet pulzů jedniček');
    check(record.marks.data === tape.us.data && record.endUs === tape.us.end && record.marks.pilot === tape.us.pilot && record.motorUs === tape.us.motor, kind+': časy v datech');
  }
}

// obrazovky firmwaru a BASICu proti stroji v simulátoru
if (exists('data/cpc/tape.json') && exists('build/cpc/loading/screens.json')) {
  const { CPCVideoRAM } = await import(path.join(ROOT, 'app/svision/js/platform/canvas2D/cpc/cpcVideoRAM.js'));
  const { CPCFonts8x8 } = await import(path.join(ROOT, 'app/svision/js/platform/canvas2D/cpc/cpcFonts8x8.js'));
  const { FirmwareScreens } = await import(path.resolve(ROOT, process.env.PYJ_SCREENS || 'app/cpc/firmwareScreens.js'));
  const data = json('data/cpc/tape.json');
  const { shots, loaders, keys } = json('build/cpc/loading/screens.json');
  const press = keys.filter((key) => key[1] === 'press').map((key) => key[0]);
  const video = new CPCVideoRAM();
  const screens = new FirmwareScreens(video, new CPCFonts8x8({}, false), data);
  const last = (test) => shots.filter(test).pop();
  // stav převodu proti jednomu obrazu stroje; kurzor má stroj nakreslený ve videopaměti
  const stage = (name, shot) => {
    const memory = Uint8Array.from(Buffer.from(shot.video, 'base64'));
    const cursor = new Set();
    if (video.cursorVisible) {
      for (let line = 0; line < 8; line++) {
        for (let b = 0; b < 2; b++) {
          const at = video.address(video.cursorY, line, video.cursorX*2+b);
          cursor.add(at);
          check(memory[at] === 0xF0, () => name+': kurzor stroje je na sloupci '+video.cursorX+', řádku '+video.cursorY);
        }
      }
    }
    for (let at = 0; at < memory.length; at++) {
      if (!cursor.has(at)) {
        check(video.memory[at] === memory[at], () => name+': videopaměť $'+(0xC000+at).toString(16)+' je $'+video.memory[at].toString(16)+', stroj $'+memory[at].toString(16));
      }
    }
    check(video.mode === shot.mode, name+': režim '+video.mode+', stroj '+shot.mode);
    check(video.border === shot.border, name+': rámeček '+video.border+', stroj '+shot.border);
    for (let pen = 0; pen < 14; pen++) {
      check(video.pens[pen] === shot.inks[pen], () => name+': pero '+pen+' má barvu '+video.pens[pen]+', stroj '+shot.inks[pen]);
    }
    check(data.firmware.flashing.some((pair) => pair[0] === shot.inks[14] && pair[1] === shot.inks[15]), name+': blikající pera 14 a 15');
    check(data.firmware.flashing.some((pair) => pair[0] === video.pens[14] && pair[1] === video.pens[15]), name+': pera 14 a 15 převodu mají jednu z dvojic barev stroje');
  };
  screens.boot();
  stage('po zapnutí', last((shot) => shot.us <= press[0]));
  for (const char of data.firmware.command) { screens.type(char); }
  screens.enter();
  stage('RUN"', last((shot) => shot.us <= press[1]));
  screens.key();
  stage('po klávese', last((shot) => shot.us < data.us.found-1000000));
  screens.found();
  stage('hlavička souboru', last((shot) => shot.us <= data.us.found));
  check(data.us.found < data.us.basic && data.us.basic < data.us.entry && data.us.entry < loaders[0], 'pořadí okamžiků v datech');
  const load = data.basic.findIndex((statement) => statement[0] === 'LOAD');
  check(load > 0 && data.basic[load][1] === '!', 'BASIC: LOAD"!" – druhý soubor bez zprávy');
  data.basic.slice(0, load).forEach((statement) => screens.statement(statement));
  stage('BASIC před LOAD', last((shot) => shot.mode === 1 && shot.us < data.us.entry && shot.inks[1] !== shot.inks[0]));
  data.basic.slice(load).forEach((statement) => screens.statement(statement));
  stage('BASIC před CALL', last((shot) => shot.us <= loaders[0]+1000000));
  check(data.basic[data.basic.length-1][0] === 'CALL' && data.basic[data.basic.length-1][1] === 0x2000, 'BASIC končí CALL &2000');
  check(loaders[0] === data.us.screenLoader && loaders[1] === data.us.programLoader, 'starty zavaděče v datech');
}
console.log('matchtape (CPC): '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
