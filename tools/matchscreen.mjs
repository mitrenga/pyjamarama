#!/usr/bin/env node
/**
 * Obrazovky originálu mimo hru složené **kódem, který jde do prohlížeče**,
 * proti videopaměti běžícího originálu, bajt po bajtu.
 *
 *   ./tools/mksnapshot.sh && ./tools/mktape.py && ./tools/dumpscreen.py && ./tools/tracescreen.py && ./tools/matchscreen.mjs [--verbose]
 *
 * `app/zx/screenComposer.js` složí z `data/zx/screen.json` a z úvodního
 * obrázku (`data/zx/loading.json`) **titulku** – obrázek s textem `PRESS A
 * KEY TO CONTINUE` tištěným převodem rutiny `$E18F` písmem hry – a porovná
 * všech 6912 bajtů s `build/ref/title.scr` (`tools/tracescreen.py`).
 *
 * Zkouška nástroje: `PYJ_COMPOSER=cesta/k/kopii.js` podstrčí kopii skladatele
 * se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { ScreenComposer } = await import(path.resolve(ROOT, process.env.PYJ_COMPOSER || 'app/zx/screenComposer.js'));

const verbose = process.argv.includes('--verbose');
const hex = (v, n = 2) => '$'+v.toString(16).toUpperCase().padStart(n, '0');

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
function where(offset) {
  if (offset >= 0x1800) {
    const cell = offset-0x1800;
    return `atribut řádek ${cell >> 5} sloupec ${cell & 31}`;
  }
  const row = ((offset >> 11) << 3) | ((offset >> 5) & 7);
  return `bitmapa řádek ${row} linka ${(offset >> 8) & 7} sloupec ${offset & 31}`;
}
function compare(mine, name) {
  const want = fs.readFileSync(path.join(ROOT, 'build/ref', name+'.scr'));
  for (let i = 0; i < 6912; i++) {
    count(mine[i] === want[i], () => `${name}: ${where(i)}  mám ${hex(mine[i])} originál ${hex(want[i])}`);
  }
}

function main() {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/zx/screen.json'), 'utf8'));
  const loading = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/zx/loading.json'), 'utf8'));
  // the block as it lies on the tape: the flag, then the picture
  const picture = ScreenComposer.base64(loading.screen).subarray(1, 6913);
  const composer = new ScreenComposer(data);

  const c0 = checks, d0 = diffs;
  const screen = ScreenComposer.newScreen();
  composer.title(screen, picture);
  compare(screen, 'title');
  section('obrazovka title (6912 B)', c0, d0);
  // the text itself: how many bytes of the picture the string changed
  let changed = 0;
  for (let i = 0; i < 6912; i++) { if (screen[i] !== picture[i]) { changed++; } }
  count(changed > 0, () => 'text titulky obrázek nezměnil');
  console.log(`  text titulky změnil ${changed} bajtů obrázku`);

  console.log(`matchscreen: ${checks} kontrol, **${diffs} rozdílů**`);
  process.exit(diffs ? 1 : 0);
}

main();
