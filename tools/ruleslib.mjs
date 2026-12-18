/**
 * Společné pro `matchrules.mjs` (M4) a `matchentities.mjs` (M5): záznamy
 * originálu z `tools/tracerules.py` / `tools/traceentities.py` přehrané
 * převodem `app/zx/gameRules.js`, průchod po průchodu.
 *
 * Co se u každého záznamu drží, popisuje `matchrules.mjs`. Navíc: průchod
 * se zápisy nástroje do dat (`pass.pokes`, M5 – místa mimo dosah běžné hry)
 * dostane tytéž zápisy před svým provedením.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, newRules, bytes, STACK_POINTER } from './matchlib.mjs';

window.srcVersion = window.srcVersion || '';
const { GameAreaEntity } = await import(path.join(ROOT, 'app/zx/gameAreaEntity.js'));

const RANGES = [[0x4000, 0x5B00], [0x8200, 0xFF00]];

function fnv(memory) {
  let h = 0x811C9DC5;
  for (let a = 0x4000; a < 0x5B00; a++) {
    h = Math.imul(h ^ memory[a], 0x01000193) >>> 0;
  }
  return h;
}

const hex = (n) => '$'+n.toString(16).toUpperCase();

/** vrstva Wallyho: vyjmutí zobrazením proti mazání originálu (jako matchphysics) */
function layer(counter, logic, what) {
  const wally = logic.wallyShown();
  if (!wally) { return; }
  const screen = logic.memory.slice(0x4000, 0x5B00);
  for (const item of GameAreaEntity.layer(wally)) { screen[item.offset] ^= item.bits; }
  const rows = (wally.y & 7) !== 0 ? 5 : 4;
  const cell = 6144+(wally.y >> 3)*32+(wally.x >> 3);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 3; col++) {
      if (cell+row*32+col < 6912) { screen[cell+row*32+col] = wally.attributes[row*3+col]; }
    }
  }
  const copy = new logic.constructor(logic.memory.slice());
  copy.eraseAE3B();
  counter.checks += 6912;
  for (let i = 0; i < 6912; i++) {
    if (screen[i] !== copy.memory[0x4000+i]) {
      counter.checks--;
      counter.check(false, what+', vrstva Wallyho: '+hex(0x4000+i)+' je '+hex(screen[i])+', mazání originálu dá '+hex(copy.memory[0x4000+i]));
    }
  }
}

/**
 * Vrstva spritů (nepřátelé, zařízení, ležící a vracející se Wally): zobrazení
 * sprity ze `frame.sprites` z obrazu vyjme. Musí vyjít totéž, co nakreslí
 * **táž hra, která je nekreslí** –
 * dvojče převodu, které běží celý záznam od startu vedle něj s týmž
 * ovládáním, týmiž zápisy nástroje a týmiž bajty náhody. Drží se celá
 * videopaměť po každém průchodu.
 */
let Twin = null;

function without(logic) {
  const screen = logic.memory.slice(0x4000, 0x5B00);
  const enemies = logic.layeredShown();
  for (const sprite of enemies ? GameAreaEntity.spriteLayers(enemies) : []) {
    for (const item of sprite.bytes) { screen[item.offset] ^= item.bits; }
  }
  return screen;
}

/** dvojče po startu hry: nepřátelé v obraze ještě nejsou */
function twinOf(logic, counter, what) {
  if (!Twin) {
    Twin = class extends logic.constructor {
      layerAAF2(sprite) {
        // dvakrát totéž: v obraze nic, proměnné rutiny `$AAF2` jako v originálu
        this.spriteAAF2(sprite);
        this.spriteAAF2(sprite);
      }
    };
  }
  counter.check(logic.layered.size === 0, what+': nepřátelé v obraze už po startu');
  const twin = Object.assign(new Twin(logic.memory.slice()), logic);
  twin.memory = logic.memory.slice();
  twin.layered = new Map();
  twin.released = [];
  twin.beeper = null;
  for (const key of Object.keys(twin)) {
    if (key.startsWith('on')) { twin[key] = null; }
  }
  return twin;
}

function enemyLayer(counter, logic, twin, randoms, what) {
  twin.controls = logic.controls;
  twin.random = () => (randoms.length ? randoms.shift() : 0);
  twin.pass();
  const screen = without(logic);
  counter.checks += 6912;
  for (let i = 0; i < 6912; i++) {
    if (screen[i] !== twin.memory[0x4000+i]) {
      counter.checks--;
      counter.check(false, what+', vrstva nepřátel: '+hex(0x4000+i)+' je '+hex(screen[i])+', hra bez nepřátel dá '+hex(twin.memory[0x4000+i]));
      twin.memory[0x4000+i] = screen[i];
    }
  }
}

const bcd = (memory) => {
  let steps = 0;
  for (let i = 3; i >= 0; i--) { steps = steps*100+(memory[0x84EF+i] >> 4)*10+(memory[0x84EF+i] & 15); }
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
    if (record.demo) {
      // ukázková hra originálu (tools/tracedemo.py): start `$F80E` nad pamětí po nahrání
      logic.demoF80E();
    } else {
      logic.startB301(record.room, record.x, record.y, () => {
        for (const [address, value] of record.pokes) { memory[address] = value; }
      });
    }
    counter.screen(memory, bytes(record.start.screen), name+', start');
    counter.writes(memory, record.start.writes, name+', start', STACK_POINTER);

    const expected = memory.slice();
    const twin = twinOf(logic, counter, name+', start');
    let events, feed;
    logic.onDelay = () => events.push(['d', fnv(memory)]);
    logic.onWipeStep = () => events.push(['w', fnv(memory)]);
    logic.onSound = (bc, de, hl) => events.push(['s', bc, de, hl]);
    logic.onNoise = () => events.push(['n']);
    logic.onScrollStep = () => events.push(['c', fnv(memory)]);
    logic.onFinaleStep = () => events.push(['f', fnv(memory)]);
    logic.onArcadeDelay = (left) => events.push(['a', left]);
    logic.onKeyWait = () => events.push(['k', fnv(memory)]);
    logic.random = () => {
      // bajt, který originál vzal z registru R; když ho převod chce a originál
      // ho nebral, je to rozdíl v událostech
      const value = feed.length ? feed.shift() : 0;
      events.push(['r', value]);
      return value;
    };

    record.passes.forEach((pass, number) => {
      const what = name+', průchod '+number;
      const last = number === record.passes.length-1;
      logic.controls = {left: pass.keys.includes('L'), right: pass.keys.includes('R'), jump: pass.keys.includes('J')};
      for (const [address, value] of pass.pokes || []) {
        // zápis nástroje do dat před průchodem (M5)
        memory[address] = value;
        expected[address] = value;
        twin.memory[address] = value;
        pokes++;
      }
      events = [];
      feed = pass.events.filter((event) => event[0] === 'r').map((event) => event[1]);
      const loop = logic.demo ? 'd' : (logic.arcade ? 'a' : 'm');
      counter.check(loop === pass.loop, () => what+': smyčka '+loop+', originál '+pass.loop);
      if (pass.loop === 'a') { arcade++; }
      logic.pass();
      passes++;
      enemyLayer(counter, logic, twin, events.filter((event) => event[0] === 'r').map((event) => event[1]), what);
      // ukázka končí skriptem (`JP $B2C5`), ne obrazovkami konce
      counter.check(logic.demoOver === (last && record.end === 'demo'),
                    () => what+': konec ukázky '+logic.demoOver+', záznam končí '+record.end);
      const ends = last && record.end === 'title';
      counter.check((logic.end !== null) === ends,
                    () => what+': obrazovky konce '+logic.end+', záznam končí '+record.end);
      if (logic.end !== null) {
        // ★ `$B1A3` dvakrát: po textu kroky a procenta, po nich titulka
        counter.check(logic.won === record.won, () => what+': výhra '+logic.won+', originál '+record.won);
        const steps = bcd(memory);
        logic.endKey();
        counter.check(logic.end === 'stats' && !logic.gameOver, () => what+': po první klávese '+logic.end);
        logic.endKey();
        counter.check(logic.end === 'title' && logic.gameOver, () => what+': po druhé klávese '+logic.end);
        games++;
        if (logic.won) { won++; }
        // co obrazovka říká, proti paměti originálu: kroky `$84EF`, procenta
        // `($84F3)` (při 100 % je originál do paměti nezapíše – tam je součet
        // 99 poznat z toho, že `($84F3)` zůstala 1)
        const written = pass.writes.find((write) => write[0] === 0x84F3);
        const percent = written && !(record.won && written[1] === 1)
          ? (written[1] >> 4)*10+(written[1] & 15) : (record.won ? 100 : 0);
        counter.check(logic.result && logic.result.steps === steps && logic.result.percent === percent,
                      () => what+': výsledek '+JSON.stringify(logic.result)+', originál '+steps+' kroků a '+percent+' %');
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
      expected[STACK_POINTER[0]] = memory[STACK_POINTER[0]];
      expected[STACK_POINTER[1]] = memory[STACK_POINTER[1]];
      for (const [from, to] of RANGES) {
        counter.checks += to-from;
        for (let a = from; a < to; a++) {
          if (memory[a] !== expected[a]) {
            counter.checks--;
            counter.check(false, what+': ('+hex(a)+') je '+hex(memory[a])+', originál '+hex(expected[a]));
            memory[a] = expected[a];
          }
        }
      }
      layer(counter, logic, what);
    });
  }
  return {passes, games, won, arcade, kinds, pokes};
}
