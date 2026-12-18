#!/usr/bin/env node
/**
 * Obrazovky originálu C64 mimo hru složené **kódem, který jde do
 * prohlížeče**, proti obrazu běžícího originálu, bajt po bajtu.
 *
 *   tools/c64/tracescreen.py && tools/c64/dumpscreen.py && tools/c64/matchscreen.mjs [--verbose]
 *
 * `app/c64/screenComposer.js` (rutiny originálu nad úseky jeho paměti
 * z `data/c64/screen.json`) složí sedm obrazovek ve stejném pořadí, v jakém
 * je originál nakreslil v simulátoru (`build/c64/screen/screens.json`):
 * úvod, menu ovládání, joystick, tři otázky na klávesy a menu s novými
 * klávesami. Porovnává se bitmapa (8 000 B), matice barev (1 000 B),
 * rámeček a sedm bajtů ovládání `$4235`–`$423B`.
 *
 * **Druhý svědek**: úvod proti paměti VICE na `$509B`
 * (`build/c64/vice-title.bin`, `tools/c64/mksnapshot.py`) – týž obraz
 * z emulátoru celého stroje.
 *
 * Zkouška nástroje: `PYJ_COMPOSER=cesta/k/kopii.js` podstrčí kopii skladatele
 * se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { ScreenComposer } = await import(path.resolve(ROOT, process.env.PYJ_COMPOSER || 'app/c64/screenComposer.js'));

const verbose = process.argv.includes('--verbose');
const hex = (v, n = 2) => '$'+v.toString(16).toUpperCase().padStart(n, '0');
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

let checks = 0, diffs = 0, shown = 0;
function count(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (verbose && shown++ < 40) { console.log('  '+what()); }
  }
  return ok;
}
function section(title, c0, d0) {
  console.log(`${title.padEnd(58)} ${String(checks-c0).padStart(7)} kontrol, ${diffs-d0} rozdílů`);
}

function compare(name, screen, composer, want) {
  const c0 = checks, d0 = diffs;
  for (let i = 0; i < 8000; i++) {
    count(screen.bitmap[i] === want.bitmap[i],
          () => `${name}: bitmapa řádek ${Math.floor(i/320)} sloupec ${Math.floor(i/8)%40} linka ${i&7}  mám ${hex(screen.bitmap[i])} originál ${hex(want.bitmap[i])}`);
  }
  for (let i = 0; i < 1000; i++) {
    count(screen.matrix[i] === want.matrix[i],
          () => `${name}: barva řádek ${Math.floor(i/40)} sloupec ${i%40}  mám ${hex(screen.matrix[i])} originál ${hex(want.matrix[i])}`);
  }
  if (want.border !== undefined) {
    count(screen.border === want.border, () => `${name}: rámeček ${screen.border}, originál ${want.border}`);
  }
  if (want.controls) {
    for (let i = 0; i < 7; i++) {
      count(composer.memory[0x4235+i] === want.controls[i],
            () => `${name}: (${hex(0x4235+i, 4)}) je ${hex(composer.memory[0x4235+i])}, originál ${hex(want.controls[i])}`);
    }
  }
  section('obrazovka '+name, c0, d0);
}

function main() {
  const composer = new ScreenComposer(json('data/c64/screen.json'));
  const cases = json('build/c64/screen/screens.json').cases;
  const want = {};
  for (const c of cases) {
    want[c.name] = {bitmap: bytes(c.bitmap), matrix: bytes(c.matrix), border: c.border, controls: c.controls, key: c.key};
  }
  const key = (name) => [want[name].key.m36, want[name].key.m37];

  const title = composer.title();
  compare('title', title, composer, want.title);
  // druhý svědek: VICE
  const vice = fs.readFileSync(path.join(ROOT, 'build/c64/vice-title.bin'));
  compare('title × VICE', title, composer,
          {bitmap: vice.subarray(0xE000, 0xE000+8000), matrix: vice.subarray(0xCC00, 0xCC00+1000)});
  // obrázek a text: kolik buněk úvodu není prázdných
  let cells = 0;
  for (let i = 0; i < 1000; i++) { if (title.matrix[i] !== 0x11) { cells++; } }
  count(cells > 300, () => 'úvod je prázdný');
  console.log(`  úvod: ${cells} buněk s jinou barvou než výplň`);

  compare('menu', composer.menu5312(), composer, want.menu);
  compare('joystick', composer.joystick5331(), composer, want.joystick);
  compare('defineLeft', composer.define534B(0), composer, want.defineLeft);
  compare('defineRight', composer.define534B(1, ...key('defineRight')), composer, want.defineRight);
  compare('defineJump', composer.define534B(2, ...key('defineJump')), composer, want.defineJump);
  composer.define534B(3, ...key('menuKeys'));
  compare('menuKeys', composer.menu5312(), composer, want.menuKeys);

  console.log(`matchscreen (C64): ${checks} kontrol, **${diffs} rozdílů**`);
  process.exit(diffs ? 1 : 0);
}

main();
