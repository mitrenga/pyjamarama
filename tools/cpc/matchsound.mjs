#!/usr/bin/env node
/**
 * Zvuk verze CPC (CPC-M6): hudba titulky, zvuky hry a model správce zvuku
 * firmwaru proti originálu.
 *
 *   ./tools/cpc/tracesound.py && ./tools/cpc/dumpsound.py && ./tools/cpc/matchsound.mjs
 *
 * **Zvuky hry** (`build/cpc/sound/games/*.json` – všechny záznamy celé hry
 * znovu, se zvukem; `tools/cpc/soundlib.mjs`):
 *
 * - **co dal firmwaru program**: volání `SOUND QUEUE` každého průchodu –
 *   adresa a devět bajtů bloku – jsou ta, která má záznam hry
 *   (`build/cpc/rules/*.json`: volání v pořadí a otisk bloku), tedy ta,
 *   která `tools/cpc/matchrules.mjs` drží proti převodu `app/cpc/gameRules.js`;
 *   worker je posílá ve `frame.sounds` a drží je `tools/cpc/runworker.mjs`
 * - **co z toho udělal firmware**: model správce zvuku nastavený do stavu
 *   paměti firmwaru na začátku záznamu dostane každé přerušení a každé
 *   volání tam, kde je měl originál, a dá **každý zápis do čipu a každou
 *   událost správce zvuku v pořadí**; po záznamu má stav paměti firmwaru
 *   pole po poli
 * - **aplikace**: `app/cpc/titleTune.js` bez přehrávače (`startGame` – tak
 *   začíná hru `audioManager.js`) má firmware ve stavu, ve kterém hru
 *   začíná originál (paměť firmwaru na začátku záznamu, pole po poli),
 *   a bloky dané přes `queueBlock` hraje stejně jako model sám
 *
 * **Umělé zvuky** (`build/cpc/sound/firmware.json`): losované obálky, bloky
 * a volání `SOUND RELEASE`, `HOLD`, `CONTINUE`, `CHECK`, `RESET` volané
 * v simulátoru rovnou do firmwaru – to, co hra ani hudba nepoužívá (setkání
 * a držení kanálů, obálky čipu, plná fronta …). Stejné porovnání.
 *
 * **Hudba titulky**:
 *
 * `app/cpc/titleTune.js` nad `data/cpc/sound.json` a pod ním
 * `svision/js/platform/canvas2D/cpc/cpcSoundManager.js` proti záznamu
 * `build/cpc/sound/tune.json` (80 s originálu od startu programu – titulka
 * a ukázková hra, přes kterou hudba hraje dál):
 *
 * - **obálky**: čísla a 16 bajtů každé obálky hlasitosti a tónu, jak je
 *   start programu `$20C7` dal firmwaru
 * - **události v pořadí**: obsluha časovače `$A49C`, událost správce zvuku
 *   (ROM `$1F03`), každé volání `SOUND QUEUE` s adresou a devíti bajty
 *   bloku, každý zápis do registru čipu s registrem a bajtem
 * - **čas**: obsluha časovače přichází po snímku (19 968 µs) a událost
 *   správce zvuku po jeho polovině – každá událost originálu je do 2 ms
 *   od místa, kam ji klade převod (přerušení originálu čeká na instrukci
 *   a na zakázané přerušení)
 * - délka hudby: po 3 520 krocích je přehrávač tam, kde začal
 *
 * `PYJ_TUNE`, `PYJ_MANAGER` = kopie se záměrnou chybou, `PYJ_ONLY` = jen
 * `tune` / `firmware` / `games`, `PYJ_GAMES` = jen vybrané záznamy her,
 * `PYJ_ALL` = po rozdílu pokračovat.
 *
 * `PYJ_TUNE` = kopie `titleTune.js` se záměrnou chybou (musí ležet
 * v projektu, jinak ji Node nenačte jako ES modul). Chyba ve správci zvuku:
 * kopie obou souborů vedle sebe a v kopii `titleTune.js` import správce
 * z téhož adresáře – tak to dělá `build/cpc/mutants/demo/mutate.py`.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
const { replay, compareState } = await import('./soundlib.mjs');
const { TitleTune } = await import(path.resolve(ROOT, process.env.PYJ_TUNE || 'app/cpc/titleTune.js'));

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (shown++ < 12) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}
const hex = (value) => '$'+value.toString(16).toUpperCase();

const ONLY = (part) => !process.env.PYJ_ONLY || process.env.PYJ_ONLY.split(',').includes(part);
const data = json('data/cpc/sound.json');
if (ONLY('tune')) {
const record = json('build/cpc/sound/tune.json');
const index = json('build/cpc/sound/index.json');

// --- obálky -------------------------------------------------------------------
const tune = new TitleTune(data);
const envelopes = tune.sound.envelopes;
check(record.envelopes.length === 23, 'obálek je '+record.envelopes.length);
for (const [kind, number, address, want] of record.envelopes) {
  const base = (kind === 'tone' ? 0xF0 : 0)+16*number;
  for (let i = 0; i < 16; i++) {
    check(envelopes[base+i] === want[i], () => 'obálka '+kind+' '+number+' ('+hex(address)+') bajt '+i+': '+envelopes[base+i]+', originál '+want[i]);
  }
}

// --- události -----------------------------------------------------------------
tune.reset();
tune.log = [];
const frameAt = [];           // krok převodu, ve kterém událost vznikla
let frames = 0;
const want = record.events;
while (tune.log.length < want.length) {
  const before = tune.log.length;
  tune.frame();
  for (let i = before; i < tune.log.length; i++) { frameAt.push(frames); }
  frames++;
  if (frames > 100000) { break; }
}
const first = want.find((e) => e[0] === 't')[1];
let tickers = 0, sounds = 0, queued = 0, writes = 0, worst = 0;
for (let i = 0; i < want.length; i++) {
  const w = want[i], g = tune.log[i];
  if (!g) { check(false, 'událost '+i+' chybí'); break; }
  check(g[0] === w[0], () => 'událost '+i+': '+g[0]+', originál '+w[0]);
  if (g[0] !== w[0]) { break; }
  switch (w[0]) {
    case 't':
    case 's': {
      if (w[0] === 't') { tickers++; } else { sounds++; }
      // místo události na ose převodu
      const at = first+frameAt[i]*TitleTune.FRAME_US*(index.tickerUsMean/(2*TitleTune.FRAME_US));
      const off = Math.abs(w[1]-at);
      worst = Math.max(worst, off);
      check(off < 2000, () => 'událost '+i+' ('+w[0]+') je '+Math.round(off)+' µs od kroku '+frameAt[i]);
      break;
    }
    case 'q':
      queued++;
      check(g[1] === w[1], () => 'SOUND QUEUE '+i+': blok '+hex(g[1])+', originál '+hex(w[1]));
      for (let b = 0; b < 9; b++) {
        check(g[2][b] === w[2][b], () => 'SOUND QUEUE '+i+' ('+hex(w[1])+') bajt '+b+': '+g[2][b]+', originál '+w[2][b]);
      }
      break;
    case 'w':
      writes++;
      check(g[1] === w[1] && g[2] === w[2], () => 'zápis '+i+' (krok '+frameAt[i]+'): registr '+g[1]+' = '+g[2]+', originál registr '+w[1]+' = '+w[2]);
      break;
  }
}
check(Math.abs(index.tickerUsMean-2*TitleTune.FRAME_US) < 1, 'obsluha časovače po '+index.tickerUsMean+' µs, převod '+2*TitleTune.FRAME_US);
check(data.tune.frameUs === 2*TitleTune.FRAME_US, 'snímek v datech');
check(2*data.tune.roundTicks === TitleTune.ROUND_FRAMES, 'délka hudby v datech');

// --- délka hudby: po kole je přehrávač tam, kde byl -----------------------------
const round = new TitleTune(data);
const state = (t) => Array.from(t.memory.subarray(0xA862, 0xA86B)).join(',');
for (let f = 0; f < 2; f++) { round.frame(); }
const start = state(round);
let same = 0;
for (let f = 2; f < 2+TitleTune.ROUND_FRAMES; f += 2) {
  round.frame();
  round.frame();
  if (state(round) === start) { same++; }
}
check(state(round) === start, 'po '+TitleTune.ROUND_FRAMES+' krocích přehrávač není tam, kde začal');
check(same === 1, 'přehrávač je ve stavu začátku '+same+'krát za kolo');

console.log('hudba CPC: '+want.length+' událostí – '+tickers+' obsluh časovače, '+sounds+' událostí správce zvuku, '
            +queued+' volání SOUND QUEUE, '+writes+' zápisů do čipu; největší odchylka času '+Math.round(worst)+' µs');
}

// --- umělé zvuky: model správce zvuku proti firmwaru ---------------------------
if (ONLY('firmware')) {
  const firmware = json('build/cpc/sound/firmware.json');
  const total = {interrupts: 0, events: 0, writes: 0, calls: 0, inside: 0};
  const kinds = {};
  for (const item of firmware.cases) {
    const counts = replay(item, check, 'umělý zvuk '+item.name);
    for (const key of Object.keys(total)) { total[key] += counts[key]; }
    for (const event of item.events) {
      const kind = event[0] === 'q' ? 'queue' : (event[0] === 'c' ? event[1] : null);
      if (kind) { kinds[kind] = (kinds[kind] || 0)+1; }
    }
  }
  check(firmware.cases.length >= 400, 'umělých zvuků je '+firmware.cases.length);
  for (const kind of ['queue', 'release', 'hold', 'continue', 'check', 'reset', 'ampl', 'tone']) {
    check(kinds[kind] > 0, 'umělé zvuky nemají volání '+kind);
  }
  console.log('umělé zvuky: '+firmware.cases.length+' případů, '+total.calls+' volání firmwaru ('
              +Object.keys(kinds).sort().map((kind) => kind+' '+kinds[kind]).join(', ')+'), '+total.interrupts
              +' přerušení (z toho '+total.inside+' uvnitř volání), '+total.events+' událostí správce zvuku, '
              +total.writes+' zápisů do čipu');
}

// --- zvuky hry -------------------------------------------------------------------
if (ONLY('games')) {
  const CRC = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
    return c >>> 0;
  });
  const crc32 = (block) => {
    let c = 0xFFFFFFFF;
    for (const byte of block) { c = CRC[(c ^ byte) & 0xFF] ^ (c >>> 8); }
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
  const games = process.env.PYJ_GAMES ? {records: []} : json('build/cpc/sound/games.json');
  const names = process.env.PYJ_GAMES ? process.env.PYJ_GAMES.split(',') : games.records;
  const total = {interrupts: 0, events: 0, writes: 0, calls: 0, inside: 0};
  const blocks = new Map();
  let passes = 0, app = 0;
  for (const name of names) {
    const record = json('build/cpc/sound/games/'+name+'.json');
    const counts = replay(record, check, name);
    for (const key of Object.keys(total)) { total[key] += counts[key]; }
    // volání průchodu proti záznamu hry: adresy v pořadí, otisk každého bloku
    const rules = json('build/cpc/rules/'+name+'.json');
    const steps = [rules.start, ...rules.passes];
    const heard = [[]];
    for (const event of record.events) {
      if (event[0] === 'q') { heard[heard.length-1].push(event); }
      if (event[0] === 'p') { heard.push([]); }
    }
    check(heard.length === steps.length+1 && heard[heard.length-1].length === 0,
          () => name+': záznam zvuku má '+(heard.length-1)+' průchodů, záznam hry '+steps.length);
    for (let number = 0; number < Math.min(steps.length, heard.length); number++) {
      const step = steps[number];
      const called = step.c.filter((call) => call[0] === 0xBCAA).map((call) => call[1]);
      const what = name+', '+(number ? 'průchod '+(number-1) : 'start');
      check(called.join() === heard[number].map((event) => event[1]).join(),
            () => what+': SOUND QUEUE '+heard[number].map((event) => hex(event[1])).join(' ')+', záznam hry '+called.map(hex).join(' '));
      let at = 0;
      for (const event of heard[number]) {
        const found = (step.h || []).indexOf(crc32(event[2]), at);
        check(found >= 0, () => what+': blok '+hex(event[1])+' ('+event[2].join(' ')+') nemá v záznamu hry otisk');
        at = found+1;
        blocks.set(event[1], (blocks.get(event[1]) || 0)+1);
      }
      passes++;
    }
  }
  // ★ dvanáct bloků `$A7F5`–`$A860`, blok `$A807` program nevolá
  check(process.env.PYJ_GAMES || (blocks.size === 11 && !blocks.has(0xA807)
                                  && [...blocks.keys()].every((address) => address >= 0xA7F5 && address <= 0xA858 && (address-0xA7F5) % 9 === 0)),
        'zvuků hry je '+blocks.size+', program jich volá 11');

  // aplikace: firmware pod `titleTune.js` bez přehrávače (`startGame` – tak
  // začíná hru `audioManager.js`) je ve stavu, ve kterém hru začíná originál:
  // paměť firmwaru na začátku každého záznamu, pole po poli. Model výš tedy
  // hraje z téhož stavu jako aplikace; a aplikace sama dá na táž přerušení
  // a volání tytéž zápisy.
  // ★ Kromě `$B553`: kolik přerušení zbývá do kroku obálek, je věc tří
  // sekund titulky originálu před klávesou
  for (const name of names) {
    const own = new TitleTune(data);
    own.startGame();
    const record = json('build/cpc/sound/games/'+name+'.json');
    compareState(own.sound, record.state0, check, name+': aplikace na startu hry', ['fast']);
    // … a hraje jako model sám: táž přerušení a volání přes `queueBlock`
    replay(record, check, name+' (aplikace)', {sound: own.sound, queue: (address, block) => own.queueBlock(address, block)});
    app++;
  }
  console.log('zvuky hry: '+names.length+' záznamů, '+(passes-names.length)+' průchodů, '+total.calls+' volání SOUND QUEUE ('+blocks.size
              +' bloků), '+total.interrupts+' přerušení (z toho '+total.inside+' uvnitř volání), '+total.events
              +' událostí správce zvuku, '+total.writes+' zápisů do čipu; stav firmwaru aplikace na startu hry v '+app+' záznamech');
}

console.log(checks+' kontrol, '+diffs+' rozdílů');
process.exit(diffs ? 1 : 0);
