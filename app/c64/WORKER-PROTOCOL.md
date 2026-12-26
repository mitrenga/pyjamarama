# Protokol mezi `gameModel.js` a `gameWorker.js` (verze C64)

Worker drží hru a tiká. Model do něj posílá jen vstupy a kreslí to, co
dostane zpátky (R-037: kreslí se na zprávu `frame`, smyčka modelu je
záloha).

## Stav: C64-M4 – celá hra

**Styl je kód originálu nad jeho pamětí včetně obrazu** (operátor
2026-12-13, `../../ZADANI.md` §10/2): worker drží 64 KB stroje a převedené
rutiny v ní čtou a píšou na adresách originálu. ★ Originál kreslí místnosti
a panel do hires bitmapy v bance 3 VIC-II (bitmapa `$E000`, barvy `$CC00`)
a pohyb z matice barev čte (`$4512`); Wally, předmět místnosti a nepřátelé
jsou hardwarové sprajty s tvary v blocích od `$C000`. Banka VIC (16 KB)
a registry VIC `$D000`–`$D02E` jsou tedy součást stavu hry. Každý snímek
je worker posílá celé.

Paměť se plní z `data/c64/rooms.json`, `sprites.json`, `panel.json`
a `game.json` (úseky `segments`, stav v operandech instrukcí `operands`,
bajty nulové stránky ze stroje `state`), zbytek je nulový. Data nesou jen **klíče**;
adresu klíče v paměti originálu dává tabulka `RoomRenderer.MEMORY`. Rutiny obrazovky
jsou v `roomRenderer.js`, **hlavní smyčka `$4B3E` v `gameLogic.js`** (třída
`GameLogic` nad `RoomRenderer`) a **zbytek hry v `gameRules.js`** (třída
`GameRules` nad `GameLogic`; klasické skripty přes `importScripts`;
metoda = rutina originálu, jméno nese její adresu): Wally `$45B6` (chůze,
pád, skok podle barev z matice, mrkání), kroky `$4289` a sklenice mléka,
ztráta života `$4396`, výměna zámku `$0EA6`, navštívené místnosti `$4CEB`
a skript místnosti `$1062` (9 podmínek, akce 0–15, hlídač východu `$8167`).
Hra začíná jako originál: jednou start programu `$0A02`, pak `$4AD8`
a `$4B09`–`$4B3B`: místnost 1, panel, dva nesené předměty, tři životy,
sklenice mléka, Wally na místě. Každý `tick` je jeden průchod smyčky, která
běží (`GameRules.pass()`): hlavní `$4B3E`, nebo smyčky vložené hry `$8CCE`.

`gameRules.js` (C64-M4, `tools/c64/matchrules.mjs`): rutina místnosti
`$7E93` (18 druhů nepřátel a zařízení z tabulky `$7EA4` / `$7EC9`, dotyk
`$44EF`), jídlo `$87B4`, akce skriptů 16–20 – raketa `$0FC1` / `$0FD7`,
jízda po zábradlí `$1707`, vložená hra `$8D13`, závěr `$10AD` – a obrazovky
konce `$4A90` / `$4AA8` / `$4ABD`.

★ **Blokující sekvence** (ztráta života, hlídač východu, jízda po zábradlí)
je jeden průchod originálu se zpožděními `$4260` uvnitř. ? Worker průchod
provede naráz a obraz z každého zpoždění ukazuje **po jednom na tik**;
ovládání se mezitím nečte, stejně jako v originálu. Průchod, který končí
bez zpoždění (originál po ztrátě života skáče rovnou na začátek smyčky;
každý průchod vložené hry), má navíc snímek se stavem na konci.

★ **Sekvence bez zpoždění** – let rakety (128 kroků posunu pruhu, krok
13 069 cyklů = 13,3 ms) a závěr (184 kroků po 99 892 cyklech = 101,4 ms).
? Worker sčítá změřený čas originálu (`GameRules.SCROLL_STEP_CYCLES`,
`FINALE_STEP_CYCLES`; `matchrules` je drží proti záznamům) a snímek pošle,
kdykoli naroste na tik; snímek, na který originál potřeboval víc než tik,
zůstane tak dlouho jako v originálu (`frame.holdMs`). Let rakety tak trvá
1,7 s a závěr 18,7 s jako v originálu.

★ **Vložená hra** (`frame.arcade`) má vlastní smyčku `$8CCE` **bez
zpoždění**: průchod trvá průměrně 21 877 cyklů = 22,20 ms. ? Worker v ní
tiká stejně jako jinde, po **`arcadeMs` = 40 ms** (jako verze ZX; vložená
hra je tak proti originálu pomalejší – k revizi).

★ **Konec hry** jsou dvě obrazovky originálu: text (`YOU DIPSTICK! …` po
posledním životě, text výhry po závěru) a kroky s procenty; každá čeká na
puštění všech kláves a stisk (`$51D0`). ? Klávesami jsou tři ovládací
prvky remaku. Na obrazovkách konce (`frame.end` = `'text'` / `'stats'`)
worker tiká dál a posílá týž obraz; po druhé klávese pošle `gameOver`.
★ Originál body nemá.

? Poslední řádek bitmapy (`$FE00`–`$FF3F`) má worker nulový; originál v něm
nechává zbytky textů svého menu, které hra nemaže a které nejsou vidět
(barvy řádku 24 jsou nulové).

★ **Ukázková hra** (`initData.demo`): místo hry běží ukázka originálu
`$50B3` – vlastní smyčka `$50E4` nad deseti úseky skriptu (`$4CFD`), bajt na
průchod, ovládání se nečte (`tools/c64/matchdemo.mjs`). Start je nad pamětí
z dat po `$0A02`, bez `$4AD8`; `passMs` dává model (`ScreenLayout.PASS_MS`
= 40 jako hra – operátor 2026-12-25; originál má v ukázce delší zpoždění
`$4274`, 64 ms). Snímky mají `demo: true`
a žádné zápisy do SID (`($51)` = 1 – hraje hudba úvodu, tu dělá hlavní
vlákno); po konci skriptu worker pošle `demoEnd` a zastaví se.

## Hodiny: průchod hlavní smyčky

★ Hlavní smyčka `$4B3E` na snímek nečeká: průchod se stojícím Wallym trvá
ve VICE průměrně 36 495 cyklů = **37,04 ms**, při chůzi ≈ 39 ms
(`tools/c64/tracecadence.py`). ? Worker tiká každých **`passMs` = 40 ms**
(25 průchodů za sekundu jako verze ZX – operátor 2026-12-14; dřív 38 ms)
rekurzivním `setTimeout`, **jeden průchod na
zavolání časovače, nic se nedohání** (R-046).

## Náhoda

★ Jediná náhoda originálu je řádek rastru (`$422D`: `$D012` EOR `$15`,
voláno z `$47AA` a `$8C4E`). ? Worker má místo něj vlastní seedovaný
generátor (xorshift 32 bitů, semínko z `initData.seed`); `Math.random()` se
nepoužívá. Bajt se bere, jen když ho hra čte – mrkání stojícího Wallyho
(`$4789`) a bomby vložené hry (`$8C4E`); poslední je ve `frame.random`.

## Zvuk

★ Originál píše do SID z hlavní smyčky (krok, sklenice, sebrání, jídlo,
nepřátelé, vložená hra): efekt je šest nebo sedm zápisů jednoho hlasu za
sebou a čip ho dohraje sám – **zvuk smyčku nedrží** (na ZX ano). Zápisy
snímku jdou ve `frame.sid` jako trojice `[cyklus, registr, bajt]` v pořadí
originálu (C64-M6): cykly mezi zápisy jednoho efektu jsou cykly originálu
(`tools/c64/matchsound.mjs`), ? efekty snímku začínají na jeho začátku
a jdou za sebou – kde v průchodu je dělá originál, převod nepočítá.
`frame.clock` je místo snímku na hodinách hry v ms (součet `holdMs`
předchozích snímků, opožděný časovač je posune): model podle nich dává
zápisy modelu SID 6581 svision (`audioManager.js` `hearFrame`, sběrnice
`game`) – ? jako připravený zvuk: zápisy efektů snímku se udělají jednou
a drží pod jménem efektů (`frameSound`, od 2026-12-26). ★ Hlasitost čipu hra nezapisuje – hraje do stavu, který nechala
hudba úvodu (`$0A6F`); ten dodá `audioManager.js` s prvním snímkem hry.

## Číslo relace

`init` nese `session` a worker ho vrací v každé zprávě; aplikace předá
modelu jen zprávy poslední relace.

## Model → worker

| zpráva | pole | význam |
|---|---|---|
| `init` | `session`, `initData` | start nové hry; worker hned pošle snímek průchodu 0 |
| `controls` | `left`, `right`, `jump` (boolean) | úplný stav ovládání, posílá se při každé změně a **celý**; neznámé klíče se zahodí. Stisk, který se pustí dřív, než ho průchod přečte, se pro ten průchod podrží. |
| `pause` | – | zastaví hodiny |
| `continue` | – | rozjede je; bez předchozí `pause` neudělá nic |
| `tick` | – | jeden průchod v režimu `headless` (nástroje) |
| `reset` | – | zahodí stav a zastaví hodiny |

`initData`:

| pole | význam |
|---|---|
| `headless` | `true`: worker netiká sám, průchod dělá zpráva `tick` |
| `seed` | semínko generátoru, 16 bitů (`?devSeed=`, R-058) |
| `passMs` | délka průchodu v ms; výchozí 40 (vložená hra stejně) |
| `data` | datové soubory hry: `{'c64/rooms', 'c64/sprites', 'c64/panel', 'c64/game'}`; bez nich zpráva `error` |
| `room` | ? start v jiné místnosti, 0–29 (`?devRoom=`, nástroje): zapíše se do `$1C` před vstupem do místnosti, Wally na místo návratu místnosti (`$4370`, `$434A`) |
| `immortal` | ? `true` (`?devImmortal=1`): sklenice mléka se po každém průchodu vyprázdní, život se neztrácí (★ balon místnosti 0 bere život přímo, mimo sklenici – ten se ztrácí i tak) |
| `pokes` | ? dvojice `[adresa, bajt]` zapsané do dat po startu hry před vstupem do místnosti (`?devPoke=34:1,8A78:1F`, šestnáctkově) |
| `test` | jen nástroje – start jako záznam originálu: `x`, `y` (Wally, `$13` / `$14`), `pokes`, `random` (pole bajtů místo generátoru) |
| `flight` | test flight (`?testFlight`, `testFlightPage.php` → `window.appIconSprite` → `GameModel`): celá dohraná hra od startu originálu z `tools/c64/mkflight.mjs` – `{room, keys, random, speed, source, passes, outcome}`. `keys` = průchody jako běhy `[počet, klávesy, …]` s písmeny `L`, `R`, `J`; `random` = bajty řádku rastru místo `test.random`; `room` = místnost startu záznamu. Dokud průchody letu nedojdou, bere průchod klávesy z letu místo ovládání hráče; `room`, `immortal`, `pokes`, `demo` a `test` se neberou. `speed` > 1 (`?speed=N`, 1–32): každý snímek stojí `holdMs / speed`, zvuky hrají svou rychlostí. Obrazovky konce odklepává hráč. Snímek nese `flight` = kolik průchodů letu proběhlo (jinak `null`) |

## Worker → model

| zpráva | pole | význam |
|---|---|---|
| `frame` | `session`, `pass`, `bank`, `vic`, `border`, `room`, `lives`, `energy`, `steps`, `sid`, `controls`, `seed`, `random`, `passMs`, `clock`, `holdMs`, `arcade`, `end` | obraz po průchodu (v blokující sekvenci obraz jednoho zpoždění): `bank` je banka VIC `$C000`–`$FFFF` (`Uint8Array` 16 384 B: bloky sprajtů od 0, barvy od `$0C00`, ukazatele sprajtů `$0FF8`, bitmapa od `$2000`), `vic` registry `$D000`–`$D02E` (`Uint8Array` 47 B) – obojí předané převodem vlastnictví; `border` je `$D020` (0–15), `room` číslo místnosti `$1C`, `lives` životy `$34`, `energy` 32 − sklenice `$8A78` (32 = prázdná sklenice, plná energie), `steps` čtyři bajty BCD počitadla kroků `$4C48`–`$4C4B`, `sid` zápisy do SID `[cyklus od začátku snímku, registr, bajt]`, `pass` číslo průchodu (0 = start), `clock` kde na hodinách hry snímek začíná (ms), `holdMs` jak dlouho snímek zůstává (tik, nebo čas originálu v sekvenci bez zpoždění), `arcade` běží smyčka vložené hry, `end` obrazovka konce (`null`, `'text'`, `'stats'`, v posledním snímku `'title'`) |
| `demoEnd` | `session` | skript ukázkové hry skončil (★ originál jde na úvodní obrazovku `$5076`); worker se zastaví |
| `gameOver` | `session`, `won`, `percent`, `steps` | konec hry po obou obrazovkách konce originálu: `won` – došlo se do závěru (`$4AA8`), jinak poslední život (`$4A90`); `percent` a `steps` – co originál ukázal (`$4C4E`); přijde za posledním snímkem a worker pak stojí |
| `error` | `session`, `message` | `init` se nepovedl |
