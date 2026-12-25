#!/usr/bin/bash
#
# checkPerms – zkontroluje (a s --fix opraví) práva, která na vývojovém
# serveru potřebuje editor spritů svision (/spriteEditor, R-068): proces PHP
# (uživatel webového serveru) musí smět přepsat soubory, které editor ukládá
# přes db/editorSaveSprite.php. Stejný model jako v Endless Universe.
#
# Soubor zůstává VLASTNĚNÝ vývojářem (git a ruční úpravy fungují jako dřív)
# a SKUPINU má webového uživatele s právem zápisu. Koncový bod přepisuje
# soubor na místě (žádný dočasný soubor a přejmenování), takže stačí g+rw na
# souboru – do adresáře webový uživatel nepíše a jiný soubor nevytváří.
# Ostatní smějí jen číst.
#
# Použití (z kořene projektu):
#   tools/checkPerms.sh               zkontroluje a vypíše
#   tools/checkPerms.sh --fix         opraví
#   tools/checkPerms.sh --fix apache  jiná skupina webu (výchozí www-data)
#
# Oprava potřebuje sudo: skupinu na webovou smí změnit jen root nebo její
# člen. Práva nejsou v gitu – po novém checkoutu se musí nastavit znovu.

WEB_GROUP=${2:-www-data}
# tytéž soubory jako FILES v db/editorSpriteList.php a db/editorSaveSprite.php
FILES="data/zx/colours.json"

OWNER=$(stat -c '%U' .)
problems=0
for file in $FILES; do
  if [ ! -f "$file" ]; then
    echo "CHYBÍ: $file – spusť z kořene projektu." >&2
    exit 2
  fi
  owner=$(stat -c '%U' "$file")
  group=$(stat -c '%G' "$file")
  mode=$(stat -c '%A' "$file")
  if [ "$owner" != "$OWNER" ]; then
    echo "ŠPATNÝ VLASTNÍK ($owner, má být $OWNER): $file"
    problems=$((problems+1))
  fi
  if [ "$group" != "$WEB_GROUP" ]; then
    echo "ŠPATNÁ SKUPINA ($group, má být $WEB_GROUP): $file"
    problems=$((problems+1))
  fi
  case "$mode" in
    -rw-rw-r--) : ;;
    *) echo "PRÁVA $mode, mají být -rw-rw-r--: $file"; problems=$((problems+1)) ;;
  esac
done

if [ "$problems" -eq 0 ]; then
  echo "OK: soubory editoru jsou $OWNER:$WEB_GROUP s právy rw-rw-r--"
  exit 0
fi

if [ "$1" != "--fix" ]; then
  echo
  echo "$problems problémů – oprav 'tools/checkPerms.sh --fix' (používá sudo)."
  exit 1
fi

for file in $FILES; do
  sudo chown "$OWNER:$WEB_GROUP" "$file" || exit 1
  sudo chmod u=rw,g=rw,o=r "$file" || exit 1
done
echo "OPRAVENO: soubory editoru jsou $OWNER:$WEB_GROUP s právy rw-rw-r--"
