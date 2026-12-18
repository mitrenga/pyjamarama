#!/usr/bin/env node
/**
 * Akceptace M2, sprity: kresba spritu převodem proti originálu.
 *
 *   ./tools/tracesprites.py && ./tools/matchsprites.mjs
 *
 * `RoomRenderer.spriteAAF2` nad pamětí z `data/zx/*.json` proti záznamu
 * `build/sprites/sprites.json`: každý z 200 spritů ve všech osmi posunech
 * na dvou řádcích a na okrajích obrazovky, na obrazovce plné vzorku – celá
 * videopaměť po každém kreslení a každý bajt, který originál zapsal jinam
 * (kromě uloženého ukazatele zásobníku).
 *
 * `PYJ_RENDERER` = kopie převodu se záměrnou chybou.
 */
import { newRenderer, json, bytes, Counter, STACK_POINTER } from './matchlib.mjs';

const counter = new Counter('matchsprites');
const record = json('build/sprites/sprites.json');
const pattern = bytes(record.pattern);
const renderer = newRenderer();
const memory = renderer.memory;
const seen = new Set();

for (const item of record.cases) {
  memory.set(pattern, 0x4000);
  memory[0xAAEB] = item.x;
  memory[0xAAEC] = item.y;
  memory[0xAAED] = 0;
  renderer.spriteAAF2(item.sprite);
  const expected = pattern.slice();
  for (const [offset, value] of item.changes) { expected[offset] = value; }
  counter.screen(memory, expected, 'sprite '+item.sprite+' na '+item.x+','+item.y);
  counter.writes(memory, item.writes, 'sprite '+item.sprite, STACK_POINTER);
  seen.add(item.sprite);
}
counter.check(seen.size === json('data/zx/sprites.json').count, 'záznam má všechny sprity z dat');
counter.done();
