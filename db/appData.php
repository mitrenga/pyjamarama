<?php

class DataCommand {

  // Co se posílá při startu aplikace – všechno vytažené z originálu
  // nástroji v tools/ (data/README.md). Hra má verzi na platformu (R-065):
  // `global` je společný, ostatní soubory jsou v `data/<platforma>/` a jejich
  // klíč tu cestu nese (`zx/tape`) – pod tím klíčem je má aplikace
  // v localStorage a bere si je přes loadDataFiles().
  //
  // - `global`     – výchozí stav hry: životy, startovní místnost a poloha
  //                  (tools/mkglobal.py)
  // - `zx/screen`  – text titulky a znakové sady (tools/dumpscreen.py)
  // - `zx/tape`    – čtyři bloky kazety, jak znějí (tools/mktape.py)
  // - `zx/loading` – blok úvodního obrázku z kazety a čísla BASICu
  //                  (tools/mktape.py)
  // - `zx/rooms`   – seznamy 30 místností, prvky, znaky, předměty místností
  //                  (tools/dumprooms.py)
  // - `zx/sprites` – tabulka řádků obrazovky a 200 spritů (tools/dumpsprites.py)
  // - `zx/panel`   – text panelu, sklenice mléka, jména předmětů, písmo
  //                  (tools/dumppanel.py)
  // - `zx/game`    – skripty místností, tabulky hry a výchozí hodnoty
  //                  proměnných (tools/dumpgame.py)
  // - `zx/sound`   – bajty, ze kterých bere délky pulzů šum vložené hry
  //                  a které ostatní soubory nemají, a úvodní melodie
  //                  (tools/dumpsound.py)
  // - `zx/colours` – barvy spritů po bodech pro COLOURS: NO CLASH (Wally),
  //                  formát editoru spritů svision; upravuje ho /spriteEditor,
  //                  tvar hlídá tools/mkcolours.mjs
  // - `c64/screen`, `c64/tape`, `c64/rooms`, `c64/sprites`, `c64/panel`,
  //   `c64/game`   – totéž pro verzi Commodore 64 (tools/c64/)
  // - `c64/sound`  – hudba úvodu verze C64: tabulka kmitočtů a tři seznamy
  //                  not (tools/c64/dumpsound.py); ukázka dialogu SOUNDS
  // - `cpc/screen`, `cpc/tape`, `cpc/rooms`, `cpc/sprites`, `cpc/panel` –
  //                  totéž pro verzi Amstrad CPC (tools/cpc/)
  // - `cpc/game`   – tabulky hry verze CPC: skripty místností, nepřátelé,
  //                  jídlo, vložená hra, texty konce, skript ukázky
  //                  (tools/cpc/dumpgame.py)
  // - `cpc/sound`  – hudba úvodu verze CPC: obálky, seznamy not a bloky
  //                  pro frontu zvuku (tools/cpc/dumpsound.py)
  //
  // Musí tu být **každý** soubor, který si některý model bere přes
  // loadDataFiles(): co tu chybí, není v localStorage a model si to pokaždé
  // stahuje zvlášť (`dataFiles.data`).
  var $files = ['global'];
  var $platformFiles = [
    'zx' => ['zx/screen', 'zx/tape', 'zx/loading', 'zx/rooms', 'zx/sprites', 'zx/panel', 'zx/game', 'zx/sound', 'zx/colours'],
    'c64' => ['c64/screen', 'c64/tape', 'c64/rooms', 'c64/sprites', 'c64/panel', 'c64/game', 'c64/sound'],
    'cpc' => ['cpc/screen', 'cpc/tape', 'cpc/rooms', 'cpc/sprites', 'cpc/panel', 'cpc/game', 'cpc/sound'],
  ];

  public function execute($postData) {
    $result = [];
    // platformu posílá aplikace (window.appPlatformName); neznámá = první
    // (tělo požadavku je JSON)
    $post = json_decode((string)$postData, true);
    $platform = is_array($post) && isset($post['platform']) ? $post['platform'] : '';
    if (!is_string($platform) || !isset($this->platformFiles[$platform])) {
      $platform = array_key_first($this->platformFiles);
    }
    foreach (array_merge($this->files, $this->platformFiles[$platform]) as $file) {
      $fileName = 'data/'.$file.'.json';
      if (!is_file($fileName)) {
        // optional data files (those a later milestone adds) arrive as null
        $result[$file] = null;
        continue;
      }
      $dataJSON = file_get_contents($fileName);
      try {
        $result[$file] = json_decode($dataJSON, false, 512, JSON_THROW_ON_ERROR);
      }
      catch (\JsonException $exception) {
        $result[$file] = ['error' => ['message' => $exception->getMessage()]];
      }
    }

    // Nejvyšší skóre ze síně slávy. Data hry na databázi nesmějí záviset:
    // když databáze chybí nebo neodpovídá, hra se spustí s nulou (bez toho
    // spadla celá odpověď a aplikace skončila na „Game data could not be
    // loaded", 2026-12-02).
    $result['hiScore'] = 0;
    try {
      $mysqli = new mysqli($GLOBALS['dbHostname'], $GLOBALS['dbUser'], $GLOBALS['dbPassword'], $GLOBALS['dbName']);
      $data = $mysqli->query('SELECT `score` FROM `rg_pj_hallOfFame` ORDER BY `score` DESC LIMIT 1');
      $mysqli->close();
      if ($data && ($row = $data->fetch_object())) {
        $result['hiScore'] = $row->score;
      }
    }
    catch (\Throwable $exception) {
      error_log('appData: hall of fame unavailable: '.$exception->getMessage());
    }

    return $result;
  } // execute

} // class DataCommand
