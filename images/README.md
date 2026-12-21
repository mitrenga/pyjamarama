# images/

`poster.png` is the game's poster (1448 × 1086, supplied by the operator
2026-12-21), also the Open Graph image of `../index.php`; `cover.png` is
its 800 × 600 reduction (palette PNG8) for `/about` (`../aboutPage.php`):

    convert poster.png -resize 800x600 -colors 256 -strip PNG8:cover.png

`app-icon.svg` (supplied by the operator 2026-12-21) is Wally of the poster
– striped pyjamas, nightcap and red slippers – on a plain dark
grey background. It is a drawing, not graphics taken out of the original.
From it come the PNG set and the favicon, made by the library's tools run
in this directory:

- `../app/svision/tools/make-app-icons` — `app-icon.svg` → PNG set
  (192, 256, 512, 1024, 1980), needs `rsvg-convert`
- `../app/svision/tools/make-favicon` — `favicon.ico`, copied to the
  project root (`../favicon.ico`) as well
