/**
 * Model správce zvuku firmwaru CPC proti záznamu originálu – společné
 * `tools/cpc/matchsound.mjs` a `tools/cpc/runworker.mjs`.
 *
 * Záznam (`tools/cpc/soundlib.py`) má paměť správce zvuku na začátku a na
 * konci (`state0`, `state1`: `$B550`–`$B7F9`) a události v pořadí. `replay`
 * nastaví model `svision/js/platform/canvas2D/cpc/cpcSoundManager.js` do
 * stavu `state0`, dá mu **to, co o zvuku rozhoduje** – každé přerušení
 * správce zvuku a každé volání (`SOUND QUEUE` s devíti bajty bloku, u umělých
 * zvuků i `SOUND RELEASE`, `HOLD`, `CONTINUE`, `CHECK`, `RESET` a obálky) –
 * a porovná **to, co z něj vyjde**: každý zápis do čipu, každou událost
 * správce zvuku a výsledek každého volání, v pořadí, a nakonec stav modelu
 * proti `state1` pole po poli.
 *
 * ★ Přerušení originálu chodí i doprostřed volání firmwaru a doprostřed
 * události správce zvuku (ROM je zakazuje jen na pár instrukcí). Model je
 * dělá naráz, takže mu nástroj takové přerušení dá tam, kde ho měl originál:
 * po tolika zápisech volání (události) do čipu, kolik jich originál do
 * přerušení stihl; kanál, který originál v tu chvíli už přestal hrát a ticho
 * do čipu ještě nezapsal, nástroj modelu před přerušením vypne (`d`),
 * a přerušení po konci `$201E` (`a`) přijde až po volání (po `SOUND
 * CONTINUE` na začátku volání s kanály už přidanými k hrajícím).
 *
 * `PYJ_MANAGER` = kopie `cpcSoundManager.js` se záměrnou chybou (musí ležet
 * v projektu).
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
export const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
export const { CPCSoundManager } = await import(path.resolve(ROOT, process.env.PYJ_MANAGER
  || 'app/svision/js/platform/canvas2D/cpc/cpcSoundManager.js'));

export const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
export const hex = (value) => '$'+value.toString(16).toUpperCase().padStart(2, '0');

const STATE = 0xB550, CHANNELS = [0xB55C, 0xB59B, 0xB5DA], MIXER = 0xB619;
const ENVELOPES = 0xB60A, ENVELOPES_END = 0xB7FA, DEFAULT_ROM = 0x21B2;

// pole kanálu: jméno v modelu, posun od IX, bajtů, ukazatel do obálek
const FIELDS = [
  ['state', 0x03, 1], ['toneDue', 0x04, 1], ['tonePause', 0x05, 1], ['volPause', 0x06, 1], ['volDue', 0x07, 1],
  ['duration', 0x08, 2], ['volEnvelope', 0x0A, 2, true], ['volSections', 0x0C, 1], ['volPointer', 0x0D, 2, true],
  ['volume', 0x0F, 1], ['volSteps', 0x10, 1], ['toneEnvelope', 0x11, 2, true], ['toneSections', 0x13, 1],
  ['tonePointer', 0x14, 2, true], ['period', 0x16, 2], ['toneSteps', 0x18, 1], ['readIndex', 0x19, 1],
  ['count', 0x1A, 1], ['writeIndex', 0x1B, 1], ['free', 0x1C, 1]
];

/** adresa v paměti firmwaru → index do obálek modelu */
function pointer(address) {
  if (address >= ENVELOPES && address < ENVELOPES_END) { return address-ENVELOPES; }
  if (address >= DEFAULT_ROM && address < DEFAULT_ROM+16) { return CPCSoundManager.DEFAULT+address-DEFAULT_ROM; }
  return address;
}

/** stav modelu, jak ho má paměť firmwaru: [jméno, hodnota modelu, hodnota originálu] */
function fields(sound, ram) {
  const at = (address) => ram[address-STATE];
  const out = [
    ['finished', sound.finished, at(0xB550)], ['started', sound.started, at(0xB551)],
    ['active', sound.active, at(0xB552)], ['fast', sound.fast, at(0xB553)],
    ['pending', sound.pending, at(0xB554)], ['mixer', sound.mixer, at(MIXER)]
  ];
  for (let n = 0; n < 3; n++) {
    const channel = sound.channels[n], ix = CHANNELS[n];
    for (const [name, offset, size, isPointer] of FIELDS) {
      let value = at(ix+offset) | (size === 2 ? at(ix+offset+1) << 8 : 0);
      if (isPointer) { value = pointer(value); }
      out.push(['kanál '+'ABC'[n]+' '+name, channel[name], value]);
    }
    for (let i = 0; i < 32; i++) {
      // poslední bajty fronty kanálu C přepisuje směšovač a obálka 0 – tam model nic nemá
      if (ix+0x1F+i < ENVELOPES) { out.push(['kanál '+'ABC'[n]+' fronta '+i, channel.queue[i], at(ix+0x1F+i)]); }
    }
  }
  for (let i = 16; i < ENVELOPES_END-ENVELOPES; i++) {
    out.push(['obálky '+hex(ENVELOPES+i), sound.envelopes[i], at(ENVELOPES+i)]);
  }
  return out;
}

/** nastaví model do stavu paměti firmwaru */
export function loadState(sound, ram) {
  const at = (address) => ram[address-STATE];
  sound.finished = at(0xB550);
  sound.started = at(0xB551);
  sound.active = at(0xB552);
  sound.fast = at(0xB553);
  sound.pending = at(0xB554);
  sound.mixer = at(MIXER);
  for (let n = 0; n < 3; n++) {
    const channel = sound.channels[n], ix = CHANNELS[n];
    for (const [name, offset, size, isPointer] of FIELDS) {
      const value = at(ix+offset) | (size === 2 ? at(ix+offset+1) << 8 : 0);
      channel[name] = isPointer ? pointer(value) : value;
    }
    for (let i = 0; i < 32; i++) { channel.queue[i] = ix+0x1F+i < ENVELOPES ? at(ix+0x1F+i) : 0; }
  }
  for (let i = 16; i < ENVELOPES_END-ENVELOPES; i++) { sound.envelopes[i] = at(ENVELOPES+i); }
}

const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));

/**
 * Události záznamu jako strom: přerušení a volání nejvyšší úrovně, v každém
 * jeho vlastní zápisy a přerušení, která do něj přišla (`plan`: po kolika
 * vlastních zápisech, které kanály už originál přestal hrát, a co přerušení
 * samo udělalo). Událost správce zvuku patří přerušení, které ji vyvolalo.
 */
function tree(events) {
  let index = 0;
  const want = [];
  function interrupts(count, plan, before, clear, activated) {
    for (let n = 0; n < count; n++) {
      const node = {kind: 'i', plan: []};
      want.push('i');
      if (n === count-1 && index < events.length && events[index][0] === 's') {
        index++;
        want.push('s');
        node.plan = body('x');
      }
      const item = {at: before, clear: clear, activate: false, node: node};
      plan.push(item);
      if (activated) { activated.push(item); }
    }
  }
  function body(end) {
    const plan = [];
    // `a`: kanály, kterým začal zvuk, se přidaly k hrajícím (konec `$201E`).
    // Je to konec volání – přerušení po něm přijde modelu až po volání –,
    // nebo konec `SOUND CONTINUE` na začátku volání: pak další zápisy
    // následují a přerušení hned po `a` dostane model s kanály už přidanými
    let before = 0, clear = 0, activated = null;
    while (index < events.length) {
      const event = events[index++];
      switch (event[0]) {
        case 'w':
          want.push('w'+event[1]+','+event[2]);
          before++;
          clear = 0;
          if (activated) { for (const item of activated) { item.activate = true; } }
          activated = null;
          break;
        case 'd': clear |= event[1]; break;
        case 'a':
          if (activated) { for (const item of activated) { item.activate = true; } }
          activated = [];
          break;
        case 'i': interrupts(event[1], plan, before, clear, activated); break;
        case 'x': if (end !== 'x') { throw new Error('konec události mimo událost'); } return plan;
        case 'e':
          if (end !== 'e') { throw new Error('návrat z volání mimo volání'); }
          if (activated) { for (const item of activated) { item.at = Infinity; } }
          plan.result = event[1];
          return plan;
        case 's': throw new Error('událost správce zvuku bez přerušení');
        case 'p': break;
        default: throw new Error('volání uvnitř volání: '+event[0]);
      }
    }
    if (end) { throw new Error('záznam končí uprostřed '+(end === 'x' ? 'události' : 'volání')); }
    return plan;
  }
  const nodes = [];
  while (index < events.length) {
    const event = events[index++];
    switch (event[0]) {
      case 'i': {
        const plan = [];
        interrupts(event[1], plan, 0, 0, null);
        for (const item of plan) { nodes.push(item.node); }
        break;
      }
      case 'q':
      case 'c': {
        const node = {kind: event[0] === 'q' ? 'queue' : event[1], event: event};
        want.push(node.kind);
        node.plan = body('e');
        want.push('e'+node.plan.result);
        nodes.push(node);
        break;
      }
      case 'p': break;
      default: throw new Error('událost '+event[0]+' mimo přerušení a volání');
    }
  }
  return {nodes: nodes, want: want};
}

/**
 * Přehraje záznam na modelu.
 * @param {Object} record - {state0, state1, events}.
 * @param {function(boolean, string|function)} check - Kontrola.
 * @param {string} what - Jméno záznamu do hlášení.
 * @param {Object} [own] - Místo modelu samotného model, který má aplikace:
 *        `sound` (správce zvuku pod `titleTune.js`) a `queue(adresa, blok)`
 *        (jak mu aplikace dává `SOUND QUEUE`).
 * @returns {Object} Počty: {interrupts, events, writes, calls, inside}.
 */
export function replay(record, check, what, own) {
  const log = [];
  const counts = {interrupts: 0, events: 0, writes: 0, calls: 0, inside: 0};
  // přerušení a volání, která právě běží: kolik toho které zapsalo a jaká
  // přerušení do něj ještě přijdou
  const stack = [];
  const fire = (context) => {
    while (context.plan.length && context.plan[0].at <= context.written) {
      const item = context.plan.shift();
      // ★ kanál, který originál už přestal hrát (zápis ticha teprve přijde)
      // (model ho vypne sám hned potom; `SOUND HOLD` si ho před tím ještě přečte)
      const playing = sound.active & item.clear;
      sound.active &= ~item.clear;
      if (item.activate) { sound.activate201E(); }
      counts.inside++;
      interrupt(item.node);
      sound.active |= playing;
    }
  };
  const interrupt = (node) => {
    const context = {written: 0, plan: node.plan.slice()};
    log.push('i');
    counts.interrupts++;
    stack.push(context);
    sound.interrupt();
    context.written = Infinity;
    fire(context);
    stack.pop();
  };
  const write = (register, value) => {
    log.push('w'+register+','+value);
    counts.writes++;
    if (stack.length) {
      const context = stack[stack.length-1];
      context.written++;
      fire(context);
    }
  };
  const sound = own ? own.sound : new CPCSoundManager(write);
  sound.write = write;
  sound.onEvent = () => {
    log.push('s');
    counts.events++;
    // přerušení, které přišlo do události před jejím prvním zápisem
    if (stack.length) { fire(stack[stack.length-1]); }
  };
  loadState(sound, bytes(record.state0));
  // co zapsal konstruktor (SOUND RESET), není záznam
  log.length = 0;
  counts.writes = 0;

  const {nodes, want} = tree(record.events);
  for (const node of nodes) {
    if (node.kind === 'i') {
      interrupt(node);
      continue;
    }
    const event = node.event;
    const context = {written: 0, plan: node.plan.slice()};
    log.push(node.kind);
    counts.calls++;
    stack.push(context);
    // přerušení, které přišlo do volání před jeho prvním zápisem
    fire(context);
    let result = 0;
    switch (node.kind) {
      case 'queue': result = (own ? own.queue(event[1], event[2]) : sound.queue(event[2])) ? 1 : 0; break;
      case 'release': sound.release(event[2]); break;
      case 'hold': result = sound.hold() ? 1 : 0; break;
      case 'continue': sound.continue1EE6(); break;
      case 'check': result = sound.check(event[2]); break;
      case 'reset': sound.reset(); break;
      case 'ampl': result = sound.amplEnvelope(event[2], event[3]) ? 1 : 0; break;
      case 'tone': result = sound.toneEnvelope(event[2], event[3]) ? 1 : 0; break;
      default: throw new Error('neznámé volání '+node.kind);
    }
    // přerušení po posledním zápisu volání (a ta, na která model nedošel)
    context.written = Infinity;
    fire(context);
    stack.pop();
    log.push('e'+result);
  }
  counts.inside = counts.inside;
  check(log.length === want.length, () => what+': model dal '+log.length+' událostí, originál '+want.length);
  for (let i = 0; i < Math.min(log.length, want.length); i++) {
    check(log[i] === want[i], () => what+': událost '+i+' je '+log[i]+', originál '+want[i]
          +' (před ní '+want.slice(Math.max(0, i-6), i).join(' ')+')');
    if (log[i] !== want[i] && !process.env.PYJ_ALL) { break; }
  }
  if (record.state1) { compareState(sound, record.state1, check, what+': po záznamu'); }
  return counts;
}

/**
 * Stav modelu proti paměti firmwaru, pole po poli.
 * @param {CPCSoundManager} sound - Model.
 * @param {string} state - Paměť `$B550`–`$B7F9`, base64.
 * @param {function} check - Kontrola.
 * @param {string} what - Do hlášení.
 * @param {Array} [skip] - Jména polí, která se neporovnávají.
 */
export function compareState(sound, state, check, what, skip) {
  for (const [name, got, wanted] of fields(sound, bytes(state))) {
    if (skip && skip.includes(name)) { continue; }
    check(got === wanted, () => what+' je '+name+' '+hex(got)+', originál '+hex(wanted));
  }
}
