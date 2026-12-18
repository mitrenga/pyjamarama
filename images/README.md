# images/

Empty so far: the operator supplies `app-icon.svg` and `poster.png`
(`../CHECKLIST.md`).

- `poster.png` — the game's poster, also the Open Graph image of
  `../index.php`; `cover.png` is its 800 × 600 reduction (palette PNG8) for
  `/about` (`../aboutPage.php`):

      convert poster.png -resize 800x600 -colors 256 -strip PNG8:cover.png

- `app-icon.svg` → the PNG set and the favicon, made by the library's tools
  run in this directory:
  - `../app/svision/tools/make-app-icons` — `app-icon.svg` → PNG set
    (192, 256, 512, 1024, 1980), needs `rsvg-convert`
  - `../app/svision/tools/make-favicon` — `favicon.ico`, copied to the
    project root (`../favicon.ico`) as well

Until then `../favicon.ico` is the workspace's.
