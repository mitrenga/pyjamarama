# Data vytažená z originálu

Commituje se. Každý soubor má nástroj, který ho vyrobí — jinak by to nebyl
podklad, ale ruční práce.

| soubor | co v něm je | vyrábí |
|---|---|---|
| `global.json` | výchozí stav hry: životy (3), startovní místnost a poloha Wallyho, rámeček – operandy startu `$B2FB` | `tools/mkglobal.py` |
| `zx/tape.json` | čtyři znějící bloky kazety: hlavička a BASIC časováním ROM, dva turbo bloky (obrázek, program) – pilot, synchronizace, délky bitů, pauzy | `tools/mktape.py` |
| `zx/loading.json` | blok úvodního obrázku z kazety (6915 B base64: příznak, 6912 B obrázku, bajt součtu zavaděče, parita), kam se nahrává, co udělá BASIC před ním, barvy pruhů | `tools/mktape.py` |
| `zx/rooms.json` | úseky paměti originálu pro stavbu místností: ukazatele a seznamy 30 místností (`$8D2E`), 66 prvků (`$8CAA`) – řetězce tiskové rutiny – a znaky, které tisknou, předměty místností (`$8535`), barvy stírání (`$E1F5`), tři znaky rámu; `operands` = stav v operandech instrukcí (znaková sada, znaková rutina); `rooms` = přehled pro člověka | `tools/dumprooms.py` (po `tools/tracerooms.py`) |
| `zx/sprites.json` | tabulka adres 192 řádků videopaměti (`$906B`) a 200 spritů 16 × 16 (`$91EB`, 32 B na sprite; sprite předmětu n je `$50` + n); `state` = výchozí stavový bajt | `tools/dumpsprites.py` |
| `zx/panel.json` | text panelu (`$826C`), plná sklenice mléka (`$8302`), jména 32 předmětů (`$E479`), `FULL` / `EMPTY`, písmo textů (`$C18B`, znaky `$1F`–`$5F`); `objects` = jména čitelně | `tools/dumppanel.py` |
| `zx/game.json` | úseky paměti originálu pro hlavní smyčku (M3): ukazatele a skripty 30 místností (`$82C6`, `$858F`–`$898E`), tabulka skoku (`$AF7B`), prázdná sklenice mléka (`$8362`), dna místností a místa návratu Wallyho (`$C032`, `$C058`), hlídač východu (`$BF52`) a výchozí hodnoty proměnných, které hra čte dřív, než je zapíše (`$8210`, `$AC49`, `$AD80`, `$AEB6`, `$FC60`) ; **M4**: co čte celá hra (`build/rules/reads.json`) – ceny předmětů v procentech (`$8491`), texty konce a závěru (`$B00E`–`$B20F`, `$B706`–`$BD9F`), znaková sada textů (`$C28B`), barvy (`$E1F5`), tabulky nepřátel a zařízení místností, seznam jídla (`$EE4D`), vlny vložené hry (`$F449`); **ukázková hra** (`build/demo/reads.json`): skript `$F905`–`$FC5F`, ukazatel a příznak `$820E`–`$8210`; 48 úseků, 5 478 B | `tools/dumpgame.py` (po `tools/tracephysics.py`, `tools/tracerules.py` a `tools/tracedemo.py`) |
| `zx/sound.json` | zvuk (M6): bajty `$8000`–`$9C31`, ze kterých šum vložené hry `$AFE2` bere délky pulzů a které ostatní soubory nemají – `segments` = data, která hra sama nečte (4 úseky, 603 B), `filler` = úseky, kde jsou instrukce programu, **jen klíč a délka** (7 úseků, 1 086 B – remake tam má vlastní výplň); `tune` = úvodní melodie `$F678`: 90 not `$F6F7` a tabulka 17 tónů `$F7AD` | `tools/dumpsound.py` (po `tools/dumpgame.py`) |
| `zx/screen.json` | text titulky (`$B0B3`, řádek 23, sloupec 4) a znakové sady tiskové rutiny | `tools/dumpscreen.py` |
| `zx/colours.json` | **barvy spritů po bodech** pro `COLOURS: NO CLASH` verze ZX (operátor 2026-12-25): Wally – 46 postav 16 × 32 (dva sprity sady `$91EB` nad sebou; klipy a dvojice říká `GameLogic.WALLY_FIGURES`) a **ležící Wally** jako druhý sprite `wallyLying` – 1 postava 32 × 16 (sprity `$4D` a `$4E` vedle sebe, `GameLogic.LYING_FIGURES`) – jako řádky znaků palety (`GameLogic.COLOUR_PENS`, 15 barev ZX Spectra), ve formátu editoru spritů svision (R-068). **Upravuje ho editor** na `/spriteEditor` (jen `$devMode`; `db/editorSpriteList.php`, `db/editorSaveSprite.php`) – měnit jde jen barva bodu, tvar je originál a drží ho server i `tools/mkcolours.mjs`. Soubor musí být zapisovatelný pro webový server (`tools/checkPerms.sh --fix`); do paměti workeru nejde, worker z něj dělá masky (`GameLogic.loadColours`) | editor spritů; tvar `tools/mkcolours.mjs` |
| `c64/screen.json` | verze C64: text úvodu, texty menu originálu, jména kláves, písmo 8 × 16, tabulky řádků a úvodní obrázek (barvy `$8F67`, bitmapa `$9267`); `title` a `menu` = čísla z operandů | `tools/c64/dumpscreen.py` |
| `c64/tape.json` | verze C64: čísla turbo zavaděče z operandů (`loader`), tvar bloku na pásce (`tape` – počty a šířky pulzů, **bez bajtů**), jméno souboru a zprávy KERNALu z ROM, změřené okamžiky nahrání | `tools/c64/mktape.py` |
| `c64/rooms.json` | verze C64: seznamy 30 místností, 66 prvků, znakové sady a řetězce (co se tiskne), předměty a polohy, barvy, tabulky řádků; `operands` = stav v operandech instrukcí | `tools/c64/dumprooms.py` (po `trace*`) |
| `c64/sprites.json` | verze C64: 205 tvarů 16 × 16 (`$2397`), tabulky poloh sprajtů a adres bloků | `tools/c64/dumprooms.py` |
| `c64/panel.json` | verze C64: sklenice mléka, adresy bodových řádků bitmapy, jména předmětů, pruh panelu, `FULL` / `EMPTY` | `tools/c64/dumprooms.py` |
| `c64/game.json` | verze C64: tabulky hry (50 úseků, 4 624 B; od ukázkové hry i její skript `$4CFD`–`$5056` a adresy deseti úseků `$5057` / `$5061` – `tools/c64/tracedemo.py`) – skripty 30 místností (`$1A3A`), tabulky podmínek a akcí interpretu, místa návratu (`$434A`), skok (`$468A`), seznam hlídače (`$815E`), od C64-M4 tabulka rutin místností (`$7EA4`), jídlo (`$8789`), data nepřátel a zařízení, vlny vložené hry, texty závěru a obrazovek konce, výchozí hodnoty proměnných; `state` = bajty nulové stránky, které má stroj po nahrání (`$15`, `$FF`) | `tools/c64/dumpgame.py` (po `tracephysics.py` a `tracerules.py`) |
| `c64/sound.json` | verze C64, zvuk (C64-M6): hudba úvodu, kterou hraje obsluha IRQ `$0AB4` – tabulka kmitočtů SID `$0B82` / `$0BA5` (35 not), tři seznamy dvojic nota – délka (`$0BC8`, `$0BE9`, `$0CCA`) a perioda přerušení 16 422 cyklů; 453 B. Efekty hry v datech nejsou – jsou to konstanty v kódu | `tools/c64/dumpsound.py` |
| `cpc/screen.json` | verze CPC: texty titulky a nahrávací obrazovky, písmo, tabulka adres 200 řádků videopaměti, barvy per | `tools/cpc/dumpscreen.py` |
| `cpc/tape.json` | verze CPC: čísla vlastního zavaděče (`loader`), tvar dvou bloků na pásce (`tape` – počty a šířky pulzů, **bez bajtů programu**), příkazy BASICu, jméno souboru, texty a barvy firmwaru (`firmware`), změřené okamžiky nahrání | `tools/cpc/mktape.py` |
| `cpc/rooms.json` | verze CPC: seznamy 30 místností, prvky, znakové sady a řetězce, předměty, barvy per, tabulka řádků (16 úseků, 8 286 B); `operands` = stav v operandech instrukcí | `tools/cpc/dumprooms.py` (po `trace*`) |
| `cpc/sprites.json` | verze CPC: sprity režimu 0 (2 úseky, 8 128 B) | `tools/cpc/dumprooms.py` |
| `cpc/panel.json` | verze CPC: sklenice mléka, jména předmětů, text panelu, `FULL` / `EMPTY` (11 úseků, 1 450 B) | `tools/cpc/dumprooms.py` |
| `cpc/game.json` | verze CPC: tabulky hry (102 úseků, 4 503 B; od CPC-M5 i to, co čtou záznamy nepřátel po druzích – místa návratu po ztrátě života všech 30 místností) – skripty 30 místností, tabulky podmínek a akcí interpretu, tabulky Wallyho, seznam hlídače, tabulka rutin místností `$452C` a data nepřátel a zařízení, jídlo `$4E11`, vlny vložené hry, texty závěru a obrazovek konce, bloky pro frontu zvuku, skript ukázky, výchozí hodnoty proměnných; `demo` = změřená čísla originálu | `tools/cpc/dumpgame.py` (po `tracedemo.py`, `tracephysics.py` a `tracerules.py`) |
| `cpc/sound.json` | verze CPC: hudba titulky a **zvuky hry** (12 bloků `SOUND QUEUE` `$A7F5`–`$A860`, od CPC-M6 je čte i hra) – seznam obálek `$2080`, tři seznamy not, bloky pro frontu zvuku, tabulka period (5 úseků, 838 B), `tune` = délka snímku a kola | `tools/cpc/dumpsound.py` |

Soubory M2 jsou **úseky paměti originálu** (`segments`): worker je položí
na adresy originálu a převedené rutiny nad nimi běží. Jsou to jen data –
nástroj odmítne úsek, který zasahuje do instrukcí (`data_file()`).

**Úseky jsou v datech pod klíči, ne pod adresami** (operátor 2026-12-24,
všechny tři verze):

- úsek je `{"key": "emptyGlassOfMilk", "bytes": "…"}` (base64); stav
  v operandech instrukcí a výchozí stavové bajty (`operands`, `state`) jsou
  `{"key", "value"}`; `filler` zvuku verze ZX `{"key", "length"}`
- kde klíč v paměti leží, ví **jen tabulka aplikace** ve třídě, která data
  do paměti klade: `RoomRenderer.MEMORY` (`app/<verze>/roomRenderer.js` –
  místnosti, sprity, panel, hra, na ZX i zvuk), `ScreenComposer.MEMORY`
  (obrazovky mimo hru C64 a CPC; CPC má pro první blok kazety ještě
  `TAPE_MEMORY`, ZX `CHARSETS`) a `TitleTune.MEMORY` (seznamy hudby C64,
  data zvuku CPC)
- nástroje `dump*` drží každý klíč proti té tabulce (`svision/tools/retro/datakeys.py`,
  u ZX `tools/simlib.py` `check_keys()`) – když nesedí, vypíšou řádky,
  které do ní patří
- klíč, který má v souboru víc úseků (hra čte jen kousky tabulky), nese
  pořadí podle adresy: `gameVariables1`–`39` (C64), `scriptData1`–`36`
  (CPC), `elementStrings1`–`8` (ZX)
- **poznámky v datech nejsou** (`note`, `what`, délky, adresy tabulek
  a přehledy, které hra nečte): co úsek je, říká klíč a komentář u něj
  v nástroji `dump*`
- ★ adresy, které jsou **hodnotou**, v datech zůstaly: ukazatele uvnitř
  bajtů originálu a parametry obrazovek mimo hru (`title.text`,
  `title.colors.from`, `menu.text` na C64, `title.inks`, `title.list`,
  `loading.list` na CPC, `defaultCharset` na ZX), parametry zavaděčů
  v `tape.json`

Hra má verzi na platformu (R-065): `global.json` je společný, data jedné
verze jsou v `data/<platforma>/` a jejich klíč tu cestu nese (`zx/tape`) –
v `db/appData.php`, v `localStorage` i v `loadDataFiles()`.

Co v datech **není**: program originálu. Každý soubor, který si model bere
přes `loadDataFiles()`, musí být i v `$files` v `../db/appData.php`.
