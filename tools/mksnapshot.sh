#!/bin/sh
# Z kazety udělá snapshoty (tools/pyjlib.py, sources/docs/tape_layout.md):
#
#   build/pyjamarama-loaded.z80   PC $FC89 — zavaděč z BASICu nahrál oba turbo
#                                 bloky a právě skáče na konec programu;
#                                 program je ještě zamíchaný
#   build/pyjamarama.z80          PC $8200 — program se rozpletl (XOR úvodním
#                                 obrázkem, pak XOR registrem R) a startuje
#
# Potřebuje sources/tape/Pyjamarama - v2.tzx (mimo git, sources/tape/README.md)
# a SkoolKit ve svision (R-008). tap2sna.py nahrává pulz po pulzu kódem ROM
# a pak kódem zavaděče (`fast-load=0`: žádná zkratka přes LD-BYTES); rozpletení
# provede simulovaný procesor včetně registru R. Výsledek porovná s obrazem
# složeným bez pulzů a bez CPU tools/matchimage.py.
#
#   ./tools/mksnapshot.sh [kazeta.tzx [prefix]]   # jiná kazeta → build/<prefix>*.z80
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SK=$(cd "$ROOT/tools" && python3 -c 'import pyjlib; print(pyjlib.SKOOLKIT)')
TAPE=${1:-$(cd "$ROOT/tools" && python3 -c 'import pyjlib; print(pyjlib.TAPE)')}
PREFIX=${2:-pyjamarama}
T2S="$SK/skoolkit-10.1.data/scripts/tap2sna.py"
mkdir -p "$ROOT/build"
[ -f "$TAPE" ] || { echo "chybi $TAPE - viz sources/tape/README.md"; exit 1; }
PYTHONPATH="$SK" python3 "$T2S" -c fast-load=0 --start 0xFC89 "$TAPE" "$ROOT/build/$PREFIX-loaded.z80" | grep -v '^\[' || true
PYTHONPATH="$SK" python3 "$T2S" -c fast-load=0 --start 0x8200 "$TAPE" "$ROOT/build/$PREFIX.z80" | grep -v '^\[' || true
