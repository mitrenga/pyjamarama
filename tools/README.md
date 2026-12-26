# Nástroje projektu

Prefixy podle `../../METHODOLOGY.md`: `dump*` (data z originálu),
`trace*` (záznam z běhu), `match*` (porovnání), `mk*` (artefakty),
`run*` (běh kódu aplikace bez prohlížeče), `*lib` (sdílené).

Spouští se z kořene projektu. Nástroje v Node jsou `*.mjs` a jako první si
berou `app/svision/tools/nodeEnv.mjs` (R-001); kód aplikace načítají z `app/`,
worker jako klasický skript. Každý `match*` má proměnnou prostředí, kterou
se mu podstrčí kopie převodu se záměrnou chybou (zkouška nástroje).

| nástroj | co dělá |
|---|---|
| `pyjlib.py` | **jedno místo, kde je napsané, co je na kazetě**: bloky TZX, zavaděč z BASICu (parametry z operandů), turbo bloky, rozpletení programu (`unscramble()`: XOR úvodním obrázkem, pak XOR registrem R), `memory_image(stage='loaded' / 'start')`, kontrolní soubory |
| `tapinfo.py [--basic] [kazeta]` | vypíše kazetu blok po bloku, BASIC, parametry zavaděče a vrstvy rozpletení |
| `mksnapshot.sh [kazeta [prefix]]` | kazeta → `build/pyjamarama-loaded.z80` (vstup `$FC89`, program zamíchaný) a `build/pyjamarama.z80` (start `$8200`, rozpletený simulovaným procesorem) – simulované nahrání pulz po pulzu, ne build |
| `matchimage.py` | **akceptace M0**: obraz bez pulzů a bez CPU × simulované nahrání × rozpletení simulovaným procesorem × kazeta Trade Copy – 231 216 kontrol / 0; jiná sestavení (snapshot RZX, italské vydání) jen popíše |
| `matchloading.py [--write]` | **akceptace M0**: úvodní obrázek – blok × `.scr` × videopaměť po nahrání × Trade Copy × kopie `$64FF` ve snapshotu RZX – 34 560 kontrol / 0 |
| `traceloading.py [--analyze]` | co je vidět při nahrávání pulz po pulzu, snímek po snímku → `build/loading/` |
| `dumpscripts.py [místnost …]` | skripty místností originálu čitelně: 30 místností, předmět místnosti, 115 pravidel (podmínky → akce interpretu `$8C08`) |
| `tracestate.py [běh …]` | které bajty programu se za hry mění (skriptované běhy): 129 adres, z toho 4 v operandech instrukcí |
| `playtrace.py` | běh originálu se skriptem kláves → snímky, výpisy RAM, mapa pokrytí |
| `playrzx.py [--snapshot FILE]` | přehrání nahrávky RZX (★ nahrávka je z jiného sestavení programu než předloha; adresy `--watch` / `--loop` jsou jeho) |
| `mkrzxsnapshot.py` | předloha dovedená skriptem kláves do stavu, ve kterém nahrávka začíná → `build/pyjamarama-rzx.z80` (obraz sedí 6912 / 6912 B) |
| `tracebuilds.py` | vstupy nahrávky nad jejím sestavením a nad předlohou, instrukci po instrukci: shodných 1 997 816, pak se rozejdou v rutině spritu – nahrávka se nad předlohou přehrát nedá |
| `mkasm.py [--coverage] [--code-map] [--ctl-from-map]` | pokrytí z 10 skriptovaných běhů, mapa kódu (statický průchod + tabulky nepřímých skoků: 8 761 B kódu z 31 392 B), disassembly → `sources/asm/` |
| `mkglobal.py` | výchozí stav hry z operandů startu `$B2FB` (životy, startovní místnost a poloha) → `data/global.json` |
| `mktape.py` | čtyři bloky kazety, jak znějí (časování, pilot, délky), a blok úvodního obrázku s čísly BASICu → `data/zx/tape.json`, `data/zx/loading.json` |
| `dumpscreen.py` | text titulky `$B0B3` (adresa a poloha z operandů `$B2C5`) a znakové sady → `data/zx/screen.json` |
| `tracescreen.py` | titulka originálu bez kláves → `build/ref/title.scr` |
| `matchscreen.mjs` | **akceptace M1**: `app/zx/screenComposer.js` (tisková rutina `$E18F` / `$C100`) skládá titulku z dat proti videopaměti originálu – 6 913 kontrol / 0; `PYJ_COMPOSER` = kopie se záměrnou chybou |
| `matchtape.mjs` | **akceptace M1**: LOAD TAPE – data proti kazetě, pulzy, videopaměť po krocích nahrávání (`app/zx/romLoader.js`) proti `traceloading` – 2 424 003 kontrol / 0; `PYJ_LOADER` = kopie se záměrnou chybou (musí ležet v `app/zx/`) |
| `runworker.mjs` | **akceptace M1 až M6**: `app/zx/gameWorker.js` v atrapě workeru – protokol, `headless`, start hry proti videopaměti originálu, **všech 258 záznamů `tracerules` přehraných přes `controls` a `tick`** (otisk videopaměti každého snímku včetně letu rakety po nasčítaném čase, zvuky, smyčka vložené hry, obrazovky konce s puštěním a stiskem, `gameOver` s výhrou a procenty), krátký stisk, semínko, hodiny 30 ms, pauza, žádné dohánění (R-046), `immortal`, `pokes`; **M6**: u každého snímku zápisy zvuku v pořadí a právě se zvuky, `holdMs` = tik nebo délka zvuku, hodiny hry `clock` navazují a po zdržení jdou se skutečným časem – 3 108 865 kontrol / 0 (s celou dohranou hrou); `PYJ_WORKER` = kopie se záměrnou chybou (v `app/zx/`) |
| `../svision/tools/retro/datakeys.py` | **klíče úseků v datech** (operátor 2026-12-24): data nesou klíč, adresu drží tabulka aplikace (`RoomRenderer.MEMORY`, `ScreenComposer.MEMORY`, `TitleTune.MEMORY`); `Table.check()` drží klíče nástrojů `dump*` proti ní a vypíše řádky, které v ní chybí, `write()` zapíše datový soubor, klíč s více úseky dostane pořadí; používají ho `simlib.py`, `c64/simlib.py` a `cpc/simlib.py` |
| `simlib.py` | **volání rutin originálu v simulátoru** nad obrazem paměti: `machine()`, `call(adresa, registry, zastávky)`, paměť `Watched` (co se četlo dřív, než se zapsalo; co se zapsalo), bajty instrukcí z disassembly, zápis datového souboru z úseků (`data_file()` – úsek nesmí zasahovat do kódu) |
| `tracerooms.py` | start hry v každé z 30 místností (i s příznaky seznamu `$DE`) a přechod do další místnosti: videopaměť po stavbě, po panelu a po každém kroku stírání, zápisy programu → `build/rooms/rooms.json`; čtená data → `reads.json` |
| `dumprooms.py` | seznamy místností, prvky, znaky, předměty místností, barvy stírání, stav v operandech → `data/zx/rooms.json` (tabulky průchodem dat, řetězce a znaky podle toho, co stavba četla; průchod kontroluje úplnost) |
| `dumpsprites.py` | tabulka řádků `$906B` (ověřená vzorcem) a 200 spritů `$91EB` → `data/zx/sprites.json` |
| `dumppanel.py` | text panelu, sklenice mléka, jména 32 předmětů, `FULL` / `EMPTY`, písmo → `data/zx/panel.json` |
| `tracesprites.py` | `$AAF2` pro každý z 200 spritů ve všech posunech a na okrajích, na obrazovce se vzorkem → `build/sprites/sprites.json` |
| `tracepanel.py` | `$E4DF` pro všech 1 024 dvojic předmětů a nádoby ve všech příznacích, životy, sklenice, text panelu → `build/panel/panel.json` |
| `matchlib.mjs` | společné pro `match*` od M2: převod `app/zx/roomRenderer.js` (`newRenderer()`) a hra `app/zx/gameLogic.js` (`newLogic()`, `PYJ_LOGIC`) nad pamětí z dat (**zbytek paměti `$A5`**, aby chybějící data i chybějící nulování byly vidět), porovnání celé videopaměti a zápisů; `PYJ_RENDERER` = kopie se záměrnou chybou |
| `matchrooms.mjs` | **akceptace M2**: místnosti – 2 534 658 kontrol / 0 |
| `matchsprites.mjs` | **akceptace M2**: sprity – 24 378 901 kontrol / 0 |
| `matchpanel.mjs` | **akceptace M2**: panel – 7 930 286 kontrol / 0 |
| `tracephysics.py [--list] [záznam …]` | **hlavní smyčka originálu průchod po průchodu** se skriptem kláves (150 záznamů, 179 749 průchodů, šest procesů naráz ≈ 5 min): klávesy, události v pořadí (zpoždění `$AC3C` a kroky stírání s otiskem videopaměti, zvuky `$AFB5`, bajty náhody), všechny zápisy průchodu, délka v T → `build/physics/<záznam>.json`, `index.json`, čtená data `reads.json`; M3 = bez nepřátel: `RET` na `$E735` a `$EE7A`, jinak jen zápisy do dat; vypíše pokrytí kódu M3 (1 283 z 1 287 instrukcí) |
| `dumpgame.py` | skripty místností, tabulka skoku, prázdná sklenice, dna místností a místa návratu, hlídač východu a výchozí hodnoty proměnných, které hra čte dřív, než je zapíše → `data/zx/game.json` |
| `matchphysics.mjs [záznam …]` | **akceptace M3**: `app/zx/gameLogic.js` proti záznamům – po každém průchodu celá videopaměť a program `$8200`–`$FEFF`, události v pořadí, vrstva Wallyho proti mazání originálu – 8 238 794 932 kontrol / 0; `PYJ_LOGIC` = kopie se záměrnou chybou |
| `tracerules.py [--list] [záznam …]` | **celá hra originálu bez záplat kódu** průchod po průchodu (258 záznamů, 239 719 průchodů, z toho 38 076 vložené hry; šest procesů ≈ 35 min): hranice průchodu `$B33F` a `$F491`, konec na titulce `$B2C5`; události v pořadí – zpoždění, kroky stírání, zvuky a šum, bajty náhody, kroky rakety, kroky závěru, zpoždění vložené hry, čekání na klávesu (stiskne ji nástroj); starty jinde jen zápisy do dat → `build/rules/<záznam>.json`, `index.json` (pokrytí 4 068 z 4 080 instrukcí kódu hry, změřené délky), `reads.json` |
| `matchrules.mjs [záznam …]` | **akceptace M4**: `app/zx/gameRules.js` proti záznamům – po každém průchodu celá videopaměť a program `$8200`–`$FEFF`, události v pořadí, vrstva Wallyho, obrazovky konce, výhra, kroky a procenta, změřené délky proti konstantám převodu – 10 988 253 785 kontrol / 0; `PYJ_RULES` = kopie se záměrnou chybou, `PYJ_SHOWN` = kolik rozdílů vypsat |
| `spritecolours.mjs [--stats]` | vlastní barvy nepřátel a zařízení pro `COLOURS: NO CLASH`: přehraje `build/rules/` a `build/entities/` nad převodem a každému spritu spočítá barvu, ve které je po průchodech originálu nejčastěji – vypíše tabulku `GameLogic.SPRITE_COLOURS` k vložení (≈ 1 min); `--stats` i rozložení barev a místnosti. Tabulka je pravidlo remaku, upravuje se ručně |
| `mkcolours.mjs [--check] [--seen]` | `data/zx/colours.json` (barvy Wallyho po bodech, formát editoru spritů svision) proti kresbě originálu: bod kresby bez barvy dostane barvu těla (jasně žlutá), barva mimo kresbu zmizí, paleta = `GameLogic.COLOUR_PENS`, klipy = `GameLogic.WALLY_FIGURES` a u ležícího Wallyho (sprite `wallyLying`, 32 × 16) `GameLogic.LYING_FIGURES`; `--check` jen hlásí – 47 postav, 10 843 bodů / 0; `--seen` přehraje záznamy a porovná dvojice spritů, které originál kreslí, s tabulkou (≈ 5 min). Barvy mění editor na `/spriteEditor` |
| `checkPerms.sh [--fix [skupina]]` | práva souborů, které ukládá editor spritů (`data/zx/colours.json`): vlastník vývojář, skupina `www-data`, `rw-rw-r--`; `--fix` používá sudo. Práva nejsou v gitu |
| `ruleslib.mjs` | společné pro `matchrules.mjs` a `matchentities.mjs`: přehrání záznamů originálu převodem `app/zx/gameRules.js` průchod po průchodu (celá videopaměť, celý program, události v pořadí, vrstva Wallyho, obrazovky konce); průchod se zápisem nástroje do dat (`pass.pokes`) dostane týž zápis |
| `mkfullgame.py [--from KROK]` | **celá dohraná hra od startu originálu**: plán řešení (předměty a východy v pořadí hádanek) a ke každému kroku hledání kláves A* nad snímky stavu simulátoru – čekání na nepřátele, žádná nechtěná výměna předmětu, jídlo cestou → `tools/fullgame.json` (klávesy po průchodech); 193 kroků plánu ≈ 50 min, výsledek 17 323 průchodů; stav po krocích v `build/fullgame/` |
| `mkicons.mjs` | sprajty strojů obrazovky SWITCH TO: čitelný zdroj `tools/machineIconsSource.mjs` (znak na bod, ladí se ručně) → `app/machineIcons.js` (generovaný; šablona `tools/machineIcons.template.js`) komprimované metodou svision pro barevné sprity – zkouší `b90` a `braille` a bere tu s méně znaky (vychází `braille`); každou kresbu rozbalí a porovná se zdrojem, 475 kontrol / 0; není to build |
| `mkicons.py --cpc` / `--c64` | nakreslí kresbu CPC / C64 po bodech znovu do zdroje `tools/machineIconsSource.mjs` (přepíše ruční úpravy – CPC operátor doladil ručně); ostatní bloky přebírá beze změny, ZX Spectrum nekreslí nikdy; po něm `mkicons.mjs` |
| `mkflight.mjs [--out testFlightPage.php]` | **test flight** verze ZX: záznam `fullgame` (`build/entities/fullgame.json`) → let `zx` ve stránce `testFlightPage.php` (klávesy po průchodech jako běhy, bajty registru R; 18 KB). Než data zapíše, přehraje je `app/zx/gameWorker.js` v atrapě workeru (`initData.flight`): videopaměť posledního obrazu každého ze 17 322 průchodů proti originálu / 0 rozdílů, pak obrazovky konce a `gameOver` s výhrou. Data letů všech verzí jsou přímo ve stránce (konstanta `FLIGHTS`, zapisuje `flightPage.mjs`); `testFlightPage.php` v kořeni je odkaz do `../testflights/pyjamarama/` |
| `traceentities.py [--list] [--keep] [záznam …]` | **nepřátelé a zařízení po druzích** (nadstavba `tracerules.py`, kód bez záplat): 18 druhů × místnost × vchod s hráčem, který jde za nepřítelem toho druhu (polohy z volání kolize `$8470`), totéž s málem energie a s posledním životem, stavy, které druh čte (helma, nůžky, zalité pasti, hasicí přístroj, magnet, pistole, ovladač pásu), každá místnost stáním a procházkami, vložená hra po vlnách, **místa mimo dosah běžné hry zápisem do dat uprostřed záznamu** (`$F3FA`, `$BDB4`) a **celá hra od startu** (`fullgame`) → `build/entities/<záznam>.json`, `index.json` (pokrytí instrukcí kódu nepřátel po rutinách, volání a dotyky kolize po druzích); 305 záznamů, šest procesů ≈ 25 min, `--keep` nahraje jen chybějící |
| `tracedemo.py` | **ukázková hra originálu** `$F80E`: originál v simulátoru bez záplat kódu od `$F80E` nad pamětí po nahrání, bez kláves, průchod = smyčka `$F834` → `build/demo/demo.json` (tvar záznamů `tracerules.py`, smyčka `d`), `reads.json` (vstup `dumpgame.py`), `index.json`; 1 058 průchodů, 12 s |
| `matchdemo.mjs` | `GameRules.demoF80E` a `passF834` proti záznamu ukázky přes `ruleslib.mjs` – 55 796 398 kontrol / 0; `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` |
| `matchentities.mjs [záznam …]` | **akceptace M5**: `app/zx/gameRules.js` proti záznamům `build/entities/` jako `matchrules` + každý druh má z vlastních záznamů provedenou každou instrukci svých rutin, dotyk a ztrátu života, místa mimo dosah provedená, celá hra od startu bez zápisu do dat dohraná v témž průchodu, náhoda jen z dosazeného zdroje (totéž semínko = týž obraz, `Math.random()` nevolaný); `PYJ_RULES` = kopie se záměrnou chybou |
| `tracesound.py [--list] [záznam …]` | **zvuk originálu zápis po zápisu** (M6): druhý průchod všech záznamů `tracerules.py` a celé dohrané hry se zapnutým odposlechem (`tracerules.record(…, sound=True)`) – ke každému průchodu každé volání efektu `$AFB5` (BC, DE, HL) a šumu `$AFE2` (ukazatel), každý `OUT ($FE),A` s časem v T-stavech od vstupu do rutiny a délka volání → `build/sound/<záznam>.json`, `index.json`; úvodní melodie `$F678` a pípnutí `$B499` volané samy → `tune.json`; bajty programu, které šum čte → `noise.json`; 259 záznamů, 257 042 průchodů, šest procesů ≈ 45 min |
| `dumpsound.py` | data zvuku → `data/zx/sound.json`: bajty `$8000`–`$9C31`, které šum čte a ostatní soubory `data/zx/` nemají (data jako úseky, úseky instrukcí jen adresami), a úvodní melodie (noty `$F6F7`, tabulka tónů `$F7AD`); pouští se po `dumpgame.py` |
| `matchsound.mjs [záznam …]` | **akceptace M6**: `app/zx/gameRules.js` přehrává záznamy `build/sound/` a po každém průchodu se drží počet volání zvuku, parametry, **každý zápis na port (čas i bajt) a délka volání**; `app/zx/titleTune.js` proti melodii a pípnutí originálu – 5 945 386 kontrol / 0; vypíše přehled efektů a kolik času zvuk bere; `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_TUNE` = kopie se záměrnou chybou (kopie `titleTune.js` musí ležet v projektu – je to ES modul) |
| `tracecadence.py [--cmio --passes N --list]` | délka průchodu hlavní smyčky `$B33F` v T-stavech: 100 922–129 272 T, průměr ≈ 103 900 T = 29,7 ms |

## Verze C64 – `tools/c64/`

Nástroje verze Commodore 64 mají vlastní podadresář (R-065: co nejde
sdílet, je v podadresáři platformy). Procesor je
`svision/tools/retro/sim6502.py`, svědek VICE přes
`svision/tools/retro/c64/c64emu.py`; ROM v `sources/rom/`.

| nástroj | co dělá |
|---|---|
| `c64/pyjc64lib.py` | **jedno místo, kde je napsané, co je na kazetě C64**: soubor KERNAL se zavaděčem, parametry zavaděče z operandů, turbo blok, rozpletení XOR, `memory_image(stage='loaded' / 'start')`, soubory T64 dokladů |
| `c64/simlib.py` | originál v simulátoru: `Machine` (CPU + VIC s rastrem z cyklů, CIA 1 s časovačem, klávesnicí a joystickem, páska pulz po pulzu, záznam zápisů do SID a VIC), `at_title()` / `at_menu()` / `at_start()` / `at_game()`, `save()` / `load()`, čtené a zapsané adresy, `data_file()` (úsek nesmí zasahovat do kódu) |
| `c64/mksnapshot.py [--crack]` | VICE nahraje kazetu a uloží paměť v šesti okamžicích → `build/c64/vice-*.bin`, cykly → `vice-load.json` (není to build aplikace) |
| `c64/matchimage.py` | **akceptace C64-M0**: obraz × VICE × rozpletení v simulátoru × crack – 206 656 kontrol / 0 |
| `c64/mkasm.py [--coverage]` | pokrytí ze skriptovaných běhů a disassembly → `sources/asm/c64/` |
| `c64/playtrace.py [běh] [--shots]` | běh originálu v simulátoru se skriptem kláves |
| `c64/c64screen.py` | obraz (hires + sprajty) z paměti jako PNG – pomůcka na dívání |
| `c64/tracecadence.py [--vice]` | délka průchodu hlavní smyčky `$4B3E` a ukázkové hry v simulátoru a ve VICE |
| `c64/tracescreen.py`, `c64/dumpscreen.py` | úvod a menu originálu → `build/c64/screen/`; texty, písmo, tabulky a obrázek → `data/c64/screen.json` |
| `c64/matchscreen.mjs` | **akceptace C64-M1**: `app/c64/screenComposer.js` – 72 057 kontrol / 0; `PYJ_COMPOSER` |
| `c64/traceloading.py` | turbo zavaděč v simulátoru nad celou páskou a pěti chybovými / umělými → `build/c64/loading/` |
| `c64/mktape.py` | čísla zavaděče, tvar bloku, zprávy KERNALu, změřené okamžiky → `data/c64/tape.json` |
| `c64/matchtape.mjs` | **akceptace C64-M1**: `app/c64/turboLoader.js` zápis po zápisu a bajt po bajtu – 1 453 090 kontrol / 0; `PYJ_LOADER` |
| `c64/runapp.mjs` | kostra aplikace bez prohlížeče: modely, menu s `PLATFORM` a scénou za ním (`menuScene.js`), dialogy, úvodní obrazovka s hudbou → ukázka → úvod, hra, LOAD TAPE celý až po úvod s hudbou, ukázka SOUNDS a zvuk snímku; hudba jako připravený skript kola (jednou udělaný, předání titulka → ukázka → titulka bez nového startu), efekty snímku jako připravený zvuk – 700 kontrol / 0 (dřív 9 109: kontrola pruhu titulky bajt po bajtu odpadla s pruhem) |
| `c64/tracedemo.py [--vice]` | **ukázková hra originálu C64** `$50B3`: originál v simulátoru bez záplat kódu od čekání úvodní obrazovky, bez kláves, průchod = smyčka `$50E4` → `build/c64/demo/demo.json` (tvar záznamů `tracerules.py`, smyčka `d`), `reads.json` (vstup `dumpgame.py`), `index.json`; 1 056 průchodů, 4 s; `--vice` = svědek času (čekání úvodu, délka ukázky a průchodu → `vice.json`, 40 s) |
| `c64/matchdemo.mjs` | `GameRules.demo50B3` a `pass50E4` proti záznamu ukázky přes `ruleslib.mjs`, číslo `ScreenLayout.TITLE_WAIT_MS` proti VICE – 68 998 668 kontrol / 0; `PYJ_RULES` / `PYJ_LOGIC` / `PYJ_RENDERER` / `PYJ_LAYOUT`; zkouška chybami `build/c64/mutants/demo/mutate.py` |
| `c64/browse.mjs` | verze C64 v bezhlavém Chromiu na vývojovém serveru (není to build): menu → úvodní obrazovka → ukázka → klávesa → hra; `PYJ_BROWSE_DEMO=1` celá ukázka a úvod po ní, `PYJ_BROWSE_TAPE=1` LOAD TAPE → úvod → menu; snímky `build/c64/shots/browser/` |
| `c64/runworker.mjs` | **akceptace C64-M1 až C64-M3**: `app/c64/gameWorker.js` v atrapě workeru, od C64-M3 přehrává všech 163 záznamů `tracephysics.py` přes zprávy (≈ 2 min) – 771 711 kontrol / 0; od C64-M5 i celou dohranou hru `build/c64/entities/fullgame.json` – 2 435 767 kontrol / 0; `PYJ_WORKER`, `PYJ_RECORDS`, `PYJ_SHOWN`, `PYJ_WHERE` |
| `c64/mkflight.mjs [--out testFlightPage.php]` | **test flight** verze C64: záznam `fullgame` (`build/c64/entities/fullgame.json`) → let `c64` ve stránce `testFlightPage.php` (klávesy po průchodech jako běhy, bajty řádku rastru; 19 KB). Než data zapíše, přehraje je `app/c64/gameWorker.js` v atrapě workeru (`initData.flight`): otisk obrazu posledního snímku každého ze 17 626 průchodů proti originálu / 0 rozdílů, pak obrazovky konce a `gameOver` s výhrou. `testFlightPage.php` v kořeni je odkaz do `../testflights/pyjamarama/`; stránka `?testFlight` hraje let verze, kterou má hráč zvolenou, a `PLATFORM` v menu nabízí jen verze s letem |
| `c64/tracerooms.py`, `c64/tracesprites.py`, `c64/tracepanel.py` | záznamy rutin obrazovky originálu → `build/c64/{rooms,sprites,panel}/` a čtené adresy `reads.json` |
| `c64/dumprooms.py` | z čtených adres tři datové soubory → `data/c64/rooms.json`, `sprites.json`, `panel.json` |
| `c64/matchlib.mjs` | společné pro `match*` C64: převod nad pamětí z dat, zbytek `$A5`; `PYJ_RENDERER`, `PYJ_LOGIC`, `PYJ_RULES`, `PYJ_SHOWN`, `PYJ_STOP` (konec na prvním rozdílu) |
| `c64/matchrooms.mjs` | **akceptace C64-M2**: 1 156 985 kontrol / 0 |
| `c64/matchsprites.mjs` | **akceptace C64-M2**: 3 142 155 kontrol / 0 |
| `c64/matchpanel.mjs` | **akceptace C64-M2**: 10 733 955 kontrol / 0 |
| `c64/dumpscripts.py [--zx]` | skripty 30 místností čitelně (interpret `$1062`, 9 podmínek, 21 akcí, 115 pravidel); `--zx` je porovná s verzí ZX |
| `c64/tracephysics.py [jména] [--list]` | záznamy hlavní smyčky `$4B3E` originálu bez nepřátel (`RTS` na `$7E93` a `$87B4`), 163 záznamů, ≈ 1,5 min → `build/c64/physics/`, pokrytí kódu C64-M3 |
| `c64/dumpgame.py` | tabulky hry (čtené adresy `tracephysics.py`, `tracerules.py` a `traceentities.py`) a bajty nulové stránky ze stroje → `data/c64/game.json` |
| `c64/matchphysics.mjs` | **akceptace C64-M3**: `app/c64/gameLogic.js` průchod po průchodu – 12 422 636 228 kontrol / 0 (≈ 2 min); `PYJ_LOGIC` |
| `c64/tracerules.py [jména] [--list]` | **celá hra originálu bez záplat kódu**: originál běží v simulátoru sám, nástroj se jen dívá (smyčky `$4B3E` a `$8CCE`, zpoždění, zápisy do SID, rastr, kroky rakety a závěru, čekání na klávesu); 275 záznamů, 243 593 průchodů, 90 partií do konce, ≈ 5 min → `build/c64/rules/`, pokrytí kódu hry, změřené délky sekvencí bez zpoždění (`index.json`) |
| `c64/ruleslib.mjs` | společné přehrání záznamů `tracerules.py` převodem (pro `matchrules` a `matchentities`); průchod se zápisy nástroje do dat (`pass.pokes`) dostane tytéž zápisy |
| `c64/matchrules.mjs [záznam …]` | **akceptace C64-M4**: `app/c64/gameRules.js` průchod po průchodu – 15 917 445 999 kontrol / 0 (≈ 3 min); `PYJ_RULES` |
| `c64/tracesound.py [záznam …] [--list] [--no-games] [--vice]` | **zvuk originálu C64 zápis po zápisu do SID** (C64-M6): druhý průchod záznamů `tracerules.py` s časem každého zápisu od začátku průchodu (≈ 5 min), hudba úvodu – start `$0A6F` a obsluha IRQ `$0AB4` volané v simulátoru do zopakování stavu přehrávače (`tune.json`), stav čipu na startu hry (`chip.json`) → `build/c64/sound/`; `--vice` = svědek: vstupy do obsluhy a zápisy do SID ve VICE na úvodu a v ukázkové hře (`vice.json`, minuta) |
| `c64/dumpsound.py` | hudba úvodu z obrazu paměti (tabulka kmitočtů, tři seznamy not, perioda přerušení) → `data/c64/sound.json` |
| `c64/matchsound.mjs [záznam …]` | **akceptace C64-M6**: efekty hry převodu (`gameRules.js` nad `gameLogic.js` a `roomRenderer.js`) – registr, bajt a cykly každého zápisu; hudba `app/c64/titleTune.js` zápis po zápisu s cykly a délkou volání, proti VICE perioda a bajty – 1 449 198 kontrol / 0 (10 s); `PYJ_RULES`, `PYJ_LOGIC`, `PYJ_RENDERER`, `PYJ_TUNE` (kopie musí ležet v projektu) |
| `c64/mkfullgame.py [--from KROK]` | **celá dohraná hra C64 od startu originálu**: plán řešení verze ZX (skripty jsou tatáž pravidla, jiné jen stanoviště výtahu) a ke každému kroku hledání kláves A* nad snímky stavu simulátoru 6502 → `tools/c64/fullgame.json`; stavy kroků v `build/c64/fullgame/` (`--from` pokračuje); bez jediného zápisu do dat |
| `c64/traceentities.py [--list] [--keep] [záznam …]` | **nepřátelé a zařízení C64 po druzích** (nadstavba `tracerules.py`, kód bez záplat, ≈ 2,5 min): 18 druhů × místnost × vchod s hráčem, který jde za nepřítelem, málo energie, poslední život, stavy, které druh čte, každá místnost, vložená hra po vlnách, jídlo, místa mimo dosah zápisem do dat (`$8C29`, `$43B1`), celá hra z `fullgame.json` → `build/c64/entities/` (`index.json` s pokrytím po rutinách, `reads.json` pro `dumpgame.py`) |
| `c64/matchentities.mjs [záznam …]` | **akceptace C64-M5**: `app/c64/gameRules.js` proti záznamům `build/c64/entities/` jako `matchrules` + každý druh má z vlastních záznamů provedenou každou instrukci, zásah a ztrátu života; místa mimo dosah; celá hra od startu; náhoda ze seedovaného zdroje (≈ 1,5 min); `PYJ_RULES` |

Pořadí od nuly: `mksnapshot.py` (VICE, minuty) → `matchimage.py` →
`mkasm.py --coverage` → `tracescreen.py` → `dumpscreen.py` →
`traceloading.py` → `mktape.py` → `tracerooms.py` → `tracesprites.py` →
`tracepanel.py` → `dumprooms.py` → `tracephysics.py` → `tracerules.py` →
`dumpgame.py` → `match*.mjs`, `runworker.mjs`, `runapp.mjs`.

## Verze CPC – `tools/cpc/`

Nástroje verze Amstrad CPC. Procesor je `svision/tools/retro/simz80.py`,
stroj `svision/tools/retro/cpc/cpcemu.py` (firmware z ROM
`sources/rom/cpc464.rom`); svědek mimo simulátor není – druhým svědkem
programu je soubor z disku.

| nástroj | co dělá |
|---|---|
| `cpc/pyjcpclib.py` | **jedno místo, kde je napsané, co je na kazetě CPC**: bloky `.cdt`, BASIC `PYJ`, zavaděč, dva bloky vlastního zavaděče (pulzy v 1/7 µs), `memory_image()`, soubory z disku |
| `cpc/simlib.py` | originál v simulátoru: stroj s firmwarem, `at_init()` / `at_game()` / `at_loop()`, `calls()` = volání firmwaru v pořadí, `Recorder` (čtené a zapsané adresy, případy, zápis záznamu), `data_file()` (úsek nesmí zasahovat do kódu ani do rozbalené tabulky) |
| `cpc/mksnapshot.py` | kazeta → obraz paměti simulovaným nahráním pulz po pulzu → `build/cpc/` (není to build aplikace) |
| `cpc/matchimage.py` | **akceptace CPC-M0**: obraz × nahrání v simulátoru × soubory z disku – 110 554 kontrol / 0 |
| `cpc/mkasm.py` | pokrytí ze skriptovaných běhů a disassembly → `sources/asm/cpc/` |
| `cpc/matchzx.py` | co má program CPC společné s programem ZX (dvojice rutin) |
| `cpc/playtrace.py` | běh originálu v simulátoru se skriptem kláves |
| `cpc/cpcscreen.py` | obraz režimu 0 z paměti jako PNG – pomůcka na dívání |
| `cpc/tracecadence.py` | délka průchodu hlavní smyčky `$3422` ve snímcích |
| `cpc/tracescreen.py`, `cpc/dumpscreen.py` | titulka a nahrávací obrazovka originálu → `build/cpc/screen/`; texty, písmo a tabulky → `data/cpc/screen.json` |
| `cpc/matchscreen.mjs` | **akceptace CPC-M1**: `app/cpc/screenComposer.js` – 577 629 kontrol / 0; `PYJ_COMPOSER` |
| `cpc/traceloading.py` | vlastní zavaděč v simulátoru: celá páska, chybové a umělé pásky, šířky pilotu a synchronizace (62 záznamů), obrazovky firmwaru a BASICu → `build/cpc/loading/` |
| `cpc/mktape.py` | čísla zavaděče, tvar bloků (**bez bajtů programu**), příkazy BASICu, texty a barvy firmwaru, změřené okamžiky → `data/cpc/tape.json` |
| `cpc/matchtape.mjs` | **akceptace CPC-M1**: `app/cpc/turboLoader.js` a `firmwareScreens.js` – 183 920 kontrol / 0; `PYJ_LOADER`, `PYJ_SCREENS` |
| `cpc/runapp.mjs` | kostra aplikace bez prohlížeče: modely, menu s `PLATFORM` a scénou za ním (`menuScene.js`), dialogy, titulka s hudbou → ukázka → titulka, hra, LOAD TAPE celý až po titulku a menu, zvuk hry na sběrnici `game`; hudba jako připravený skript kola (jednou udělaný, druhé kolo jako originál, předání titulka → ukázka → titulka bez nového startu), zvuky hry připravené po blocích a přimíchané do proudu proti firmwaru (registry čipu po setinách, i umělá hra 6 000 setin) – 417 kontrol / 0 (dřív 16 113: kontrola pruhu titulky bajt po bajtu odpadla s pruhem) |
| `cpc/runworker.mjs` | `app/cpc/gameWorker.js` v atrapě workeru: všechny záznamy CPC-M3 a CPC-M4 přehrané workerem (obrazovka po každém průchodu, smyčka, obrazovky konce, `gameOver`), celá ukázka originálu v režimu `initData.demo`; od CPC-M6 i zvuky průchodu (`frame.sounds`) proti záznamu zvuku a jejich obrazovka – 1 680 140 / 0; `PYJ_WORKER`, `PYJ_RECORDS=rules/jméno,physics/jméno` |
| `cpc/mkflight.mjs [--name entities/fullgame] [--out testFlightPage.php]` | **test flight** verze CPC: záznam `fullgame` (`build/cpc/entities/fullgame.json` – celá dohraná hra od startu originálu) → let `cpc` ve stránce `testFlightPage.php` (klávesy po průchodech jako běhy – co hra viděla z `KM TEST KEY` –, bajty registru R; 11 KB). Než data zapíše, přehraje je `app/cpc/gameWorker.js` v atrapě workeru (`initData.flight`): videopaměť, režim, rámeček a pera poslední obrazovky každého z 9 474 průchodů proti originálu / 0 rozdílů, pak obrazovky konce a `gameOver` s výhrou. `testFlightPage.php` v kořeni je odkaz do `../testflights/pyjamarama/`; stránka `?testFlight` hraje let verze, kterou má hráč zvolenou, a `PLATFORM` v menu nabízí jen verze s letem |
| `cpc/mkfullgame.py [--resume] [--dry]` + `cpc/fullgameplan.mjs` | **celá dohraná hra CPC od startu originálu** → `tools/cpc/fullgame.json` (9 474 průchodů, dva ztracené životy, ≈ 10 min). ★ Simulátor CPC je na hledání pomalý: plán řešení verze ZX a A* dělá `fullgameplan.mjs` **nad převodem** v Node a originál v simulátoru každý průchod potvrzuje (otisk videopaměti a stavu, bajty registru R); kde originál četl náhodu nebo klávesy jinak, hledač pokračuje od jeho stavu. ★ Firmware čte klávesnici v přerušení – hra vidí klávesu o průchod později, nástroj mačká napřed. `--dry` = hledač bez originálu; stav po krocích v `build/cpc/fullgame/`. Pak `traceentities.py --keep fullgame` a `dumpgame.py` (celá hra čte 4 bajty, které jiné záznamy ne) |
| `cpc/tracerooms.py`, `cpc/tracesprites.py`, `cpc/tracepanel.py` | záznamy rutin obrazovky originálu → `build/cpc/{rooms,sprites,panel}/` a čtené adresy |
| `cpc/dumprooms.py` | z čtených adres tři datové soubory → `data/cpc/rooms.json`, `sprites.json`, `panel.json` |
| `cpc/matchlib.mjs` | společné pro `match*` CPC-M2: převod nad pamětí z dat, zbytek `$A5`; `PYJ_RENDERER` |
| `cpc/matchrooms.mjs` | **akceptace CPC-M2**: 2 128 797 kontrol / 0 |
| `cpc/matchsprites.mjs` | **akceptace CPC-M2**: 47 063 466 kontrol / 0 |
| `cpc/matchpanel.mjs` | **akceptace CPC-M2**: 28 752 387 kontrol / 0 |
| `cpc/browse.mjs [platforma]` | bezhlavé Chromium (Playwright) nad vývojovým serverem: boot, menu, `PLATFORM`, LOAD TAPE s titulkou na konci, titulka → ukázka → hra; chyby stránky a konzole, snímky → `build/cpc/shots/browser/` |
| `cpc/tracesound.py [--no-tune] [--no-firmware] [--no-games] [--keep] [záznam …]` | **zvuk originálu CPC** (CPC-M6) v simulátoru s firmwarem → `build/cpc/sound/`: hudba titulky (`tune.json`, ≈ 1 min); **umělé zvuky** – 480 případů se semínkem volaných rovnou do firmwaru (obálky, bloky, `SOUND QUEUE` / `RELEASE` / `HOLD` / `CONTINUE` / `CHECK` / `RESET`; `firmware.json`); **zvuky her** – druhý průchod 293 záznamů `tracerules.py` s odposlechem (`tracerules.record(…, sound=…)`, `games/<záznam>.json`, `games.json`; šest procesů ≈ 30 min, `--keep` jen chybějící). Záznam = značky v pořadí: volání a jeho odpověď, přerušení, začátek a konec události zvuku, zápis do čipu, aktivace, umlčení, konec průchodu se stavem `$B550`–`$B7F9` |
| `cpc/soundlib.py`, `cpc/soundlib.mjs` | odposlech správce zvuku firmwaru v simulátoru (`SoundLog`) a přehrání záznamu modelem svision (`replay` – vnořená přerušení na týchž místech, `compareState`) |
| `cpc/dumpsound.py` | co hudba čte → `data/cpc/sound.json` (5 úseků, 838 B) |
| `cpc/matchsound.mjs` | **akceptace CPC-M6**: hudba (`app/cpc/titleTune.js`), umělé zvuky a zvuky her proti modelu správce zvuku firmwaru (svision `cpcSoundManager.js`) a firmwaru aplikace (`TitleTune.startGame()` / `queueBlock()`) – každý zápis do čipu, odpověď volání a stav po průchodu, volání proti záznamu hry – 11 034 287 kontrol / 0 (≈ 9 s); `PYJ_ONLY=tune,firmware,games`, `PYJ_GAMES`, `PYJ_TUNE`, `PYJ_MANAGER` |
| `cpc/tracedemo.py` | titulka a ukázková hra originálu `$3509` bez záplat kódu: paměť, videopaměť, volání firmwaru a čtení R po průchodech `$353B` → `build/cpc/demo/` (≈ 5 min) |
| `cpc/dumpgame.py` | co hra a ukázka čtou a ostatní soubory nemají (`build/cpc/{demo,physics,rules,entities}/reads.json`) → `data/cpc/game.json` (102 úseků, 4 503 B) |
| `cpc/dumpscripts.py` | skripty místností čitelně (interpret `$2BF7`, 10 podmínek, 21 akcí, 118 pravidel) |
| `cpc/tracephysics.py` | hlavní smyčka originálu `$341F` bez nepřátel (`RET` na `$464E` a `$4E3E`), 177 záznamů → `build/cpc/physics/` |
| `cpc/matchphysics.mjs` | **akceptace CPC-M3**: `app/cpc/gameLogic.js` proti originálu po každém průchodu – 5 581 592 622 kontrol / 0; `PYJ_LOGIC`, `PYJ_RENDERER`, `PYJ_ALL` |
| `cpc/tracerules.py [--keep] [--list] [záznam …]` | celá hra originálu **bez záplat kódu**: hlavní smyčka, smyčka vložené hry `$55B6`, obrazovky konce; 293 záznamů → `build/cpc/rules/` a statistika záznamu `stat/`; `--keep` jen chybějící a změněné (celé ≈ 30 min) |
| `cpc/ruleslib.mjs` | přehrání záznamu celé hry proti `GameRules`: paměť, videopaměť, pera (blikající kterákoli z obou barev), volání firmwaru v pořadí, smyčka, konec; zápisy uprostřed záznamu (`pass.pokes`); `PYJ_RULES`, `PYJ_LOGIC`, `PYJ_RENDERER`, `PYJ_ALL`, `PYJ_SHOWN` |
| `cpc/matchrules.mjs [záznam …]` | **akceptace CPC-M4**: 8 681 315 477 kontrol / 0 (≈ 8 min); drží i `GameRules.BEEP_US` / `TICK_US` proti změřeným časům závěru |
| `cpc/traceentities.py [--keep] [--list] [záznam …]` | nepřátelé a zařízení originálu **po druzích**, bez záplat kódu: druh × místnost × vchod s hráčem, který jde za nepřítelem, stavy, které druh čte, ztráta života v každé místnosti, vložená hra po vlnách, jídlo, místo mimo dosah zápisem do dat; 358 záznamů → `build/cpc/entities/` (≈ 45 min), pokrytí kódu po druzích |
| `cpc/matchentities.mjs [záznam …]` | **akceptace CPC-M5**: 7 180 594 358 kontrol / 0 (≈ 7 min); každý druh z vlastních záznamů (kód, zásah, ztráta života), místo mimo dosah, náhoda ze semínka |
| `cpc/matchdemo.mjs` | **ukázka CPC**: `app/cpc/gameLogic.js` proti originálu po každém z 1 005 průchodů – 66 059 905 kontrol / 0; `PYJ_LOGIC`, `PYJ_RENDERER`, `PYJ_ALL` |

Pořadí od nuly: `mksnapshot.py` → `matchimage.py` → `mkasm.py` →
`tracescreen.py` → `dumpscreen.py` → `traceloading.py` → `mktape.py` →
`tracerooms.py` → `tracesprites.py` → `tracepanel.py` → `dumprooms.py` →
`match*.mjs`, `runworker.mjs`, `runapp.mjs`.
