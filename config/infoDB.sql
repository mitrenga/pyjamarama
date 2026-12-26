SELECT `ndx`, `name`, `score`, `paces`, `completed`, `created`
FROM `rg_pj_hallOfFame`
ORDER BY `ndx` DESC
LIMIT :limit
