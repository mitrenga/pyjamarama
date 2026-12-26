# Protokol mezi `gameModel.js` a `gameWorker.js` (verze CPC)

Worker drží hru a tiká. Model do něj posílá jen vstupy a kreslí to, co
dostane zpátky (R-037: kreslí se na zprávu `frame`, smyčka modelu je
záloha).

## Stav: CPC-M4 – celá hra

**Styl je kód originálu nad jeho pamětí včetně obrazu** (operátor
2026-12-13, `../../ZADANI.md` §10/2): worker drží 64 KB stroje a převedené
rutiny v ní čtou a píšou na adresách originálu. ★ Originál kreslí všechno –
místnosti, panel, Wallyho i nepřátele – do videopaměti `$C000` v režimu 0
a sprity do ní XORuje. Videopaměť (16 KB) je tedy součást stavu hry a každý
průchod ji worker posílá celou, spolu s tím, co originál o obrazu řekl
firmwaru: režim, šestnáct per, rámeček.

Paměť se plní z `data/cpc/rooms.json`, `sprites.json`, `panel.json`
a `game.json` (úseky `segments`, stav v operandech instrukcí `operands`),
zbytek je nulový. Data nesou jen **klíče**;
adresu klíče v paměti originálu dává tabulka `RoomRenderer.MEMORY`. Rutiny obrazovky jsou v `roomRenderer.js`, hra bez
nepřátel a místnosti ukázky v `gameLogic.js`, zbytek hry v `gameRules.js`
(klasické skripty přes `importScripts`; metoda = rutina originálu, jméno
nese její adresu). Volání firmwaru vede převod jako seznam a jejich účinek
drží v `mode`, `border`, `inks` (a `inks2`, `flashing` – blikající pera).

Hra začíná jako originál: jednou start programu `$2000` (rozbalení tabulky
`$60E3` na `$0041`, barvy), pak `$33D0`: místnost 1, panel, dva nesené
předměty, tři životy, sklenice mléka, Wally na (`$22`, `$98`).

**Průchod je průchod smyčky, ve které originál právě je** (`GameRules.pass`,
`tools/cpc/matchrules.mjs` ho drží proti originálu bez záplat kódu):

- **hlavní smyčka `$341F`** – Wally (chůze, skok, pád – ★ podlahu čte
  z videopaměti), kroky, sklenice plněná časem a dotyky, ztráta života,
  rutina místnosti (nepřátelé a zařízení všech místností), jídlo, skripty
  místností (výměny předmětů, východy, příznaky nádob, stanoviště výtahu,
  posun pruhu obrazu, jízda po zábradlí, závěr), hlídač východu
- ★ **smyčka vložené hry `$55B6`** (`frame.arcade`) – Wally, šest kroků
  nepřátel, výbuchy, východ, střela, pumy; klávesa skoku střílí
- ★ **obrazovky konce originálu** (`frame.end` = `'text'` / `'stats'`):
  text konce (`$3380` došly životy, `$3399` po závěru), pak kroky
  a procenta (`$33B0`). Každá čeká na puštění ovládání a na stisk (? tři
  ovládání remaku jsou její klávesy); po druhé worker pošle `gameOver`
  s `won`, `percent`, `steps`

`initData.test.enemies` = false (nástroje) vypne rutiny místností a jídlo –
hra bez nepřátel, jak ji drží `tools/cpc/matchphysics.mjs` (CPC-M3).

★ **Blokující sekvence** (ztráta života, hlídač, posun pruhu, balon, jízda
po zábradlí) je jeden průchod originálu s mnoha čekáními na snímek: worker
ho provede naráz a obrazovky pošle po jedné – jako v ukázkové hře (níž);
ovládání se po tu dobu nečte. ★ **Závěr** na snímek nečeká, ale zdržuje se
smyčkami: obrazovka na smyčku, držená čas změřený na originálu (27,7 ms
mezi tóny, 91,2 ms krok běžícího textu; celý závěr 19,5 s).

## Hodiny: průchod hlavní smyčky

★ Hlavní smyčka `$341F` čeká na zpětný běh paprsku (`MC WAIT FLYBACK`
v `$5FB7` a znovu před kreslením Wallyho): průchod trvá celý počet snímků,
**medián 3 snímky = 59,9 ms** (`tools/cpc/tracerules.py`; bez nepřátel
2 a 3 snímky). ★ Průchod smyčky vložené hry je **5 snímků = 99,8 ms**.
? Worker tiká každých **`passMs` = 60 ms** (návrh), ve vložené hře každých
**`arcadeMs` = 60 ms** jako ve hře (operátor 2026-12-25, dřív 100) rekurzivním
`setTimeout`, **jeden průchod na zavolání časovače, nic se nedohání**
(R-046).

## Klávesnice

★ Originál se ptá firmwaru (`KM TEST KEY`): skok joystick / kurzor nahoru /
mezerník, vpravo kurzor / W / f. / joystick / P, vlevo joystick / O / Q /
kurzor / f0, a ESC (zpět na úvod). Worker za klávesy jednoho ovládání
odpovídá stavem `controls`; ? na ESC vždy ne – odchod ze hry je věc modelu.

## Náhoda

★ Jediná náhoda originálu je registr R (`LD A,R` na `$4767`, `$5510`,
`$5B36`, `$603D`). ? Worker má místo něj vlastní seedovaný generátor
(xorshift 32 bitů, semínko z `initData.seed`); `Math.random()` se
nepoužívá. Čte ji mrkání Wallyho při chůzi (`$5B36`), kapky místnosti 28
(`$4767`), pumy nepřátel vložené hry (`$5510`) a barvy běžícího textu
závěru (`$603D`); `frame.random` je poslední vytažený bajt.

## Číslo relace

`init` nese `session` a worker ho vrací v každé zprávě; aplikace předá
modelu jen zprávy poslední relace.

## Ukázková hra (`initData.demo`)

Operátor 2026-12-14: ukázková hra originálu `$3509` kódem originálu nad jeho
pamětí – `gameLogic.js` s rutinami třinácti místností, kterými ukázka
projde. Worker provede start
programu, stav titulky `$34E5` a start ukázky `$3509`; průchod je smyčka
`$353B` nad skriptem `$3609`. Vstupy se nečtou.

- běžný průchod = jedna obrazovka na `passMs` (model dává 80)
- ★ průchod s více než osmi čekáními na snímek (ztráta života) posílá
  obrazovku na každé čekání, každou na 20 ms
- ★ jízda výtahem posílá obrazovku na každý řádek posunu, každou na 26 ms
- každý snímek (hry i ukázky) nese `holdMs` – jak dlouho platí; worker
  další pošle až po něm – a `queued`, kolik obrazovek průchodu ještě čeká
- po skriptu zpráva `demoEnd` a worker stojí
- náhoda (mrkání) je generátor workeru; nástroje dají bajty originálu
  v `initData.test.random`

## Model → worker

| zpráva | pole | význam |
|---|---|---|
| `init` | `session`, `initData` | start nové hry; worker hned pošle snímek průchodu 0 |
| `controls` | `left`, `right`, `jump` (boolean) | úplný stav ovládání, posílá se při každé změně a **celý**; neznámé klíče se zahodí. Stisk, který se pustí dřív, než ho průchod přečte, se pro ten průchod podrží. |
| `pause` | – | zastaví hodiny |
| `continue` | – | rozjede je; bez předchozí `pause` neudělá nic |
| `tick` | – | jedna obrazovka v režimu `headless` (nástroje): průchod, u blokující sekvence její další obrazovka |
| `reset` | – | zahodí stav a zastaví hodiny |

`initData`:

| pole | význam |
|---|---|
| `headless` | `true`: worker netiká sám, průchod dělá zpráva `tick` |
| `seed` | semínko generátoru, 16 bitů (`?devSeed=`, R-058) |
| `passMs` | délka průchodu v ms; výchozí 60 |
| `arcadeMs` | délka průchodu smyčky vložené hry v ms; výchozí 60 |
| `immortal` | ? `true`: sklenice se po každém průchodu vyprázdní (`?devImmortal=1`) |
| `pokes` | ? zápisy `[adresa, bajt]` do dat originálu před stavbou místnosti (`?devPoke=29BA:1F,51AE:1`) |
| `data` | datové soubory hry: `{'cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game'}`; bez nich zpráva `error` |
| `demo` | `true`: ukázková hra originálu místo hry |
| `test` | nástroje: `random` = bajty registru R, které četl originál; start hry jako záznam – `pokes` = zápisy `[adresa, bajt]` před stavbou místnosti (`$340A`), `late` = před kreslením Wallyho (`$341C`); `enemies` = false: hra bez nepřátel (CPC-M3) |
| `flight` | test flight (`?testFlight`, `testFlightPage.php` → `window.appIconSprite` → `GameModel`): hra od startu originálu do konce z `tools/cpc/mkflight.mjs` – `{keys, random, speed, source, passes, outcome}`. `keys` = průchody jako běhy `[počet, klávesy, …]` s písmeny `L`, `R`, `J`; `random` = bajty registru R místo `test.random`. Let je celá dohraná hra `fullgame` (`tools/cpc/mkfullgame.py`, 9 474 průchodů do závěru); ★ klávesy letu jsou to, co hra viděla z `KM TEST KEY`. Dokud průchody letu nedojdou, bere průchod klávesy z letu místo ovládání hráče; `room`, `immortal`, `pokes`, `demo` a `test` se neberou. `speed` > 1 (`?speed=N`, 1–32): každý snímek stojí `holdMs / speed`, zvuky hrají svou rychlostí. Obrazovky konce odklepává hráč. Snímek nese `flight` = kolik průchodů letu proběhlo (jinak `null`) |
| `room` | ? start v jiné místnosti, 0–29 (`?devRoom=`, nástroje): zapíše se do `$4456` před stavbou místnosti |

## Worker → model

| zpráva | pole | význam |
|---|---|---|
| `frame` | `session`, `pass`, `video`, `mode`, `inks`, `inks2`, `flashing`, `border`, `room`, `wally`, `lives`, `arcade`, `end`, `sounds`, `clock`, `controls`, `seed`, `random`, `passMs`, `demo`, `holdMs`, `queued` | stav po průchodu: `video` je videopaměť `$C000`–`$FFFF` (`Uint8Array` 16 384 B, předaná převodem vlastnictví; řádek rastru y má adresu (y >> 3)·80 + (y & 7)·`$800`), `mode` režim hradlového pole (hra: 0), `inks` barvy 16 per jako čísla firmwaru 0–26, ★ `inks2` jejich druhé barvy a `flashing` = [snímků první barvy, snímků druhé] (`SCR SET FLASHING`; pero se dvěma barvami bliká – nepřátelé vložené hry, plamen místnosti 28 – a střídá je zobrazení), `arcade` = běží smyčka vložené hry, `end` = obrazovka konce (`null` / `'text'` / `'stats'`), `border` barva rámečku (0–26), `room` číslo místnosti `$4456`, `wally` = [x, y] z `$5873`, `lives` životy `$30C8`, ★ `sounds` = bloky, které originál dal `SOUND QUEUE` od předchozí obrazovky, v pořadí: `[adresa, [devět bajtů bloku]]` – hlavní vlákno je hraje z připravených zvuků: každý blok jednou přehraje model správce zvuku firmwaru a jeho zápisy do čipu se pak přimíchávají do proudu (`audioManager.js` `blockSound`, `hearFrame`, `playGame`; CPC-M6, připravené od 2026-12-26); průchod o více obrazovkách (závěr, ztráta života) je má u té obrazovky, u které zazněly; `clock` = místo obrazovky na hodinách hry v ms (součet dob, po které zůstaly obrazovky před ní) – podle něj drží zvuky obrazovek jdoucích těsně za sebou svůj odstup, `pass` číslo průchodu (0 = start; obrazovky jednoho průchodu mají stejné), `holdMs` a `queued` viz ukázka; v ukázce `demo: true` |
| `demoEnd` | `session` | skript ukázkové hry skončil; worker stojí |
| `gameOver` | `session`, `won`, `percent`, `steps` | obrazovky konce originálu skončily (originál jde na titulku); worker stojí. `won` = proběhl závěr, `percent` procenta z poslední obrazovky (0–100), `steps` kroky z `$24B5` |
| `error` | `session`, `message` | `init` se nepovedl |
