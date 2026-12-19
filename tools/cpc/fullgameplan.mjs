#!/usr/bin/env node
/**
 * Hledač kláves celé hry CPC nad **převodem** – pomocník `tools/cpc/mkfullgame.py`
 * (sám se nespouští; mluví s ním po řádcích JSON).
 *
 * `mkfullgame.py` drží originál v simulátoru (≈ 10 průchodů za sekundu)
 * a tenhle nástroj mu říká, které klávesy má provést. Hledání běží nad
 * `app/cpc/gameRules.js` (převod doložený `matchrules` a `matchentities` na
 * bajt, tisíce průchodů za sekundu):
 *
 * - **plán** (`PLAN`) je řešení hry – tentýž jako `tools/c64/mkfullgame.py`
 *   a `tools/mkfullgame.py`, skripty tří verzí jsou až na souřadnice tatáž
 *   pravidla. ★ Jiné na CPC: vstup do výtahu z místností 7 a 16 patro
 *   nastaví sám, klíčky za helmu jdou vyměnit jen po jízdě po zábradlí
 *   (`($29D7)`), z místnosti 28 vedou k balonu tři body
 * - krok plánu = **A\*** nad makrokroky (chůze o průchod, krok a skok do
 *   dopadu, čekání) k bodu z pravidla skriptu, cena = průchody + 60 za
 *   dílek energie; stavy se slučují podle polohy a stavu skoku, při hledání
 *   s čekáním i podle času; do stavu vede vždy nejlevnější známá cesta
 * - pokusy po sobě (`TIERS`): bez ztráty energie, s čekáním do dvou a do
 *   osmi dílků, s jakoukoli ztrátou, s časem po průchodech, a nakonec se
 *   ztrátou života; co stojí hlídač východu, se za ztrátu nepočítá
 * - cestou se nesmí vyměnit předmět ani vejít do vložené hry, bod dosažený
 *   ve skoku platí, jen když dopad nic nepokazí, a ★ předmět se bere jednou
 *   cestou i s cílem dalšího kroku plánu – z místa dopadu po sebrání někdy
 *   bez ztráty života cesta nevede (kbelík místnosti 14)
 * - v místnosti s jídlem, které je na řadě, ho Wally sní, má-li co doplnit
 * - hra, která uviděla klávesu dřív a Wallyho vynesla z místnosti: zpět
 *
 * **Náhoda**: originál čte registr R (mrkání Wallyho, kapky místnosti 28,
 * barvy textu závěru), který převod nezná – hledač dosazuje čísla podle
 * průchodu a pořadí čtení. `mkfullgame.py` provádí klávesy, dokud originál
 * čte totéž, a vrací, co četl opravdu; hledač tytéž průchody provede se
 * skutečnými čísly (otisk videopaměti a stavu musí sedět s originálem)
 * a zbytek cesty ověří, nebo najde jinou.
 *
 * **Klávesy**: firmware čte klávesnici v přerušení, hra se ptá na začátku
 * průchodu – klávesu zmáčknutou v průchodu n vidí až v n + 1 (`plan`).
 * `mkfullgame.py` proto mačká o průchod napřed a hlásí, co hra viděla.
 *
 * Ladění: `PYJ_DEBUG=1` (kam hledání došlo, první chyba převodu, rozdíl
 * paměti proti originálu – po jednom průchodu), `PYJ_TRY='14*R,J,30*'`
 * (klávesy z místa, kde cesta není, průchod po průchodu).
 *
 * Dotaz `{cmd: 'init', scripts, ram, keys?, randoms?, latched?}`, potom hlášení
 * `{done, keys, randoms, crcs}`; odpověď `{keys, randoms, next, step, log}` /
 * `{finished}` / `{error}`.
 */
import readline from 'node:readline';
import { GameRules, GameLogic, DATA } from './ruleslib.mjs';

const ROOM = 0x4456, X = 0x5873, Y = 0x5874, P1 = 0x29BA, P2 = 0x29BB, LIVES = 0x30C8, GLASS = 0x51AF;
const COUNT_A7 = 0x51A7, FLAG_A8 = 0x51A8, FLAG_A9 = 0x51A9, FLAG_AA = 0x51AA, FLAG_AE = 0x51AE, STATE_B1 = 0x51B1;
const GUARD_ROOM = 0x4018, GUARD_NEXT = 0x4019, RIDDEN = 0x29D7, LOCK = 0x4669;
const FOOD = 0x4E3C;
// příznaky skriptů a místnost hlídače východu (★ po odhození stojí Wally tam, kudy už šel)
const FLAGS = [COUNT_A7, FLAG_A8, FLAG_A9, FLAG_AA, FLAG_AE, STATE_B1, GUARD_ROOM, RIDDEN];
// stav Wallyho: směr chůze, skok, pád, krok skoku, kam hledí
const WALLY = [0x51B2, 0x51B3, 0x51B5, 0x51B6, 0x599C];
const GROUPS = {J: [0x4C, 0x00, 0x2F], R: [0x01, 0x3B, 0x07, 0x4B, 0x1B], L: [0x4A, 0x22, 0x43, 0x08, 0x0F]};
// makrokroky: [[klávesy, průchodů], …] a jestli se čeká na dopad. ★ Skok bere
// směr z chůze v minulém průchodu (`$51B2`), jinak z toho, kam Wally hledí;
// po skoku se čeká jen do dopadu (`$51B3`, `$51B5`) – ★ na pásu místnosti 16
// se dá jít jen skoky těsně za sebou a každý průchod navíc Wallyho vrací
const ACTIONS = [[[['R', 1]], false], [[['L', 1]], false], [[['R', 1], ['J', 1]], true], [[['L', 1], ['J', 1]], true],
                 [[['J', 1]], true], [[['', 1]], false], [[['', 4]], false], [[['', 12]], false]];
const WAITS = new Set([6, 7]);
const AIR = 40;                  // nejvýš tolik průchodů do dopadu
// `timed`: stavy se liší i časem – po čtyřech průchodech, `'fine'` po jednom (★ pás místnosti 16
// pustí Wallyho jen v určitém průchodu své periody)
const TIERS = [{maxLoss: 0, timed: false, limit: 12000}, {maxLoss: 2, timed: true, limit: 40000},
               {maxLoss: 8, timed: true, limit: 60000},
               {maxLoss: 40, timed: true, limit: 60000}, {maxLoss: 40, timed: false, limit: 20000},
               {maxLoss: 40, timed: false, limit: 12000, price: 10},
               {maxLoss: 2, timed: 'fine', limit: 100000}, {maxLoss: 40, timed: 'fine', limit: 100000},
               // ★ ztráta života je drahá: s časem by se před ní prošly všechny stavy bez ní
               {maxLoss: 40, timed: false, limit: 20000, loseLife: true},
               {maxLoss: 40, timed: true, limit: 100000, loseLife: true}];

// ------------------------------------------------------------------ převod
const memory = new Uint8Array(0x10000);
const logic = new GameRules(memory);
for (const file of DATA) {
  logic.load(file.segments);
  for (const [address, value] of (file.operands || [])) { memory[address] = value; }
}
let depth = 0, draws = 0, drawn = [], feed = null;
logic.random = () => {
  let value;
  if (feed) {
    if (!feed.length) { throw new Error('převod čte R víckrát než originál'); }
    value = feed.shift();
  } else {
    let s = Math.imul(depth*8+draws+1, 0x9E3779B1) >>> 0;
    s ^= s >>> 15;
    value = (s >>> 8) & 0x7F;
  }
  draws++;
  drawn.push(value);
  return value;
};
logic.init2000();
logic.game33D0({pokes: [[ROOM, 1]]});

const SKIP = new Set(['memory', 'calls']);
function save() {
  const fields = {};
  for (const key of Object.keys(logic)) {
    const value = logic[key];
    if (SKIP.has(key) || typeof value === 'function') { continue; }
    if (Array.isArray(value)) { fields[key] = value.slice(); continue; }
    if (value !== null && typeof value === 'object') { throw new Error('stav převodu: pole '+key); }
    fields[key] = value;
  }
  return {memory: memory.slice(), fields};
}
function load(snap) {
  memory.set(snap.memory);
  for (const key of Object.keys(snap.fields)) {
    const value = snap.fields[key];
    logic[key] = Array.isArray(value) ? value.slice() : value;
  }
}

/** jeden průchod; false = převod ho neumí (místo mimo dosah hry) */
function pass(held, at) {
  depth = at;
  draws = 0;
  drawn = [];
  logic.calls.length = 0;
  const left = held.includes('L'), right = held.includes('R'), jump = held.includes('J');
  logic.onKey = (key) => (GROUPS.J.includes(key) ? jump : GROUPS.R.includes(key) ? right : GROUPS.L.includes(key) ? left : false);
  try {
    logic.pass();
  } catch (error) {
    if (error !== GameLogic.RESTART) {
      if (process.env.PYJ_DEBUG && !pass.shown) { pass.shown = true; log.push('  převod: '+(error && error.stack || error)); }
      return false;
    }
  }
  return true;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) { c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; }
  return c >>> 0;
});
/** otisk videopaměti a stavu hry – totéž počítá `mkfullgame.py` */
function crc() {
  let c = 0xFFFFFFFF;
  for (let i = 0xC000; i < 0x10000; i++) { c = CRC[(c ^ memory[i]) & 0xFF] ^ (c >>> 8); }
  for (const a of [ROOM, X, Y, P1, P2, LIVES, GLASS, ...FLAGS]) { c = CRC[(c ^ memory[a]) & 0xFF] ^ (c >>> 8); }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

const over = () => logic.end !== null || logic.gameOver;
// ★ šest dílků za odhození hlídačem se obejít nedá (`$4019` je ukazatel do jeho seznamu místností)
const spent = () => memory[GLASS]-6*memory[GUARD_NEXT];
const hex = (v) => v.toString(16).toUpperCase().padStart(2, '0');
const info = () => `místnost ${memory[ROOM]} x ${hex(memory[X])} y ${hex(memory[Y])} životů ${memory[LIVES]} sklenice ${hex(memory[GLASS])} kapsy ${hex(memory[P1])} ${hex(memory[P2])}`;

// ------------------------------------------------------------------ plán
let scripts = null;

function exitPoints(room, to) {
  const out = [];
  for (const [conds, acts] of scripts[room]) {
    if (acts.some(([name, p]) => name === 'goto' && p[0] === to)) {
      for (const [cond, p] of conds) { if (cond === 'near' || cond === 'at') { out.push([p[0], p[1]]); } }
    }
  }
  if (!out.length) { throw new Error(`místnost ${room} nemá východ do ${to}`); }
  return out;
}
function objectPlace(room) {
  for (const [conds, acts] of scripts[room]) {
    if (acts.some(([name]) => name.startsWith('swap'))) {
      for (const [cond, p] of conds) { if (cond === 'at') { return [[p[0], p[1]]]; } }
    }
  }
  throw new Error(`místnost ${room} nemá předmět`);
}

const exits = (...rooms) => rooms.map((to) => ({kind: 'exit', to}));
const take = (obj) => [{kind: 'take', obj}];
const swap = (first, second) => [{kind: 'swap', want: [first, second]}];
const point = (x, y, goal, what, settle = true) => [{kind: 'point', at: [[x, y]], goal, what, settle}];
const flag = (address) => () => memory[address] !== 0;
// stanoviště výtahu místnosti 8: `($51B1)` = patro
const FLOORS = {3: 0x1E, 1: 0x3C, 0: 0x5A, 2: 0x78};
const floor = (n) => point(FLOORS[n], 0x88, () => memory[STATE_B1] === n, 'patro '+n);
const COIN = point(0x4B, 0x88, flag(COUNT_A7), 'mince');
const PUMP = point(0x22, 0x98, flag(FLAG_AE), 'pumpa');
const ROCKET = point(0x7A, 0x98, () => memory[ROOM] === 0x19, 'raketa', false);
const ROCKET_BACK = point(0x0B, 0x88, () => memory[ROOM] === 7, 'raketa zpět', false);

// ★ Co plán musí dodržet, je v `tools/c64/mkfullgame.py` (pravidla jsou tatáž)
const PLAN = [].concat(
  // libra → penny, s penny pro kladivo
  exits(3), take(0x05), exits(1, 5, 10, 13, 16, 17, 18), take(0x14),
  exits(17, 16, 13, 10, 5, 12), take(0x0E),
  // mince, ve výtahu kladivo → hasicí přístroj; do třetího patra, přes oheň k balonu pro čtvercový klíč
  exits(5, 1, 2, 4), COIN, exits(9, 14, 15, 8), take(0x0A),
  floor(3), exits(22, 23, 24, 28, 0), take(0x02),
  // ★ z místnosti 0 vede ven jen časovač balonu `$4821`: zpět do 28 a stojí to život
  [{kind: 'wait', goal: () => memory[ROOM] === 28, what: 'balon zpět', most: 400}],
  exits(21, 20, 19, 18, 17, 16, 13, 10, 11), take(0x0D),
  // jízda naprázdno, výtahem pro trojúhelníkový klíč a s ním a s pistolí k baterii
  exits(10, 13, 14, 15, 8), floor(1), exits(15, 8), floor(0), exits(7), take(0x09),
  exits(8), floor(3), exits(22, 26, 27),
  swap(0x1D, 0x09), swap(0x0D, 0x1D), swap(0x09, 0x0D),
  // pistole počká v místnosti 4; druhá mince
  exits(4), swap(0x06, 0x09), COIN,
  // průkazka → kniha, vypínač balonu místnosti 9
  exits(9, 14, 13, 10), take(0x0C), exits(13, 16, 17), take(0x13),
  exits(18), point(0x44, 0x60, flag(FLAG_A8), 'vypínač'),
  // řidičák → klíčky, zábradlím k helmě, s helmou a knihou nůžky
  exits(17, 16, 13, 14, 15, 8), floor(3), exits(22), take(0x18), exits(23, 24), take(0x1A),
  exits(23, 22, 8), floor(2), exits(16),
  point(0x78, 0x88, () => memory[ROOM] === 13 && memory[RIDDEN] !== 0, 'zábradlí', false), take(0x0F),
  exits(14, 15), take(0x11),
  // balon místnosti 9 a klíč od bedny, magnet
  exits(14, 13, 10, 5, 1, 2, 4, 9), take(0x0B), exits(14, 13, 10, 5, 1, 2), take(0x04),
  // kbelík a voda z koupelny; v místnosti 4 pistole zpět (magnet tam počká)
  exits(1, 5, 10, 13, 14), take(0x10), exits(13, 16, 17, 18, 19), point(0x37, 0x98, flag(FLAG_AA), 'voda'),
  exits(18, 17, 16, 13, 10, 5, 1, 2, 4), swap(0x0D, 0x10),
  // kanystr (kbelík zůstane u mucholapek), pumpa, raketa
  exits(9, 14, 13, 10, 5, 1, 3, 6), take(0x08), exits(7, 8), floor(3), exits(22, 26), PUMP,
  exits(22, 8), floor(0), exits(7), ROCKET,
  // Měsíc poprvé: pistole tam zůstane, zpět s krystalem
  swap(0x1B, 0x08), ROCKET_BACK,
  // třetí mince a magnet v místnosti 4, pumpa, raketa
  exits(6, 3, 2, 4), COIN, swap(0x04, 0x1B), swap(0x08, 0x04),
  exits(9, 14, 15, 8), floor(3), exits(22, 26), PUMP, exits(22, 8), floor(0), exits(7), ROCKET,
  // Měsíc podruhé: zámek, klíč od hodin, zpět
  exits(29), point(0x32, 0x91, () => memory[LOCK] === 0xFF, 'magnet'), take(0x1F), exits(25), ROCKET_BACK,
  // výtahem a přes pás do ložnice k budíku
  exits(8), floor(2), exits(16, 17, 18, 19, 20),
  [{kind: 'point', at: [[0x56, 0x98]], goal: () => logic.end !== null && logic.won, what: 'závěr', settle: false, final: true}]);

function describe(step) {
  const room = memory[ROOM];
  if (step.kind === 'exit') {
    return {at: room === step.to ? [] : exitPoints(room, step.to), goal: () => memory[ROOM] === step.to, what: `${room} → ${step.to}`, settle: false};
  }
  if (step.kind === 'take') {
    return {at: objectPlace(room), goal: () => memory[P1] === step.obj || memory[P2] === step.obj,
            what: `${room}: předmět ${hex(step.obj)}`, settle: true};
  }
  if (step.kind === 'swap') {
    return {at: objectPlace(room), goal: () => memory[P1] === step.want[0] && memory[P2] === step.want[1],
            what: `${room}: kapsy ${hex(step.want[0])} ${hex(step.want[1])}`, settle: true};
  }
  return {...step, what: `${room}: ${step.what}`};
}

// ------------------------------------------------------------------ hledání
class Heap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(item) {
    const a = this.items;
    let i = a.push(item)-1;
    while (i > 0) {
      const p = (i-1) >> 1;
      if (a[p][0] < item[0] || (a[p][0] === item[0] && a[p][1] <= item[1])) { break; }
      a[i] = a[p];
      i = p;
    }
    a[i] = item;
  }
  pop() {
    const a = this.items, top = a[0], last = a.pop();
    if (a.length) {
      let i = 0;
      for (;;) {
        let c = 2*i+1;
        if (c >= a.length) { break; }
        if (c+1 < a.length && (a[c+1][0] < a[c][0] || (a[c+1][0] === a[c][0] && a[c+1][1] < a[c][1]))) { c++; }
        if (last[0] < a[c][0] || (last[0] === a[c][0] && last[1] <= a[c][1])) { break; }
        a[i] = a[c];
        i = c;
      }
      a[i] = last;
    }
    return top;
  }
}

function placeKey(timed, t, stage) {
  let text = String.fromCharCode(memory[X], memory[Y], memory[LIVES], stage);
  for (const a of WALLY) { text += String.fromCharCode(memory[a]); }
  for (const a of FLAGS) { text += String.fromCharCode(memory[a]); }
  if (timed) { text += String.fromCharCode(timed === 'fine' ? t & 255 : (t >> 2) & 63); }
  return text;
}

/**
 * Jeden makrokrok z uzlu `node` ({snap, stage, pockets}) v hloubce `at`.
 * ★ Cesta může mít víc cílů po sobě (`c.stages`): předmět se bere tak, aby
 * se od něj dalo dojít i k cíli dalšího kroku plánu – z místa, kam Wally po
 * sebrání dopadne, někdy cesta bez ztráty života nevede.
 */
function evaluate(node, at, action, c) {
  load(node.snap);
  let stage = node.stage, pockets = node.pockets;
  const glass0 = spent(), lives0 = memory[LIVES];
  const [parts, land] = ACTIONS[action];
  const all = [];
  for (const [held, count] of parts) { for (let n = 0; n < count; n++) { all.push(held); } }
  const keys = [];
  const loss = () => (memory[LIVES] === lives0 ? Math.max(spent()-glass0, 0) : 40);
  for (let k = 0; k < all.length || (land && keys.length < AIR && (memory[0x51B3] !== 0 || memory[0x51B5] !== 0)); k++) {
    const held = k < all.length ? all[k] : '';
    const ok = pass(held, at+keys.length);
    keys.push(held);
    if (!ok) { return null; }
    const now = c.stages[stage];
    if (now.goal()) {
      let done = !(memory[LIVES] === c.lives && spent()-c.glass > c.maxLoss) && (c.loseLife || now.final || memory[LIVES] >= c.lives);
      if (done && now.settle) {
        // doběh skoku: cíl platí, jen když dopad nic nepokazí
        const mark = save(), first = memory[P1], second = memory[P2], lives = memory[LIVES];
        for (let n = 0; n < 14 && done; n++) {
          if (!pass('', at+keys.length+n)) { done = false; }
        }
        if (over() || logic.arcade || memory[P1] !== first || memory[P2] !== second
            || memory[LIVES] < lives || memory[ROOM] !== c.room) { done = false; }
        load(mark);
      }
      if (done) {
        stage++;
        pockets = [memory[P1], memory[P2]];
        if (stage === c.stages.length) { return {done: true, keys, loss: loss()}; }
      }
    }
    if (over() || logic.arcade || memory[ROOM] !== c.room) { return null; }
  }
  if (memory[P1] !== pockets[0] || memory[P2] !== pockets[1]) { return null; }
  if (memory[LIVES] < lives0 && !c.loseLife) { return null; }
  if (memory[LIVES] === c.lives && spent()-c.glass > c.maxLoss) { return null; }
  return {done: false, keys, snap: save(), loss: loss(), stage, pockets};
}

const stats = {searches: 0, expanded: 0};

/**
 * Cesta ze skutečného stavu. ★ Firmware čte klávesnici v přerušení a hra se
 * ptá `KM TEST KEY` na začátku průchodu: co nástroj zmáčkne v průchodu n,
 * uvidí hra až v průchodu n + 1. První průchod každé cesty je proto klávesa,
 * kterou firmware už má (`latched`), a hledá se až od stavu po něm.
 */
function plan(stages, tier) {
  load(real);
  const room = memory[ROOM], first = memory[P1], second = memory[P2], lives = memory[LIVES];
  if (!pass(latched, total)) { return null; }
  if (stages[0].goal() || over() || memory[ROOM] !== room || memory[P1] !== first || memory[P2] !== second || memory[LIVES] !== lives) {
    return {keys: [latched], n: 0, forced: true};
  }
  const found = astar(save(), total+1, stages, tier);
  return found && {keys: [latched].concat(found.keys), n: found.n};
}

/** A* ze stavu `start` (hloubka `at`) postupně k cílům `stages` ({at, goal, settle, final}); vrací klávesy, nebo null */
function astar(start, at, stages, tier) {
  load(start);
  const c = {stages, room: memory[ROOM], lives: memory[LIVES], glass: spent(),
             maxLoss: tier.maxLoss, loseLife: !!tier.loseLife};
  const weight = 1.3, price = tier.price === undefined ? 60 : tier.price;
  const h = (node) => {
    const m = node.snap.memory;
    let best = Infinity;
    for (const [tx, ty] of stages[node.stage].at) {
      const dx = Math.max(Math.abs(m[X]-tx)-6, 0), dy = Math.abs(m[Y]-ty);
      best = Math.min(best, dx/2+Math.max(dy-16, 0)/4);
    }
    return (best === Infinity ? 0 : best)*weight;
  };
  const actions = ACTIONS.map((_, n) => n).filter((n) => tier.timed || !WAITS.has(n));
  // nejlevnější známá cesta do stavu: dražší příchod se zahodí, levnější se vezme znovu
  const seen = new Map([[placeKey(tier.timed, 0, 0), 0]]);
  const heap = new Heap();
  let n = 0;
  const first = {snap: start, stage: 0, pockets: [memory[P1], memory[P2]]};
  heap.push([h(first), 0, 0, first, []]);
  stats.searches++;
  while (heap.size && n < tier.limit) {
    const [, , cost, node, path] = heap.pop();
    // ★ cíl platí, až když je na řadě: první nalezená cesta nemusí být ta s nejmenší ztrátou
    if (node === null) { return {keys: path, n}; }
    for (const action of actions) {
      n++;
      stats.expanded++;
      const result = evaluate(node, at+path.length, action, c);
      if (!result) { continue; }
      const keys = path.concat(result.keys);
      const g = cost+result.keys.length+price*result.loss;
      if (result.done) {
        heap.push([g, n, g, null, keys]);
        continue;
      }
      const key = placeKey(tier.timed, keys.length, result.stage);
      if (seen.has(key) && seen.get(key) <= g) { continue; }
      seen.set(key, g);
      heap.push([g+h(result), n, g, result, keys]);
    }
  }
  if (process.env.PYJ_DEBUG) {
    // kam hledání došlo: řádky a rozsahy bodů
    const rows = new Map();
    for (const key of seen.keys()) {
      const y = key.charCodeAt(1), x = key.charCodeAt(0);
      if (!rows.has(y)) { rows.set(y, [x, x]); } else { const r = rows.get(y); r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); }
    }
    load(start);
    log.push('  mince '+memory[COUNT_A7]+' hlídač '+memory[GUARD_ROOM]+' '+memory[GUARD_NEXT]+' patro '+memory[STATE_B1]);
    log.push('  $51AD '+memory[0x51AD]+', předmět místnosti '+hex(memory[0x24FB+3*memory[ROOM]+2])+' na '+hex(memory[0x24FB+3*memory[ROOM]])+','+hex(memory[0x24FB+3*memory[ROOM]+1])
      +'; y 70: '+[...new Set([...seen.keys()].filter((k) => k.charCodeAt(1) === 0x70 && k.charCodeAt(5) === 0 && k.charCodeAt(4) === 0).map((k) => k.charCodeAt(0)))].sort((p, q) => p-q).map(hex).join(' '));
    log.push('  nenalezeno po '+n+' rozvojích, '+seen.size+' stavů: '+[...rows].sort((p, q) => p[0]-q[0])
      .map(([y, r]) => 'y '+hex(y)+' x '+hex(r[0])+'–'+hex(r[1])).join(', '));
  }
  return null;
}

// ------------------------------------------------------------------ řízení
let real = save();              // stav hry, jak ji originál opravdu odehrál
let total = 0;                  // kolik průchodů
let index = 0;                  // krok plánu
let pending = null;             // klávesy, které zbývá provést
let latched = '';               // klávesa, kterou nástroj zmáčkl naposled: tu hra uvidí v příštím průchodu
let fed = -1;                   // krok plánu, ve kterém už Wally jídlo hledal
let failures = 0;
let home = 1;                   // místnost, ve které krok plánu začal
const log = [];

/** provede klávesy ze skutečného stavu; vrací předpověď náhody každého průchodu, nebo null, když cesta nevede k cíli */
function validate(keys, goal, loose, loseLife) {
  load(real);
  const lives = memory[LIVES];
  const randoms = [];
  for (let n = 0; n < keys.length; n++) {
    if (!pass(keys[n], total+n)) { return null; }
    randoms.push(drawn.slice());
    if (n === keys.length-1 && !loose) { return goal() ? randoms : null; }
    if ((over() || logic.arcade) && !goal()) { return null; }
    if (memory[LIVES] < lives && !loose && !loseLife) { return null; }
  }
  return randoms;
}

/**
 * Klávesa prvního průchodu **za** cestou `keys` – tu musí nástroj zmáčknout
 * už v jejím posledním průchodu (`plan`). Je to první klávesa cesty dalšího
 * kroku plánu ze stavu, do kterého tahle cesta podle předpovědi dojde.
 * ★ Bez ní Wally první průchod v nové místnosti stojí – a stojí-li po
 * příchodu na předmětu místnosti (22 z 23), vymění ho.
 */
function hint(keys) {
  load(real);
  for (let n = 0; n < keys.length; n++) {
    if (!pass(keys[n], total+n)) { return ''; }
  }
  if (over() || logic.arcade) { return ''; }
  const state = save(), at = total+keys.length;
  let next = index, step = null;
  for (; next < PLAN.length; next++) {
    step = describe(PLAN[next]);
    if (!step.goal()) { break; }
  }
  if (next >= PLAN.length || step.kind === 'wait') { return ''; }
  for (const tier of TIERS.slice(0, 4)) {
    const found = astar(state, at, [step], tier);
    if (found) { return found.keys[0]; }
  }
  return '';
}

function food() {
  // jídlo, které je na řadě, je v téhle místnosti a je co doplnit
  load(real);
  const pointer = memory[FOOD] | memory[FOOD+1] << 8;
  for (const at of [pointer, pointer+0x16]) {
    if (memory[at] === memory[ROOM] && memory[GLASS] >= 10) {
      const glass = memory[GLASS], lives = memory[LIVES];
      const found = plan([{at: [[memory[at+1], 0x98]], goal: () => memory[GLASS] < glass && memory[LIVES] === lives}],
                         {maxLoss: 4, timed: false, limit: 2500});
      if (found) { log.push(`${memory[ROOM]}: jídlo, ${found.keys.length} průchodů`); }
      return found ? found.keys : null;
    }
  }
  return null;
}

function decide() {
  for (;;) {
    load(real);
    if (index >= PLAN.length) { return {finished: true, stats}; }
    if (over() && !(logic.end !== null && logic.won)) { return {error: 'hra skončila: '+info()}; }
    let step = describe(PLAN[index]);
    if (memory[ROOM] !== home && !step.goal()) {
      // ★ hra viděla klávesu o průchod dřív (přerušení přišlo před dotazem na klávesy) a Wally
      // vyskočil z místnosti: nejdřív zpět
      const room = memory[ROOM], back = home;
      step = {kind: 'exit', at: exitPoints(room, back), goal: () => memory[ROOM] === back, what: `${room} → ${back} (zpět)`, settle: false, back: true};
    }
    if (pending) {
      // ★ i když cíl už platí: cesta končí tam, kde dopad nic nepokazí
      const randoms = validate(pending.keys, pending.goal || step.goal, pending.eating, pending.loseLife);
      if (randoms) {
        if (pending.next === undefined) { pending.next = hint(pending.keys); }
        return {keys: pending.keys, randoms, step: index, next: pending.next};
      }
      pending = null;
      load(real);
    }
    if (step.goal()) {
      log.push(`krok ${index} ${step.what} hotov, ${total} průchodů; ${info()}`);
      if (!step.back) {
        index++;
        home = memory[ROOM];
      }
      failures = 0;
      continue;
    }
    if (fed !== index && step.kind !== 'wait') {
      fed = index;
      const keys = food();
      if (keys) {
        // ★ jídlo se po posledním průchodu cesty už nehlídá: co zbylo po rozdílu náhody, se jen dojde
        pending = {keys, eating: true};
        continue;
      }
    }
    if (step.kind === 'wait') {
      const keys = [];
      load(real);
      while (!step.goal() && keys.length < step.most && !over()) {
        const held = keys.length ? '' : latched;
        pass(held, total+keys.length);
        keys.push(held);
      }
      if (!step.goal()) { return {error: `krok ${index} ${step.what}: nedočkal se; ${info()}`}; }
      pending = {keys};
      continue;
    }
    // ★ předmět, výměna a bod s dopadem: i s cílem dalšího kroku plánu (`evaluate`)
    const stages = [step];
    if (step.settle && !step.back && index+1 < PLAN.length && PLAN[index+1].kind !== 'wait') {
      const after = describe(PLAN[index+1]);
      if (!after.goal()) { stages.push(after); }
    }
    let found = null, tier = null;
    for (let t = 0; t < TIERS.length && !found; t++) {
      tier = TIERS[t];
      const began = Date.now();
      found = plan(stages, TIERS[t]);
      if (found) { log.push(`krok ${index} ${stages.map((stage) => stage.what).join(' + ')} [${t}]: ${found.keys.length} průchodů, ${found.n} rozvojů, ${Date.now()-began} ms`); }
    }
    // dva cíle nejdou: aspoň ten první
    for (let t = 0; t < TIERS.length && !found && stages.length > 1; t++) {
      tier = TIERS[t];
      found = plan([step], TIERS[t]);
      if (found) { stages.length = 1; log.push(`krok ${index} ${step.what} [${t}] sám: ${found.keys.length} průchodů, ${found.n} rozvojů`); }
    }
    if (!found && process.env.PYJ_TRY) {
      // ladění: klávesy `PYJ_TRY='20*R,J,30*'` ze skutečného stavu, průchod po průchodu
      load(real);
      let at = total, text = '';
      for (const part of process.env.PYJ_TRY.split(',')) {
        const [count, held] = part.includes('*') ? part.split('*') : [1, part];
        for (let n = 0; n < Number(count); n++) {
          const ok = pass(held, at++);
          text += ` ${held || '.'}:${memory[ROOM]}/${hex(memory[X])},${hex(memory[Y])} ž${memory[LIVES]} s${hex(memory[GLASS])} h${memory[GUARD_ROOM]}${ok ? '' : ' CHYBA'}${over() ? ' KONEC' : ''}`;
        }
      }
      log.push(text);
    }
    load(real);
    if (!found && (memory[0x51B3] !== 0 || memory[0x51B5] !== 0)) {
      // ve skoku, ze kterého cesta nevede (ven z místnosti): doskákat a hledat znovu
      const keys = [];
      while (keys.length < AIR && !over() && (!keys.length || memory[0x51B3] !== 0 || memory[0x51B5] !== 0) && memory[ROOM] === home) {
        const held = keys.length ? '' : latched;
        if (!pass(held, total+keys.length)) { break; }
        keys.push(held);
      }
      log.push(`krok ${index} ${step.what}: ze skoku cesta nevede, ${keys.length} průchodů doběhu`);
      if (++failures > 200) { return {error: `krok ${index} ${step.what}: hledání se točí; ${info()}`}; }
      pending = {keys, eating: true};
      continue;
    }
    if (!found) {
      return {error: `krok ${index} ${step.what}: cesta nenalezena (první průchod „${latched}“, skok ${memory[0x51B3]}, pád ${memory[0x51B5]}, krok skoku ${memory[0x51B6]}); ${info()}`};
    }
    if (++failures > 200) { return {error: `krok ${index} ${step.what}: hledání se točí; ${info()}`}; }
    pending = {keys: found.keys, loseLife: !!tier.loseLife, eating: !!found.forced, goal: stages[stages.length-1].goal, count: found.forced ? 1 : stages.length};
  }
}

/** průchody, které originál provedl, se skutečnou náhodou */
function replay(keys, randoms, crcs, ram) {
  load(real);
  for (let n = 0; n < keys.length; n++) {
    feed = randoms[n].slice();
    const ok = pass(keys[n], total);
    const left = feed.length;
    feed = null;
    if (!ok) { throw new Error(`průchod ${total}: převod ho neumí`); }
    if (left) { throw new Error(`průchod ${total}: originál četl R o ${left} víckrát než převod`); }
    if (crcs && crcs[n] !== null && crcs[n] !== undefined && crcs[n] !== crc()) {
      let where = '';
      if (ram && n === keys.length-1) {
        // `PYJ_DEBUG`: paměť originálu po posledním průchodu hlášení
        const other = Buffer.from(ram, 'base64');
        const bad = [];
        for (let a = 0x0040; a < 0x10000; a++) { if ((a < 0xA890 || a >= 0xC000) && memory[a] !== other[a]) { bad.push(a); } }
        where = '; '+bad.length+' bajtů: '+bad.slice(0, 24).map((a) => '$'+a.toString(16).toUpperCase()+' '+hex(memory[a])+'/'+hex(other[a])).join(', ');
      }
      throw new Error(`průchod ${total}: převod se liší od originálu (${info()})${where}`);
    }
    total++;
  }
  real = save();
}

const lines = readline.createInterface({input: process.stdin});
for await (const line of lines) {
  const request = JSON.parse(line);
  let reply;
  try {
    if (request.cmd === 'init') {
      scripts = request.scripts;
      // ★ data převodu nesou jen bajty, které originál v záznamech četl (`tools/cpc/dumpgame.py`) –
      // celá hra čte i jiné (souřadnice pravidel, ke kterým žádný záznam nedošel): paměť programu
      // se bere z originálu na startu hry, stav mimo paměť z převodu
      const ram = Buffer.from(request.ram, 'base64');
      let other = 0;
      for (let a = 0x0040; a < 0xA890; a++) { if (memory[a] !== ram[a]) { other++; memory[a] = ram[a]; } }
      for (let a = 0xC000; a < 0x10000; a++) { if (memory[a] !== ram[a]) { throw new Error('videopaměť převodu na startu není videopaměť originálu'); } }
      log.push('paměť originálu na startu hry: '+other+' bajtů, které data převodu nemají');
      real = save();
      if (request.keys) {
        replay(request.keys, request.randoms, null);
        index = request.step || 0;
        latched = request.latched || '';
        home = memory[ROOM];
        // kroky plánu, které už platí, přeskočí `decide`; od uloženého kroku se jde dál
      }
    } else {
      // `keys` = co hra v každém průchodu opravdu viděla (většinou to, co cesta chtěla)
      const done = request.done;
      replay(request.keys, request.randoms, request.crcs, request.ram);
      latched = done < pending.keys.length ? pending.keys[done] : pending.next;
      pending.keys = pending.keys.slice(done);
      if (!pending.keys.length) {
        const done = pending;
        pending = null;
        load(real);
        if (done.count > 1 && done.goal()) {
          // cesta se dvěma cíli: oba kroky plánu jsou hotové (★ po druhé výměně první cíl už neplatí)
          log.push(`kroky ${index}–${index+done.count-1} hotovy, ${total} průchodů; ${info()}`);
          index += done.count;
          home = memory[ROOM];
        }
      }
    }
    reply = decide();
  } catch (error) {
    reply = {error: String(error && error.stack || error)};
  }
  reply.log = log.splice(0, log.length);
  reply.total = total;
  process.stdout.write(JSON.stringify(reply)+'\n');
}
