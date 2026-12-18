#!/usr/bin/env python3
"""Sestavení z nahrávky RZX × předloha: kde se rozejdou.

    ./tools/tracebuilds.py [--stop N]

★ Nahrávka `sources/rzx/pyjama.rzx` je z jiného sestavení programu než
předloha (`tools/matchimage.py` bod 4). Tenhle nástroj přehraje její vstupy
dvakrát – nad snapshotem z nahrávky a nad předlohou dovedenou do téhož stavu
menu (`build/pyjamarama-rzx.z80`, tools/mkrzxsnapshot.py, vložený do kopie
nahrávky) – se záznamem každé provedené instrukce, a najde **první
instrukci, která se liší** jinak než adresou v operandu.

Nahrávka předepisuje počet instrukcí na snímek, takže nad jiným programem
vydrží jen do místa, kde se posloupnost instrukcí rozejde.

★ Výsledek 2026-12-13: 1 997 816 instrukcí (200 snímků: čekání v menu,
start hry, stavba místnosti) je shodných až na adresy; rozejdou se v první
kresbě spritu – nahrávka má na `$AAE4` jinou (delší) rutinu než předloha na
`$AAF2`. Sestavení se tedy **neliší jen adresami** a nahrávka se nad
předlohou přehrát nedá (přehrávač skončí ve snímku 216 na vyčerpaných
čteních portů).

★ Zkouška nástroje 2026-12-13: první verze porovnávala obrazy a hlásila
nulu – přehrávač SkoolKitu totiž volbu `snapshot` ignoruje, když má nahrávka
snapshot vložený, a oba běhy hrály totéž sestavení. Odhalily to snapshoty se
záměrnou chybou (jiný R, jiná konstanta zpoždění), které daly taky nulu.
Proto se snapshot předlohy vkládá do kopie nahrávky (`playrzx.with_snapshot`).
"""
import argparse, os, re, sys, types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L      # noqa: E402
import playrzx          # noqa: E402
from skoolkit import rzxplay, SkoolKitError   # noqa: E402

SNAPSHOT = os.path.join(L.BUILD, 'pyjamarama-rzx.z80')
OUT = os.path.join(L.BUILD, 'rzx')


def trace(rzx, path, stop):
    """Záznam instrukcí přehrání; vrátí chybu přehrávače, nebo None."""
    opts = types.SimpleNamespace(cmio=False, flags='0', force=False, fps=0, map=None,
                                 screen=False, python=False, quiet=True, scale=1,
                                 snapshot=None, stop=stop, trace=path, dump=None,
                                 no_screen=True, depth=2, decimal=False)
    try:
        rzxplay.run(rzx, opts)
    except SkoolKitError as e:
        return str(e)
    return None


def operation(line):
    p = line.split(' ', 4)
    return re.sub(r'\$[0-9A-F]{4}', '$nnnn', p[4]) if len(p) > 4 else ''


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--stop', type=int, default=230)
    args = ap.parse_args()
    if not os.path.exists(SNAPSHOT):
        sys.exit('chybi %s - spust tools/mkrzxsnapshot.py' % SNAPSHOT)
    os.makedirs(OUT, exist_ok=True)
    other = playrzx.with_snapshot(L.RZX, SNAPSHOT, os.path.join(OUT, 'with-snapshot.rzx'))
    ea = trace(L.RZX, os.path.join(OUT, 'a.trace'), args.stop)
    eb = trace(other, os.path.join(OUT, 'b.trace'), args.stop)
    a = open(os.path.join(OUT, 'a.trace')).read().split('\n')
    b = open(os.path.join(OUT, 'b.trace')).read().split('\n')
    print('sestaveni z nahravky: %d instrukci%s' % (len(a), ' (%s)' % ea if ea else ''))
    print('predloha:             %d instrukci%s' % (len(b), ' (%s)' % eb if eb else ''))
    for i in range(min(len(a), len(b))):
        if operation(a[i]) != operation(b[i]):
            print('prvni rozdil na instrukci %d:' % i)
            for k in range(max(0, i - 6), min(len(a), len(b), i + 8)):
                print('  %-44s | %s' % (a[k], b[k]))
            return
    print('zadny rozdil v %d instrukcich' % min(len(a), len(b)))


if __name__ == '__main__':
    main()
