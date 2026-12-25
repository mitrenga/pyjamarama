<?php

/**
 * Koncový bod editoru spritů svision (`/spriteEditor`, R-068): uloží soubor
 * barev spritů. Vstup {file, data}; `data` je celý soubor ({colors, sprites}).
 *
 * Jen ve vývojovém režimu (`$devMode`) a jen do souborů, které vyjmenovává
 * editorSpriteList.php. **Měnit se smí jen barva bodu** – kresba je originál:
 * paleta, klíče spritů, rozměry, počet obrazů i to, které body jsou prázdné,
 * musí být stejné jako v souboru na disku; jinak se nic nezapíše. (Tvar proti
 * originálu drží tools/mkcolours.mjs.) Zapisuje se do existujícího souboru na
 * místě, aby mu zůstal vlastník – soubor musí být pro uživatele webového
 * serveru zapisovatelný (tools/checkPerms.sh).
 */
class DataCommand {

  // tytéž soubory jako v editorSpriteList.php
  const FILES = ['zx' => ['data/zx/colours.json']];

  public function execute($postData) {
    if (empty($GLOBALS['devMode'])) {
      return ['status' => 'denied'];
    }
    $input = json_decode($postData, true);
    if (!is_array($input) || !isset($input['file'], $input['data'])) {
      return ['status' => 'error', 'message' => 'file and data required'];
    }
    $file = $input['file'];
    $allowed = false;
    foreach (self::FILES as $files) {
      $allowed = $allowed || in_array($file, $files, true);
    }
    if (!$allowed || !is_file($file)) {
      return ['status' => 'error', 'message' => 'invalid file path'];
    }
    $old = json_decode(file_get_contents($file), true);
    $data = $input['data'];
    $problem = $this->changed($old, $data);
    if ($problem !== false) {
      return ['status' => 'error', 'message' => 'only the colours of the points may change: '.$problem];
    }
    $json = json_encode($data, JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE);
    if ($json === false) {
      return ['status' => 'error', 'message' => 'data cannot be encoded'];
    }
    if (!is_writable($file) || file_put_contents($file, $json."\n", LOCK_EX) === false) {
      return ['status' => 'error', 'message' => 'write failed (is the file writable for the web server?)'];
    }
    return ['status' => 'ok'];
  } // execute

  /**
   * Co se v datech změnilo kromě barev bodů.
   * @return string|false Popis první změny, nebo false.
   */
  private function changed($old, $data) {
    if (!is_array($old) || !is_array($data) || !isset($data['colors'], $data['sprites'])
        || !is_array($data['colors']) || !is_array($data['sprites'])) {
      return 'data must carry colors and sprites';
    }
    if ($data['colors'] !== $old['colors']) {
      return 'the palette';
    }
    if (array_keys($data) !== array_keys($old) || array_keys($data['sprites']) !== array_keys($old['sprites'])) {
      return 'the sprites of the file';
    }
    foreach ($old['sprites'] as $key => $sprite) {
      $new = $data['sprites'][$key];
      if (!is_array($new) || ($new['width'] ?? null) !== $sprite['width'] || ($new['height'] ?? null) !== $sprite['height']
          || ($new['colourOnly'] ?? null) !== ($sprite['colourOnly'] ?? null)
          || !isset($new['clips']) || !is_array($new['clips']) || array_keys($new['clips']) !== array_keys($sprite['clips'])
          || !isset($new['timelines']) || !is_array($new['timelines'])) {
        return 'the shape of the sprite '.$key;
      }
      foreach ($sprite['clips'] as $name => $clip) {
        $newClip = $new['clips'][$name];
        if (!is_array($newClip) || ($newClip['type'] ?? null) !== $clip['type'] || !isset($newClip['sprites'])
            || !is_array($newClip['sprites']) || count($newClip['sprites']) !== count($clip['sprites'])) {
          return 'the pictures of '.$key.'/'.$name;
        }
        foreach ($clip['sprites'] as $f => $rows) {
          $newRows = $newClip['sprites'][$f] ?? null;
          if (!is_array($newRows) || count($newRows) !== count($rows)) {
            return 'the lines of '.$key.'/'.$name.'['.$f.']';
          }
          foreach ($rows as $y => $row) {
            $newRow = $newRows[$y] ?? null;
            if (!is_string($newRow) || strlen($newRow) !== strlen($row)) {
              return 'the line '.$y.' of '.$key.'/'.$name.'['.$f.']';
            }
            for ($x = 0; $x < strlen($row); $x++) {
              $ch = $newRow[$x];
              if (!array_key_exists($ch, $old['colors']) || (($old['colors'][$ch] === false) !== ($old['colors'][$row[$x]] === false))) {
                return 'the point '.$x.' of the line '.$y.' of '.$key.'/'.$name.'['.$f.']';
              }
            }
          }
        }
      }
    }
    return false;
  } // changed

} // class DataCommand
