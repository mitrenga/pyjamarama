/**
 * Zápis dat test flightu do stránky `testFlightPage.php`.
 *
 * Stránka nese lety všech verzí hry v sobě – konstanta `FLIGHTS`, na každou
 * verzi jeden řádek JSON v nowdoc mezi `<<<'FLIGHT_<VERZE>'` a `FLIGHT_<VERZE>`.
 * `writeFlight` ten řádek vymění (verze, kterou stránka ještě nemá, přibude
 * na konec konstanty) a zbytek souboru nechá být.
 */
import fs from 'node:fs';

/**
 * @param {string} file stránka (`testFlightPage.php`; odkaz se následuje)
 * @param {string} platform verze hry (`zx`, `c64`, `cpc`)
 * @param {Object} flight data letu
 */
export function writeFlight(file, platform, flight) {
  const label = 'FLIGHT_'+platform.toUpperCase();
  const data = JSON.stringify(flight);
  if (data.includes('\n') || data.includes(label)) {
    throw new Error('data letu se do nowdoc '+label+' nevejdou');
  }
  const page = fs.readFileSync(file, 'utf8');
  const entry = `    '${platform}' => <<<'${label}'\n${data}\n${label},\n`;
  const present = new RegExp(`^ *'${platform}' => <<<'${label}'\\n[^\\n]*\\n${label},\\n`, 'm');
  const end = /^ {2}\]; \/\/ FLIGHTS$/m;
  let next;
  if (present.test(page)) {
    next = page.replace(present, () => entry);
  } else if (end.test(page)) {
    next = page.replace(end, (line) => entry+line);
  } else {
    throw new Error(file+' nemá konstantu FLIGHTS');
  }
  fs.writeFileSync(file, next);
}
