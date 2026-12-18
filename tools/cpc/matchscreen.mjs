#!/usr/bin/env node
/**
 * Akceptace CPC-M1, obrazovky mimo hru: skladatel proti originálu.
 *
 *   ./tools/cpc/tracescreen.py && ./tools/cpc/dumpscreen.py && ./tools/cpc/matchscreen.mjs
 *
 * `app/cpc/screenComposer.js` nad `data/cpc/screen.json` proti záznamu
 * `build/cpc/screen/screens.json`:
 *
 * - **titulka programu** (`$34E2` po čekání na klávesu): celých 16 KB
 *   videopaměti, 16 per, rámeček, režim
 * - **obrazovka při nahrávání** (kód prvního bloku kazety `$2000`): totéž,
 *   a co blok zapsal do svých operandů (`$204F`, `$211B`)
 * - totéž namalované: `CPCVideoRAM` svision (režim 0, pera) dá z obou
 *   obrazovek tytéž body jako nezávislé dekódování záznamu v nástroji
 * - pruh menu: řádky nápisu `Pyjamarama!` na titulce a prázdno pod nimi
 *
 * `PYJ_COMPOSER=cesta/k/kopii.js` podstrčí kopii se záměrnou chybou.
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
await import(path.join(ROOT, 'app/svision/tools/nodeEnv.mjs'));
const { ScreenComposer } = await import(path.resolve(ROOT, process.env.PYJ_COMPOSER || 'app/cpc/screenComposer.js'));
const { CPCVideoRAM } = await import(path.join(ROOT, 'app/svision/js/platform/canvas2D/cpc/cpcVideoRAM.js'));
const { CPCColor } = await import(path.join(ROOT, 'app/svision/js/platform/canvas2D/cpc/cpcColor.js'));
const { ScreenLayout } = await import(path.join(ROOT, 'app/cpc/screenLayout.js'));

const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
let checks = 0, diffs = 0, shown = 0;
function check(ok, what) {
  checks++;
  if (!ok) {
    diffs++;
    if (shown++ < 12) { console.log('  ROZDÍL: '+(typeof what === 'function' ? what() : what)); }
  }
}
const hex = (value) => '$'+value.toString(16).toUpperCase();

const data = json('data/cpc/screen.json');
const record = json('build/cpc/screen/screens.json');

function compare(name, screen, want) {
  const video = bytes(want.video);
  check(screen.video.length === video.length, name+': délka videopaměti');
  for (let i = 0; i < video.length; i++) {
    check(screen.video[i] === video[i], () => name+': '+hex(0xC000+i)+' je '+hex(screen.video[i])+', originál '+hex(video[i]));
  }
  for (let pen = 0; pen < 16; pen++) {
    check(screen.inks[pen] === want.inks[pen], name+': pero '+pen+' je '+screen.inks[pen]+', originál '+want.inks[pen]);
  }
  check(screen.border === want.border, name+': rámeček');
  check(screen.mode === want.mode, name+': režim');
  // namalované knihovnou proti dekódování tady
  const ram = new CPCVideoRAM();
  ram.setMemory(screen.video);
  ram.setMode(screen.mode);
  ram.setPens(screen.inks);
  ram.setBorder(screen.border);
  const pixels = new Uint32Array(CPCVideoRAM.WIDTH*CPCVideoRAM.HEIGHT);
  ram.paint32(pixels, true, {});
  const rgb = (color) => { const [r, g, b] = CPCColor.rgb(color); return (0xFF000000 | (b << 16) | (g << 8) | r) >>> 0; };
  for (let y = 0; y < 200; y++) {
    for (let column = 0; column < 80; column++) {
      const value = video[(y >> 3)*80+(y & 7)*0x800+column];
      const pens = [((value >> 7) & 1) | (((value >> 3) & 1) << 1) | (((value >> 5) & 1) << 2) | (((value >> 1) & 1) << 3),
                    ((value >> 6) & 1) | (((value >> 2) & 1) << 1) | (((value >> 4) & 1) << 2) | ((value & 1) << 3)];
      for (let p = 0; p < 2; p++) {
        const want32 = rgb(want.inks[pens[p]]);
        for (let i = 0; i < 4; i++) {
          const x = column*8+p*4+i;
          check(pixels[y*CPCVideoRAM.WIDTH+x] === want32, () => name+': bod '+x+','+y+' je '+hex(pixels[y*CPCVideoRAM.WIDTH+x])+', má být '+hex(want32));
        }
      }
    }
  }
}

const composer = new ScreenComposer(data);
const title = composer.title();
compare('titulka', title, record.title);
const loading = new ScreenComposer(data).loading();
compare('nahrávání', loading, record.loading);
const tape = new ScreenComposer(data);
tape.loading();
for (const [address, value] of record.loading.writes) {
  if (address >= 0x2000 && address < 0x2872) {
    check(tape.tape[address] === value, 'nahrávání: ('+hex(address)+') je '+hex(tape.tape[address])+', originál '+hex(value));
  }
}
// podruhé nad popsanou videopamětí totéž (LOAD TAPE jde pustit znovu)
composer.memory.fill(0xFF, 0xC000);
compare('titulka podruhé', composer.title(), record.title);
tape.tape.fill(0xFF, 0xC000);
compare('nahrávání podruhé', tape.loading(), record.loading);
check(record.loading.writes.filter(([address]) => address >= 0x2000 && address < 0x2872).length === 4, 'blok zapsal čtyři bajty svých operandů');
check(bytes(record.loading.before.video).every((value) => value === 0), 'před prvním blokem je obrazovka prázdná');
check(JSON.stringify(record.loading.before.inks) === JSON.stringify(data.loading.inks), 'pera po BASICu');

// pruh menu: nápis je na řádcích 0 až LOGO_LINES − 1 titulky, pod ním do textu prázdno
const line = (video, y) => video.subarray((y >> 3)*80+(y & 7)*0x800, (y >> 3)*80+(y & 7)*0x800+80);
for (let y = 0; y < 200; y++) {
  const empty = line(title.video, y).every((value) => value === 0);
  if (y >= ScreenLayout.LOGO_LINES && y < ScreenLayout.LOGO_LINES+8) { check(empty, 'titulka: řádek '+y+' pod nápisem je prázdný'); }
}
check(!line(title.video, ScreenLayout.LOGO_LINES-1).every((value) => value === 0), 'titulka: poslední řádek nápisu není prázdný');
check(!line(title.video, 0).every((value) => value === 0) || !line(title.video, 1).every((value) => value === 0), 'titulka: nápis začíná nahoře');

console.log('matchscreen (CPC): '+checks+' kontrol, **'+diffs+' rozdílů**');
process.exit(diffs ? 1 : 0);
