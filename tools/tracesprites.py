#!/usr/bin/env python3
"""Kresba spritů originálu v simulátoru → `build/sprites/sprites.json`.

    ./tools/tracesprites.py

Rutina `$AAF2` se volá nad obrazem paměti (`tools/simlib.py`) pro **každý
z 200 spritů** na obrazovce plné vzorku (XOR musí být vidět):

- všech osm posunů v bajtu (x = 40–47) na řádku 0 a na řádku 77 (přes
  hranici třetiny obrazovky)
- okraje: x = 0, 239, 240, 247, 248, 255 (pravý okraj přetéká do dalšího
  řádku videopaměti) a y = 176 (poslední řádek, na který se sprite vejde)
  pro každý osmý sprite

Do `($AAEB)` a `($AAEC)` se zapíše poloha (data, ne kód). Zaznamená se, které
bajty videopaměti se změnily, a co rutina zapsala jinam.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OUT = os.path.join(S.L.BUILD, 'sprites')
DRAW, X, Y, COUNT = 0xAAF2, 0xAAEB, 0xAAEC, 200


def pattern():
    return bytes((i * 37 + 11 + (i >> 8)) & 0xFF for i in range(6912))


def main():
    os.makedirs(OUT, exist_ok=True)
    base = pattern()
    places = [(x, y) for y in (0, 77) for x in range(40, 48)]
    edges = [(x, y) for y in (0, 176) for x in (0, 239, 240, 247, 248, 255)] + [(43, 176)]
    cases = []
    for sprite in range(COUNT):
        for x, y in places + (edges if sprite % 8 == 0 else []):
            sim, mem = S.machine()
            for i, v in enumerate(base):
                mem.poke(0x4000 + i, v)
            mem.poke(X, x)
            mem.poke(Y, y)
            mem.poke(Y + 1, 0)
            S.call(sim, mem, DRAW, {'A': sprite})
            screen = mem.screen()
            cases.append({'sprite': sprite, 'x': x, 'y': y,
                          'changes': [[i, screen[i]] for i in range(6912) if screen[i] != base[i]],
                          'writes': [[a, v] for a, v in S.writes(mem).items()]})
    json.dump({'pattern': S.b64(base), 'cases': cases},
              open(os.path.join(OUT, 'sprites.json'), 'w'))
    print('%d spritu, %d kresleni -> build/sprites/sprites.json' % (COUNT, len(cases)))


if __name__ == '__main__':
    main()
