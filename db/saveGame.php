<?php

class DataCommand {
   
   public function execute($postData) {
      $data = json_decode($postData);
      $mysqli = new mysqli($GLOBALS['dbHostname'], $GLOBALS['dbUser'], $GLOBALS['dbPassword'], $GLOBALS['dbName']);
      $data = $mysqli->query(sprintf ('INSERT INTO `rg_pj_hallOfFame` (`name`, `score`, `paces`, `completed`, `created`) VALUES (\'%s\', %d, %d, %d, NOW())', $mysqli->real_escape_string($data->name), $data->score, $data->paces ?? 0, empty($data->completed) ? 0 : 1));

      $data = $mysqli->query('SELECT `score` FROM `rg_pj_hallOfFame` ORDER BY `score` DESC LIMIT 1');
      $mysqli->close();
      $result = [];
      $result['hiScore'] = 0;
      if ($row = $data->fetch_object()) {
         $result['hiScore'] = $row->score;
      }
      return $result;
   } // execute

} // class DataCommand

