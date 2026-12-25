<?php

/**
 * Koncový bod editoru spritů svision (`/spriteEditor`, R-068): soubory se
 * sprity, které editor smí otevřít, a klíče spritů v nich – ve tvaru, jaký
 * editor čeká: {status, scenes: {<skupina>: {files: [{file, sprites}]}}}.
 * Jen ve vývojovém režimu (`$devMode`).
 */
class DataCommand {

  // skupina (verze hry) => soubory; tytéž smí přepsat editorSaveSprite.php
  const FILES = ['zx' => ['data/zx/colours.json']];

  public function execute($postData) {
    if (empty($GLOBALS['devMode'])) {
      return ['status' => 'denied'];
    }
    $scenes = [];
    foreach (self::FILES as $group => $files) {
      $found = [];
      foreach ($files as $file) {
        $json = is_file($file) ? json_decode(file_get_contents($file), true) : null;
        if (is_array($json) && isset($json['sprites']) && is_array($json['sprites'])) {
          $found[] = ['file' => $file, 'sprites' => array_keys($json['sprites'])];
        }
      }
      if (count($found) > 0) {
        $scenes[$group] = ['files' => $found];
      }
    }
    return ['status' => 'ok', 'scenes' => $scenes];
  } // execute

} // class DataCommand
