#!/usr/bin/env node
// Obrázky strojů obrazovky SWITCH TO: čitelný zdroj
// tools/machineIconsSource.mjs → app/machineIcons.js, kde jsou kresby
// komprimované metodou svision pro barevné sprity (SpriteTool).
//
//   node tools/mkicons.mjs
//
// Zkouší obě metody barevných spritů (b90, braille) a bere tu, která dá méně
// znaků (ne bajtů – operátor 2026-12-25); každou kresbu po zakódování rozbalí a porovná se zdrojem bod
// po bodu. Paleta komprimovaného spritu nese místo barev jejich jména
// (`line`, `fill`, `red` …) – barvy dává verze (SwitchModel.DRAWING).
// Kresba, kterou zdroj značí `unpacked: true`, je v app/machineIcons.js
// čitelná a ladí se tam; nástroj ji odtud nejdřív přenese do zdroje. Bez
// značky ji zase zabalí.
// Není to build aplikace.
import '../app/svision/tools/nodeEnv.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { SpriteTool } = await import('../app/svision/js/spriteTool.js');
const { ICONS } = await import('./machineIconsSource.mjs');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'app/machineIcons.js');
const METHODS = ['b90', 'braille'];

let checks = 0;
let differences = 0;
const check = (ok, what) => {
  checks++;
  if (!ok) {
    differences++;
    console.log('  DIFF: '+what);
  }
};

// A picture the source marks `unpacked` is readable in the application's
// file and is tuned there: what the file has goes back to the source first.
const sourcePath = path.join(root, 'tools/machineIconsSource.mjs');
const block = (icon) => "    names: {"+Object.keys(icon.names).map((key) => key+": '"+icon.names[key]+"'").join(', ')+"},\n    sprite: [\n"+icon.sprite.map((row) => "      '"+row+"'").join(',\n')+"\n    ]\n";
if (Object.values(ICONS).some((icon) => icon.unpacked) && fs.existsSync(out)) {
  const { MachineIcons: before } = await import('../app/machineIcons.js?before='+Date.now());
  let source = fs.readFileSync(sourcePath, 'utf8');
  for (const [name, icon] of Object.entries(ICONS)) {
    const tuned = before.ICONS[name];
    if (icon.unpacked && tuned && typeof tuned != 'string' && (JSON.stringify(tuned.sprite) != JSON.stringify(icon.sprite) || JSON.stringify(tuned.names) != JSON.stringify(icon.names))) {
      const from = source.indexOf('    names: {', source.indexOf('\n  '+name+': {'));
      const to = source.indexOf('\n    ]\n', from)+'\n    ]\n'.length;
      source = source.slice(0, from)+block(tuned)+source.slice(to);
      icon.names = tuned.names;
      icon.sprite = tuned.sprite;
      console.log(name+': kresba z app/machineIcons.js přenesena do zdroje');
    }
  }
  fs.writeFileSync(sourcePath, source);
}

const packed = {};
let width = 0;
let height = 0;
for (const [name, icon] of Object.entries(ICONS)) {
  const w = icon.sprite[0].length;
  check(icon.sprite.every((row) => row.length == w), name+': every row as wide as the first');
  const used = new Set(icon.sprite.join(''));
  used.delete('.');
  check([...used].every((key) => key in icon.names) && Object.keys(icon.names).every((key) => used.has(key)), name+': the characters are the keys of names');
  const colors = {'.': false};
  Object.keys(icon.names).forEach((key) => {
    colors[key] = icon.names[key];
  });
  const data = {width: w, height: icon.sprite.length, frames: 1, directions: 1, colors: colors, sprite: [{grid: icon.sprite}]};
  let best = null;
  for (const method of METHODS) {
    const code = SpriteTool.encode(data, method);
    const back = SpriteTool.decode(code);
    check(back.width == w && back.height == icon.sprite.length && back.sprite.length == 1, name+' '+method+': the size');
    check(JSON.stringify(back.colors) == JSON.stringify(colors), name+' '+method+': the names');
    icon.sprite.forEach((row, y) => {
      check(back.sprite[0].grid[y] === row, name+' '+method+': row '+y);
    });
    check(!/['\\\n]/.test(code), name+' '+method+': nothing to escape in a string');
    // the measure is characters, not bytes (the operator, 2026-12-25)
    const chars = Array.from(code).length;
    if (best === null || chars < best.chars) {
      best = {method: method, code: code, chars: chars};
    }
  }
  packed[name] = icon.unpacked ? "{\n"+block(icon).replace(/^/gm, '  ').replace(/ +$/, '')+"  }" : "'"+best.code+"'";
  width = Math.max(width, w);
  height = Math.max(height, icon.sprite.length);
  console.log(name+': '+w+' x '+icon.sprite.length+', '+icon.sprite.join('').length+' bodů → '+best.method+' '+best.chars+' znaků'+(icon.unpacked ? ' – v aplikaci rozbalená' : ''));
}

if (differences == 0) {
  const text = fs.readFileSync(path.join(root, 'tools/machineIcons.template.js'), 'utf8')
    .replace('%WIDTH%', width).replace('%HEIGHT%', height)
    .replace('%ICONS%', () => Object.keys(packed).map((name) => "  "+name+": "+packed[name]).join(',\n'));
  fs.writeFileSync(out, text);
  // the file as the application reads it: every drawing unpacks to the source
  const { MachineIcons } = await import('../app/machineIcons.js?written='+Date.now());
  for (const [name, icon] of Object.entries(ICONS)) {
    const drawing = MachineIcons.drawing(name);
    check(JSON.stringify(drawing.grid) == JSON.stringify(icon.sprite) && JSON.stringify(drawing.names) == JSON.stringify(icon.names), name+': the written file unpacks to the source');
  }
}
console.log('mkicons: '+checks+' kontrol, '+differences+' rozdílů'+(differences ? ' – app/machineIcons.js se nezměnil' : ''));
process.exit(differences ? 1 : 0);
