#!/usr/bin/env python3
"""Skripty místností originálu čitelně: podmínky a akce interpretu $8C08.

Skript místnosti = řada pravidel `podmínky $FD akce $FE`, konec `$FF`.
Podmínka, která neplatí, přeskočí na bajt za nejbližším `$FE`. Počty
parametrů jsou z rozboru rutin tabulek `$8211` a `$8223`
(`sources/docs/disasm_notes.md` §3).

    ./tools/dumpscripts.py            # všech 30 místností
    ./tools/dumpscripts.py 16         # jedna místnost
"""
import sys

import pyjlib as L

SCRIPTS = 0x82C6      # 30 ukazatelů na skripty
ROOM_OBJECTS = 0x8535  # 30 × (x, y, předmět)
NAMES = 0xE479        # 32 ukazatelů na jména předmětů
ROOM_ROUTINES = 0xE616  # 38 ukazatelů na rutiny místností
ROOMS = 30

# jméno, počet parametrů
CONDITIONS = (
    ('near', 2),        # 0 $898F: Wally u bodu x,y (široké okno)
    ('at', 2),          # 1 $89AC: Wally na bodu x,y (úzké okno), jen když ($F168) = 0
    ('carrying', 1),    # 2 $89D2: nese předmět n
    ('flag169', 0),     # 3 $89E3: ($F169) ≠ 0
    ('count162', 0),    # 4 $8B67: ($F162) ≠ 0
    ('state16C', 1),    # 5 $8B88: ($F16C) = n
    ('nocount162', 0),  # 6 $8B76: ($F162) = 0
    ('noflag163', 0),   # 7 $8B71: ($F163) = 0
    ('guard', 0),       # 8 $BF5D: s ručníkem ($15) platí vždy; jinak platí jen mimo místnost ($BF52)
)
ACTIONS = (
    ('swapNamed', 1),   # 0 $89ED: nesený předmět n ↔ předmět místnosti
    ('swap', 0),        # 1 $8A3F: předmět místnosti → kapsa 1, kapsa 1 → 2, kapsa 2 → místnost
    ('goto', 3),        # 2 $8AAC: místnost n, x, y
    ('set165', 0), ('set164', 0), ('clear164', 0), ('clear165', 0),
    ('set169', 0), ('clear169', 0),
    ('count162=4', 0),  # 9 $8B35
    ('state16C=', 1),   # 10 $8B80
    ('dec162', 0),      # 11 $8B5D
    ('highlight', 1),   # 12 $824D: atributy $5988 + 6n
    ('magnet', 0),      # 13 $E799: ($E745) = $FF a atributy $45
    ('set163', 0),      # 14 $8B2A
    ('clear163', 0),    # 15 $8B23
    ('scrollColumn22', 0), ('scrollColumn0', 0),   # $8B95, $8BB1: svislý posun pruhu obrazu
    ('ride', 0),        # 18 $ED7F: Wally se veze do místnosti $0D
    ('arcade', 0),      # 19 $F4E1: vložená hra, vlastní smyčka $F491
    ('finale', 0),      # 20 $B5FB
)


def word(mem, a):
    return mem[a] | mem[a + 1] << 8


def name(mem, n):
    """Jméno předmětu `n` bez řídicích kódů (`$FC x y` = nový řádek, `$FA`)."""
    a = word(mem, NAMES + 2 * n)
    out = []
    while mem[a] != 0xFF:
        if mem[a] == 0xFC:
            out.append(' ')
            a += 3
            continue
        if mem[a] < 0x80:
            out.append(chr(mem[a]))
        a += 1
    return ''.join(out)


def script(mem, room):
    """Pravidla místnosti: seznam (podmínky, akce), každá (jméno, parametry)."""
    a = word(mem, SCRIPTS + 2 * room)
    rules = []
    while mem[a] != 0xFF:
        conds = []
        while mem[a] != 0xFD:
            nm, n = CONDITIONS[mem[a]]
            conds.append((nm, list(mem[a + 1:a + 1 + n])))
            a += 1 + n
        a += 1
        acts = []
        while mem[a] != 0xFE:
            nm, n = ACTIONS[mem[a]]
            acts.append((nm, list(mem[a + 1:a + 1 + n])))
            a += 1 + n
        a += 1
        rules.append((conds, acts))
    return rules, a + 1


def text(mem, item):
    nm, p = item
    if nm in ('carrying', 'swapNamed'):
        return '%s(%s)' % (nm, name(mem, p[0]))
    return '%s(%s)' % (nm, ','.join('$%02X' % v for v in p)) if p else nm


def main():
    mem = L.memory_image()
    rooms = [int(v, 0) for v in sys.argv[1:]] or range(ROOMS)
    for room in rooms:
        x, y, obj = mem[ROOM_OBJECTS + 3 * room:ROOM_OBJECTS + 3 * room + 3]
        rules, end = script(mem, room)
        print('místnost %2d ($%02X)  skript $%04X–$%04X  rutina $%04X  '
              'předmět $%02X %s na %d,%d'
              % (room, room, word(mem, SCRIPTS + 2 * room), end - 1,
                 word(mem, ROOM_ROUTINES + 2 * room), obj, name(mem, obj), x, y))
        for conds, acts in rules:
            print('    %-44s → %s' % (' & '.join(text(mem, c) for c in conds),
                                      ', '.join(text(mem, c) for c in acts)))


if __name__ == '__main__':
    main()
