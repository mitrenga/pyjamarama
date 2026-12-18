#!/usr/bin/env node
/**
 * Akceptace C64-M1, LOAD TAPE: převod turbo zavaděče proti originálu.
 *
 *   ./tools/c64/traceloading.py && ./tools/c64/mktape.py && ./tools/c64/matchtape.mjs
 *
 * `app/c64/turboLoader.js` s čísly z `data/c64/tape.json` dostane tytéž
 * hrany pásky jako zavaděč originálu v simulátoru
 * (`build/c64/loading/*.json`) a musí udělat totéž:
 *
 * - **každý zápis do `$D020`** (pruh na pulz): cyklus, kdy instrukce začala,
 *   a barva – přes celou pásku 331 106 zápisů
 * - okamžiky fází (konec pilotu `$0847`, začátek dat `$085A`, součet
 *   `$0885`), konec (`$09F7`, nebo `$08AC` při chybě) a jeho cyklus
 * - **každý uložený bajt** bloku a výsledek součtu
 * - chybové případy: obrácený bit (součet), chybějící pulz (přetečení
 *   počitadla), krátký pulz v pilotu před 240. dlouhým (počítání znovu) a po
 *   něm (data začnou dřív), umělá páska kolem prahů smyček a s hranami
 *   hustšími než obrátka smyčky
 *
 * a tvar pásky v datech (`tape`) proti šířkám pulzů záznamu: počty, šířky,
 * podíl dlouhých pulzů, délka bloku.
 *
 * Zkouška nástroje: `PYJ_LOADER=cesta/k/kopii.js` podstrčí kopii převodu se
 * záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { TurboLoader } = await import(path.resolve(ROOT, process.env.PYJ_LOADER || 'app/c64/turboLoader.js'));

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const data = json('data/c64/tape.json');

let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (shown++ < 12) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}

const END = {0x09F7: 'done', 0x08AC: 'failed'};

for (const kind of ['tape', 'badsum', 'timeout', 'falsesync', 'shortpilot', 'edges']) {
  const record = json('build/c64/loading/'+kind+'.json');
  // rámeček před prvním pulzem je v simulátoru jiný než po KERNALu
  const params = Object.assign({}, data.loader, {border: (record.borderValues[0]-1) & 0xFF});
  const loader = new TurboLoader(params);
  loader.reset(0);
  check(loader.screenOffCycle === record.d011[0][0], kind+': obrazovka zhasne v cyklu '+record.d011[0][0]+', převod '+loader.screenOffCycle);
  const writes = [];
  let at = record.firstEdge;
  loader.edge(at);
  for (let i = 1; i < record.widths.length && loader.endCycle === false; i++) {
    at += record.widths[i];
    loader.edge(at);
    if (loader.writes.length > 4096) { writes.push(...loader.takeWrites()); }
  }
  if (loader.endCycle === false) { loader.endOfTape(); }
  writes.push(...loader.takeWrites());

  check(writes.length === record.borderCycles.length, kind+': zápisů do $D020 '+writes.length+', originál '+record.borderCycles.length);
  for (let i = 0; i < record.borderCycles.length; i++) {
    const write = writes[i] || {};
    check(write.cycle === record.borderCycles[i], () => kind+': zápis '+i+' v cyklu '+write.cycle+', originál '+record.borderCycles[i]);
    check(write.color === (record.borderValues[i] & 0x0F), () => kind+': zápis '+i+' barva '+write.color+', originál '+(record.borderValues[i] & 0x0F));
  }
  check(loader.syncCycle === record.marks.sync, kind+': konec pilotu '+loader.syncCycle+', originál '+record.marks.sync);
  check(loader.dataCycle === record.marks.data, kind+': začátek dat '+loader.dataCycle+', originál '+record.marks.data);
  check(loader.sumCycle === record.marks.sum, kind+': součet '+loader.sumCycle+', originál '+record.marks.sum);
  check(loader.phase === END[record.end], kind+': konec '+loader.phase+', originál $'+record.end.toString(16));
  check(loader.endCycle === record.endCycle, kind+': cyklus konce '+loader.endCycle+', originál '+record.endCycle);
  // při chybě záznam stojí na `$08AC`, než zavaděč přečtené smaže
  check(loader.stored === record.stored, kind+': uložených bajtů '+loader.stored+', originál '+record.stored);
  const bytes = Uint8Array.from(Buffer.from(record.bytes, 'base64'));
  for (let i = 0; i < record.stored; i++) {
    check(loader.bytes[i] === bytes[i], () => kind+': bajt '+i+' je $'+loader.bytes[i].toString(16)+', originál $'+bytes[i].toString(16));
  }
  if (loader.dataCycle !== undefined && record.end === 0x08AC && record.marks.sum === undefined) {
    check(loader.shift === record.shift, kind+': rozečtený bajt $'+loader.shift.toString(16)+', originál $'+record.shift.toString(16));
    check(loader.bits === record.bits, kind+': zbývá bitů '+loader.bits+', originál '+record.bits);
  }
  check(loader.sumOk === (record.end === 0x09F7), kind+': výsledek součtu');

  if (kind === 'tape') {
    // tvar pásky v datech proti šířkám záznamu (první šířka je mezera před blokem)
    const tape = data.tape, widths = record.widths;
    const pilot = widths.slice(1, 1+tape.pilotPulses);
    check(widths[0] === tape.gapCycles, 'mezera před blokem');
    check(pilot.every((width) => width === tape.pilotWidth), 'pilot: '+tape.pilotPulses+' pulzů po '+tape.pilotWidth);
    check(widths[1+tape.pilotPulses] === tape.syncWidth, 'za pilotem krátký pulz');
    const bits = widths.slice(2+tape.pilotPulses, 2+tape.pilotPulses+tape.dataPulses);
    check(bits.length === tape.dataPulses && tape.dataPulses === (data.loader.end-data.loader.start)*data.loader.bits, 'počet datových pulzů');
    check(bits.every((width) => width === tape.shortWidth || width === tape.longWidth), 'data mají jen krátké a dlouhé pulzy');
    check(bits.filter((width) => width === tape.longWidth).length === tape.longPulses, 'počet dlouhých pulzů');
    check(widths.slice(1, 2+tape.pilotPulses+tape.dataPulses).reduce((a, b) => a+b, 0) === tape.cycles, 'délka bloku v cyklech');
    check(widths.length === 2+tape.pilotPulses+tape.dataPulses+8, 'za blokem je v záznamu osm pulzů');
    // změřeno ve VICE: délka dat
    const vice = data.cycles.loaded-data.cycles.data, model = loader.endCycle-loader.dataCycle;
    // ★ VICE dělá každý pulz pásky o cyklus delší, než říká soubor TAP
    // (bajt × 8 cyklů); zbytek je čtení příznaku o tři cykly dřív
    const rest = vice-model-tape.dataPulses;
    check(Math.abs(rest) < 2000, 'data → konec: převod '+model+' cyklů, VICE '+vice+' = o cyklus na pulz a '+rest+' cyklů navíc (do 2000)');
  }
}

console.log('matchtape (C64): '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
