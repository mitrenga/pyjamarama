![](/images/app-icon-256x256.png)

Pyjamarama
=====================
The 1984 ZX Spectrum 48K game, being rebuilt for modern web browsers.

## About
Pyjamarama was written in 1984 by Chris Hinsley and published by Mikro-Gen
— the second game of the Wally Week series. This is a faithful remake based
on the original tapes — not an emulator and not a binary copy. It is built
on the [svision](https://github.com/mitrenga/svision) library.

The game has three versions switched in the menu (the item `PLATFORM`) — ZX
Spectrum 48K (the default), Commodore 64 and Amstrad CPC. Each is a remake
of its own original and has its code in `app/<platform>/`, its data in
`data/<platform>/` and its tools in `tools/` (ZX) or `tools/<platform>/`.

**Status: all three versions are a whole game with its sound (milestone
M6), checked by the tools; in a browser they have been tried only in
outline.** What remains is the tuning and the release (M7).

Each version is the code of its original converted routine by routine,
running over the original's own memory: the menu of the remake, LOAD TAPE
with the tape's own loader and the picture coming out of the bytes that are
heard, the original's title with its tune and — when no key is pressed —
the original's demo, the 30 rooms, Wally walking and jumping by what he
reads from the screen, the scripts of the rooms with the exchange of
objects, the enemies and devices of the rooms, the food, the rocket, the
banister, the game within the game with a main loop of its own, the ending
and the screens of the end. The original has no score — it counts steps and
a percentage; the hall of fame takes the percentage.

- **ZX Spectrum 48K** — the sound is the beeper, write by write to the port
  in T states of the Z80. Wally, the enemies and the devices are drawn as a
  layer of their own colour (`COLOURS: NO CLASH / ORIGINAL` in SETTINGS >
  DISPLAY).
- **Commodore 64** — a hires bitmap with hardware sprites; the original
  only writes to the SID and the chip plays by itself, and so does the
  remake over svision's model of the SID 6581.
- **Amstrad CPC** (CPC 464, mode 0) — the original uses the firmware (mode,
  inks, keyboard, the sound queue); the remake has a model of the
  firmware's sound manager over the AY chip, and the tools compare the
  firmware calls in order.

The main loops of the ZX Spectrum and Commodore 64 originals do not wait
for the frame. The remake's worker
ticks every 40 ms on the ZX Spectrum and the Commodore 64 and every 60 ms
on the Amstrad CPC, whose original waits for the frame. Random numbers
come from a seeded generator of the remake's own.

Supported:
- keyboard (redefinable keys)
- gamepad
- touchscreen
- PWA application

Everything is checked against the running original — the whole memory after
every pass of the main loop, byte for byte. The ZX Spectrum version
(`tools/`):

| tool | what it compares | checks | differences |
|---|---|---|---|
| `matchimage` | the memory image built from the tape against the simulated loading | 231 216 | 0 |
| `matchloading` | the loading picture | 34 560 | 0 |
| `matchscreen` | the title screen composed from data against the original's video memory | 6 913 | 0 |
| `matchtape` | LOAD TAPE: data, pulses and video memory step by step | 2 424 003 | 0 |
| `matchrooms` | all 30 rooms built by the converted routines, and the change of a room step by step | 2 534 658 | 0 |
| `matchsprites` | every one of the 200 sprites in every shift | 24 378 901 | 0 |
| `matchpanel` | the panel: 1 024 pairs of objects carried, lives, the glass of milk | 7 930 286 | 0 |
| `matchphysics` | the game without the enemies: 179 749 passes of 150 records | 8 238 794 932 | 0 |
| `matchrules` | whole games with the original's code untouched: 239 719 passes of 258 records, 85 games played to their end | 10 988 253 785 | 0 |
| `matchentities` | the 18 kinds of enemies and devices, each from records of its own, and a whole game solved from the original's start: 143 814 passes of 305 records | 6 592 753 174 | 0 |
| `matchsound` | the sound: every write to the speaker's port and its time in T states | 5 945 386 | 0 |
| `matchdemo` | the original's demo | 55 796 398 | 0 |
| `runworker` | the worker: the original's games given to it through its protocol alone | 3 451 758 | 0 |

The Commodore 64 version (`tools/c64/`):

| tool | what it compares | checks | differences |
|---|---|---|---|
| `matchimage` | the memory image built from the tape against the load in VICE, and against a second copy of the program | 206 656 | 0 |
| `matchscreen` | the title and the original's menu screens composed from data | 72 057 | 0 |
| `matchtape` | LOAD TAPE: the tape's own loader cycle by cycle — every stripe of the border and every byte over the whole tape | 1 453 090 | 0 |
| `matchrooms` | the start of the game in all 30 rooms and the change of a room: the bitmap, its colours, the sprites' registers | 1 156 985 | 0 |
| `matchsprites` | every one of the 205 shapes, every position of a sprite, Wally | 3 142 155 | 0 |
| `matchpanel` | the panel: 1 036 pairs of objects carried, lives, the glass of milk | 10 733 955 | 0 |
| `matchphysics` | the game without the enemies: 190 126 passes of 163 records | 12 422 636 228 | 0 |
| `matchrules` | whole games with the original's code untouched: 243 593 passes of 275 records, 90 games played to their end | 15 917 445 999 | 0 |
| `matchentities` | the 18 kinds of enemies and devices, each from records of its own, and a whole game solved from the original's start: 142 397 passes of 330 records | 9 306 668 956 | 0 |
| `matchsound` | the sound: the writes to the SID with the cycles between them and the title's tune, with VICE as a witness | 1 449 198 | 0 |
| `matchdemo` | the original's demo | 68 998 668 | 0 |
| `runworker`, `runapp` | the worker through its protocol alone; the application without a browser | 2 435 767 + 9 109 | 0 |

The Amstrad CPC version (`tools/cpc/`):

| tool | what it compares | checks | differences |
|---|---|---|---|
| `matchimage` | the memory image built from the tape against the simulated loading pulse by pulse, and against a second copy of the program | 110 554 | 0 |
| `matchscreen` | the title and the loading screen composed from data | 577 629 | 0 |
| `matchtape` | LOAD TAPE: the tape's own loader over the whole tape and over faulty tapes, and the screens of the firmware and BASIC | 183 920 | 0 |
| `matchrooms` | the start of the game in all 30 rooms and the change of a room: the video memory, the firmware calls in order, the variables | 2 128 797 | 0 |
| `matchsprites` | every one of the 656 sprites and the characters of both character routines | 47 063 466 | 0 |
| `matchpanel` | the panel: 1 573 combinations of objects carried, lives, the glass of milk | 28 752 387 | 0 |
| `matchphysics` | the game without the enemies: 84 868 passes of 177 records | 5 581 592 622 | 0 |
| `matchrules` | whole games with the original's code untouched: 131 910 passes of 293 records, 88 games played to their end | 8 681 315 477 | 0 |
| `matchentities` | the 18 kinds of enemies and devices, each from records of its own: 108 987 passes of 358 records | 7 180 594 358 | 0 |
| `matchsound` | the sound: the firmware's sound queue down to the writes to the AY chip, 293 games and 480 made-up sounds | 11 034 287 | 0 |
| `matchdemo` | the original's demo | 66 059 905 | 0 |
| `runworker`, `runapp` | the worker through its protocol alone; the application without a browser | 1 680 140 + 16 113 | 0 |


## Controls
| key | action |
|---|---|
| ← → | walk |
| Space | jump |
| Esc | pause |

All keys can be redefined in the menu.


## Requirements
- PHP 8.1+
- nginx
- MySQL / MariaDB
- Node.js + terser, for building the bundle (`npm i -g terser`)
- es-check, for the ES2018 compatibility gate in `svtool verify` (`npm i -g es-check`)
- Python 3, only for the tools that extract and verify the data of the original


## Install
(`~/` below refers to the project root, not your home directory.)
- clone this repository
- clone library repository https://github.com/mitrenga/svision **next to it** —
  `~/app/svision` is a relative symlink to `../../svision`
- check symlink ~/app/svision
- configure nginx (example: ~/config/nginx.conf)
- create path ~/js with permissions 0777
- create database (script: ~/config/createDB.sql) — the hall of fame needs it;
  the game itself starts without it
- create configuration file ~/config/config.php (example: ~/config/config.php.sample)
- build the production bundle: ~/app/svision/tools/svtool build bundle


## Developer mode
`$devMode = true;` in `~/config/config.php` serves the sources under `app/`
directly, without a bundle, and bypasses the service worker;
`['serviceWorker' => true]` keeps the service worker; `false` or not set is
production (minified bundle + service worker). `$devModeName` is a label
shown in the top border of the screen, so a development instance is
recognizable at a glance.

`?devSeed=<n>` starts the game from a given seed, `?devRoom=<0-29>` in a
given room. `?devImmortal=1` keeps Wally alive, `?devPoke=` writes bytes
into the game's memory at its start. `?devPlatform=<zx|c64|cpc>` picks the
version of the game for one page load, whatever the cookie says. All of
them work in developer mode only.


## Build & tooling
The `svtool` CLI (`~/app/svision/tools/svtool`) builds and checks the deploy. Run it from the project root:
- `svtool build bundle` — minified production bundles, one per platform listed in `config/compile.json`: `js/bundle.<version>.<platform>.min.js` (requires terser)
- `svtool build debug-bundle` — the same concatenation left unminified, for debugging on a device whose console cannot be opened
- `svtool verify` — check the `js/` deploy is complete, matches the current sources, and stays within ES2018
- `svtool info` — show the app version, deploy state and the most recent database records
- `svtool clean` — remove everything generated from `js/`


## Game data
The data of the game are in `data/`, described in
[data/README.md](data/README.md). The server sends them to the application
in a single request (`db/appData.php`). Each file is written by one tool from
`tools/` ([tools/README.md](tools/README.md)), never by hand, so the
application runs from this repository as it is. The protocol between the
game and its worker is in `app/<platform>/WORKER-PROTOCOL.md`.

Regenerating or verifying the data needs the original, which is copyrighted
and **not part of this repository**; it goes to `sources/`. The program of
the original is not in the data: LOAD TAPE plays it as noise. Only the
stretches of memory the converted routines read are there.


## Repository layout
| path | contents |
|---|---|
| `app/zx/`, `app/c64/`, `app/cpc/` | the ZX Spectrum, the Commodore 64 and the Amstrad CPC version of the game — ES modules; the workers are classic scripts |
| `data/` | the data extracted from the originals; `data/zx/`, `data/c64/` and `data/cpc/` those of a version |
| `tools/` | extraction (`dump*`, `mk*`), recording (`trace*`) and verification (`match*`) tools |
| `db/` | PHP endpoints: game data, hall of fame, statistics |
| `config/` | nginx, database, bundle configuration |
| `images/` | poster, cover, application icon and favicon |


## Credits
- **Pyjamarama** © 1984 Mikro-Gen, written by Chris Hinsley. This is an
  unofficial fan remake, not affiliated with the original's authors or
  publishers.
- The ZX Spectrum version prints with the ZX Spectrum ROM font © Amstrad
  plc; Amstrad permits its redistribution for non-commercial use.
- Built on the [svision](https://github.com/mitrenga/svision) library.


## License
The remake's source code is licensed under CC BY-NC-SA 4.0, see the
[LICENSE](LICENSE) file. The license does not cover the original game — its
graphics, texts, music and the data extracted from it belong to their
authors.
