#!/usr/bin/env python3
"""Obrazovky originálu mimo hru z běhu → `build/ref/*.scr` pro `matchscreen`.

    ./tools/tracescreen.py

Pustí předlohu od startu programu (`build/pyjamarama.z80`, `mksnapshot.sh`)
bez kláves a uloží videopaměť titulky – úvodní obrázek s textem `PRESS A
KEY TO CONTINUE` – ze snímku, ve kterém už hraje úvodní hudba.
"""
import os, shutil, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L       # noqa: E402
import playtrace         # noqa: E402

FRAME = 60      # titulka je hotová v prvním snímku, hudba hraje stovky snímků


def main():
    ref = os.path.join(L.BUILD, 'ref')
    os.makedirs(ref, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        playtrace.run(L.SNAPSHOT, FRAME + 1, tmp, None, [], (FRAME,))
        shutil.copy(os.path.join(tmp, 'frame%05d.scr' % FRAME), os.path.join(ref, 'title.scr'))
    print('-> %s' % os.path.join(ref, 'title.scr'))


if __name__ == '__main__':
    main()
