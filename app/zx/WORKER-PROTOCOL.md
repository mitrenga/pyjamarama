# Protokol mezi `gameModel.js` a `gameWorker.js` (verze ZX)

Worker drží hru a tiká. Model do něj posílá jen vstupy a kreslí to, co
dostane zpátky (R-037: kreslí se na zprávu `frame`, smyčka modelu je
záloha).

## Stav: M4 – celá hra

**Styl je kód originálu nad jeho pamětí včetně videopaměti** (operátor
2026-12-13, `../../ZADANI.md` §10/2): worker drží 64 KB stroje a převedené
rutiny v ní čtou a píšou na adresách originálu. ★ Originál kreslí rovnou do
videopaměti a pohyb z ní čte atributy (`$C07E`), takže 6912 bajtů od `$4000`
je součást stavu hry. Každý snímek je worker posílá celé.

Paměť se plní z `data/zx/rooms.json`, `sprites.json`, `panel.json`
a `game.json` (úseky `segments`, stav v operandech instrukcí `operands`,
výchozí stav `state`), zbytek je nulový. Data nesou jen **klíče**; adresu
klíče v paměti originálu dává tabulka `RoomRenderer.MEMORY`. Rutiny obrazovky jsou
v `roomRenderer.js`, **hlavní smyčka `$B33F` v `gameLogic.js`** a **zbytek
hry v `gameRules.js`** (třída `GameRules` nad `GameLogic`; klasické
skripty přes `importScripts`; metoda = rutina originálu, jméno nese její
adresu). `gameLogic.js` je hra bez nepřátel (M3) a drží ho dál
`tools/matchphysics.mjs`: Wally `$AB7C` (chůze `$ADBE`, skok `$AC71` / `$AC8E`, pád `$AC4A`,
mrkání `$AD81`, kreslení `$AEF8` a mazání `$AE3B` s atributy pod ním),
počítadlo kroků `$AEB7`, energie `$FC62` / `$83E7`, ztráta života `$BDA0`,
odemčení výměny `$8A88`, navštívené místnosti `$850E`, skript místnosti
`$8C08` s podmínkami 0–8 a akcemi 0–15 (výměny předmětů, přechod místnosti
`$8AAC` / `$E9F5`, příznaky, výtah, hlídač východu `$BF5D`). Drží je
`tools/matchphysics.mjs` proti originálu průchod po průchodu.

`gameRules.js` (M4, `tools/matchrules.mjs` proti celým partiím originálu
bez záplat kódu): rutiny místností `$E735` z tabulky `$E616` (nepřátelé
a zařízení, kolize `$8470`), jídlo `$EE7A` a energie `$843C`, akce skriptů
16–20 (raketa `$8BCD`, zábradlí `$ED7F`, vložená hra `$F4E1`, závěr
`$B5FB`), **smyčka vložené hry `$F491`** (vlny, střela, bomby, výbuchy)
a obrazovky konce `$B293` / `$B2A4` / `$B2B3`. ★ Kde originál zahodí
zásobník a skočí do smyčky (`LD SP,$0000`), převod hodí `GameRules.RESTART`
a `GameRules.pass()` ho chytí.

## Dvě smyčky a konec hry

`GameRules.pass()` udělá průchod té smyčky, ve které hra je:
`logic.arcade` říká, že běží vložená hra (`frame.arcade`). ★ Ta nemá
zpoždění `$AC3C` a průchod jí trvá průměrně 36,31 ms – ? worker v ní tiká
po `arcadeMs` = 40 ms jako všude (operátor 2026-12-14, později se
zreviduje).

★ Konec hry jsou dvě obrazovky originálu, každá čeká na puštění všech
kláves a na stisk (`$B1A3`): text (`YOU DIPSTICK! …` nebo
`CONGRATULATIONS! …`), pak kroky a procenta. `frame.end` je `null`,
`'text'`, nebo `'stats'`; ? klávesa je kterékoli ze tří ovládání. Po druhé
klávese worker pošle `gameOver` s výsledkem a zastaví se (originál jde na
titulku).

★ **Ukázková hra** (`initData.demo`): místo hry běží ukázka originálu
`$F80E` – každý tik průchod její smyčky `$F834`, Wallyho vede skript
`$F905`, ovládání se nečte (`tools/matchdemo.mjs`). Snímky mají
`demo: true`; po konci skriptu worker pošle `demoEnd` a zastaví se
(originál jde na titulku). Klávesu, která ukázku ukončí, řeší model.

★ Let rakety a závěr zpoždění `$AC3C` nemají. ? Worker sčítá změřený čas
originálu – řádek rolování 31 758 T, položka závěru 29 913 T – a obrazovku
zařadí, kdykoli součet dosáhne tiku (`passMs`); sekvence tak trvá jako
v originálu.

## Blokující sekvence

★ Přechod místnosti (stírání), ztráta života a hlídač východu jsou
v originálu **jeden průchod** se zpožděními `$AC3C` uvnitř (ztráta života
≈ 90 zpoždění). ? Worker průchod provede naráz a obrazovky, jak vypadaly
při každém zpoždění a po každém z osmi kroků stírání, pošle **po jedné na
tik**; ovládání se mezitím nečte, stejně jako v originálu. Průchod, který
smyčku začne znovu bez závěrečného zpoždění (`JP $B33F` po ztrátě života),
je jeden tik.

## Hodiny: průchod hlavní smyčky

★ Originál běží se zakázaným přerušením a hlavní smyčka `$B33F` na snímek
nečeká: průchod trvá průměrně 103 919 T = **29,69 ms**
(`tools/tracecadence.py`). ? Worker tiká každých **`passMs` = 40 ms** (operátor 2026-12-14; originál s nepřáteli 36,5 ms při chůzi, 32,1 ms při stání; dřív 30 ms)
(operátor 2026-12-13) rekurzivním `setTimeout`, **jeden průchod na zavolání
časovače, nic se nedohání** (R-046): opožděný časovač průchod prodlouží,
nikdy neudělá dva naráz.

## Zvuk (M6)

★ Zvuk originálu je beeper ve smyčkách uvnitř průchodu, které si program
časuje sám: efekt `$AFB5` (BC, DE, HL) a šum `$AFE2` vložené hry. Převedené
rutiny (`GameLogic.soundAFB5`, `GameRules.noiseAFE2`) dělají **zápisy
originálu na port `$FE`** s časem v T-stavech – `tools/matchsound.mjs` drží
každý zápis proti originálu. Snímek nese zápisy zvuků od minulého snímku
(`beeper` = `[T, bajt, T, bajt, …]` od začátku snímku, zvuky za sebou;
`beeperT` = jejich délka) a své místo na **hodinách hry** (`clock`, ms).
? Co zní, je **připravený zvuk** (operátor 2026-12-26, jako Three Weeks in
Paradise): zvuky snímku (`sounds`) dají jméno `game:…`, správce zvuku
z jeho zápisů jednou udělá seznam pulzů, drží ho v cache sběrnice
(`audioManager.js` `frameSound`, `audioDataCache`) a model ho jen spouští
na sběrnici `sounds` (`GameModel.hearFrame`); další snímek s týmiž zvuky
ho bere z cache. Šum má ve jménu ukazatel – zní tak, jak ho ukazatel udělal
poprvé.

★ **Zvuk originálu drží smyčku** – hra po dobu zvuku stojí. ? Zvuk, který
se vejde do tiku, na tempu nic nemění (tik je průměrný průchod originálu
i se zvuky); **snímek se zvukem delším než tik stojí, dokud zvuk nedozní**
(`holdMs` = větší z tiku a `beeperT` / 3500). Hodiny hry jdou o `holdMs`
na snímek a o to, oč se časovač opozdil – drží se skutečného času.

★ Šum čte 50 bajtů programu na volání (`$8000`–`$9C31` dokola od ukazatele
`($AFE0)`): data hry a její stav worker má, zbytek dat je v
`data/zx/sound.json`. ? Kde jsou instrukce programu, má remake vlastní
výplň (`GameRules.fillNoise` nad úseky `filler` – v datech program není).

## Náhoda

★ Jediná náhoda originálu je registr R (`LD A,R` na `$ADA3`, `$B6AF`,
`$E853`, `$F41C`). ? Worker má místo něj vlastní seedovaný generátor
(xorshift 32 bitů, semínko z `initData.seed`); `Math.random()` se nepoužívá.
Bere si z něj mrkání Wallyho (`$ADA3`, 0–31 průchodů do dalšího
mrknutí), kapky (`$E853`), vetřelce vložené hry (`$F41C`) a závěr
(`$B6AF`); ★ registr R má 7 bitů; `frame.random` je poslední vydaný bajt. Nástroje dodají bajty
originálu (`initData.test.random`).

## Číslo relace

`init` nese `session` (dává ho `gameApp.js` `startWorkerSession`) a worker
ho vrací v každé zprávě. Aplikace předá modelu jen zprávy s číslem poslední
relace a při změně modelu číslo zvedne, takže snímek minulé hry nedojde do
nového `GameModel`.

## Model → worker

| zpráva | pole | význam |
|---|---|---|
| `init` | `session`, `initData` | start nové hry, viz níž; worker hned pošle snímek průchodu 0 |
| `controls` | `left`, `right`, `jump` (boolean) | úplný stav ovládání; posílá se při každé změně a **celý**; neznámé klíče se zahodí. Stisk, který se pustí dřív, než průchod vstupy přečte, se pro ten průchod podrží; uprostřed blokující sekvence se vstupy nečtou. |
| `pause` | – | zastaví hodiny |
| `continue` | – | rozjede je; bez předchozí `pause` neudělá nic |
| `tick` | – | jeden snímek v režimu `headless` (nástroje) |
| `reset` | – | zahodí stav a zastaví hodiny |

`initData`:

| pole | význam |
|---|---|
| `headless` | `true`: worker netiká sám, průchod dělá zpráva `tick` |
| `seed` | semínko generátoru, 16 bitů (`?devSeed=` ve vývojovém režimu, R-058) |
| `passMs` | délka průchodu v ms; výchozí 40 |
| `arcadeMs` | délka průchodu vložené hry v ms; výchozí 40 |
| `demo` | `true`: ukázková hra originálu místo hry (start `$F80E` nad pamětí z dat; `room`, `pokes` a `test.x` se neberou) |
| `immortal` | ? `true` (`?devImmortal=1`): po každém průchodu se sklenice doplní |
| `pokes` | ? `[[adresa, bajt], …]` (`?devPoke=`): zapíše se do dat originálu před stavbou místnosti |
| `flight` | test flight (`?testFlight`, `testFlightPage.php` → `window.appIconSprite` → `GameModel`): celá dohraná hra od startu originálu z `tools/mkflight.mjs` – `{room, keys, random, speed, source, passes, outcome}`. `keys` = průchody jako běhy `[počet, klávesy, …]` s písmeny `L`, `R`, `J`; `random` = bajty registru R místo `test.random`; `room` = místnost startu záznamu. Dokud průchody letu nedojdou, bere průchod klávesy z letu místo ovládání hráče; `immortal`, `pokes`, `demo` a `test.x` se neberou. `speed` > 1 (`?speed=N`, 1–32): tik je `tik / speed`, zvuk smyčku nedrží a hraje svou rychlostí – zvuk, který by začal dřív, než předchozí dozní, se vynechá. Obrazovky konce odklepává hráč. Snímek nese `flight` = kolik průchodů letu proběhlo (jinak `null`) |
| `data` | datové soubory hry: `{'zx/sound', 'zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game'}`; bez nich zpráva `error` |
| `room` | ? start v jiné místnosti, 0–29 (`?devRoom=`, nástroje): zapíše se do `($E538)` před stavbou místnosti; Wally stojí na místě, kde se v té místnosti objevuje po ztrátě života (`$C058`, `$C032`) |
| `test` | jen nástroje: `{x, y}` poloha Wallyho při startu, `pokes` = `[[adresa, bajt], …]` zapsané před stavbou místnosti (jako `tools/tracephysics.py` zapisuje originálu), `random` = bajty náhody originálu, které se spotřebují dřív než generátor |

## Worker → model

| zpráva | pole | význam |
|---|---|---|
| `frame` | `session`, `pass`, `screen`, `wally`, `sprites`, `lock`, `sounds`, `beeper`, `beeperT`, `clock`, `holdMs`, `border`, `room`, `lives`, `energy`, `steps`, `arcade`, `end`, `controls`, `seed`, `random`, `passMs` | jeden snímek: `screen` je videopaměť `$4000`–`$5AFF` (`Uint8Array` 6912 B, předaná převodem vlastnictví) **tak, jak ji má originál** – Wally v ní je XOR a buňky pod ním žluté; `wally` = `{x, y, sprites, attributes}` (64 B dvou spritů Wallyho pod sebou, 15 atributů, které originál drží zpod něj na `$AE2B`), nebo `null`, když v obraze není – `wally.hidden` (jen když balon místnosti 0 jede přes obraz) = buňky řádek × 32 + sloupec, které balon přetiskl: Wally v nich už není, zobrazení ho tam nevyjímá ani nekreslí a balon je tak před ním; z toho zobrazení dělá vrstvu Wallyho (`gameAreaEntity.js`, `../../ZADANI.md` §10/3); `sounds` = zvuky od minulého snímku, každý `[BC, DE, HL]` volání `$AFB5`, nebo `['noise', ukazatel]` za šum `$AFE2`; `beeper` = zápisy těch zvuků na port `$FE` (`[T, bajt, …]` od začátku snímku), `beeperT` jejich délka v T, `clock` místo snímku na hodinách hry v ms, `holdMs` jak dlouho snímek stojí (kapitola Zvuk); `arcade` = běží smyčka vložené hry, `end` = obrazovka konce (`null` / `'text'` / `'stats'`); `border` poslední zápis na port `$FE` (0–7), `room` číslo místnosti `($E538)`, `lives` životy `($AB55)`, `energy` 32 − `($F16A)`, `steps` čtyři bajty BCD počítadla kroků `$84EF`, `pass` číslo snímku (0 = start); `sprites` = další sprity vrstvy, které jsou právě v obraze – nepřátelé a zařízení místností, ležící a vracející se Wally (`Uint8Array`, 36 B na sprite: x, řádek obrazu jako slovo, barva jako atribut, 32 B spritu), nebo `null` – zobrazení je z obrazu vyjme a vrátí je XOR barevnou rovinou; barva nepřítele je atribut (inkoust a jas) většiny buněk, ve kterých právě je, worker ji počítá pro každý snímek a značí bitem 7; bit 5 barvy = sprite má siluetu (`GameLogic.SILHOUETTES`, zatím sekyra místností 5, 10, 18, 21 a 29, ležící Wally, duchové místností 22 a 23, šipky místností 4, 8 a 19, duchové místností 2, 11, 12, 14 a 17, kuřata místnosti 3 a padající kostky místnosti 28): zobrazení pod něj dá černý podkres s lemem, stejně jako pod Wallyho, s bitem 4 bez lemu pod spodním řádkem spritu (`GameLogic.STANDING`, zatím nic) (`GameAreaEntity.silhouette`, jen `COLOURS: NO CLASH`); zobrazení ji použije jen v místnostech `ScreenLayout.SINGLE_COLOUR_ROOMS`, jinde barví po buňkách jako originál; `lock` = řádek, kam sahají čáry magnetického zámku (`($F166)`, čáry jsou na řádcích `$30` až `lock` − 1), jen v místnosti 29, jinak `null` |
| `demoEnd` | `session` | skript ukázkové hry skončil (★ originál jde na titulku `$B2C5`); worker se zastaví |
| `gameOver` | `session`, `won`, `percent`, `steps` | po druhé klávese na obrazovkách konce (★ originál jde na titulku `$B2C5`): `won` = Wally je vzhůru (závěr), `percent` 0–100 a `steps` počet kroků, jak je originál spočítal (`$B210`); worker se zastaví |
| `error` | `session`, `message` | `init` se nepovedl |

? **Barvy Wallyho po bodech** (operátor 2026-12-25, `COLOURS: NO CLASH`):
`initData.data['zx/colours']` je soubor editoru spritů svision
(`data/zx/colours.json`); worker z něj dělá masky a `frame.wally` nese navíc
`parts` – pro každou barvu `{pen, sprites}`: atribut pera (inkoust a BRIGHT)
a 64 bajtů jeho dvou spritů jen s body té barvy. Kreslí se přes vrstvu
Wallyho. Bez souboru je `parts` prázdné a Wally je celý žlutý.

Ležící Wally (po ztrátě života, i když stoupá z obrazu) je sprite vrstvy
(`frame.sprites`); jeho barvy po bodech nese `frame.spriteParts` – pole
`{x, y, pen, sprite}` (32 bajtů jen s body té barvy, jeden sprite 16 × 16),
nebo `null`. Zobrazení je klade přes sprity vrstvy.
