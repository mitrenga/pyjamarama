SELECT `ndx`, `name`, `score`, `created`
FROM `rg_pj_hallOfFame`
ORDER BY `ndx` DESC
LIMIT :limit
