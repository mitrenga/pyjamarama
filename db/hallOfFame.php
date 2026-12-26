<?php

class DataCommand {
   
   public function execute($postData) {
      $mysqli = new mysqli($GLOBALS['dbHostname'], $GLOBALS['dbUser'], $GLOBALS['dbPassword'], $GLOBALS['dbName']);
      $data = $mysqli->query('SELECT `name`, `score`, `paces`, `completed` FROM (SELECT `name`, `score`, `paces`, `completed`, `ndx`, ROW_NUMBER() OVER (PARTITION BY `name` ORDER BY `completed` DESC, `score` DESC, `paces` ASC, `ndx` ASC) AS `place` FROM `rg_pj_hallOfFame`) AS `games` WHERE `place` = 1 ORDER BY `completed` DESC, `score` DESC, `paces` ASC, `ndx` ASC LIMIT 10');
      $mysqli->close();
      return $data;
   } // execute

} // class DataCommand

