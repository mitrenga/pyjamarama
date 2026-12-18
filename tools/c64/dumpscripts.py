#!/usr/bin/env python3
"""Skripty místností originálu C64 čitelně: podmínky a akce interpretu `$1062`.

Skript místnosti = řada pravidel `podmínky $FD akce $FE`, konec `$FF` –
tentýž tvar jako ve verzi ZX (`tools/dumpscripts.py`, interpret `$8C08`).
Podmínka, která neplatí, přeskočí na bajt za nejbližším `$FE`. Počty
parametrů jsou z rozboru rutin tabulek `$0D47` / `$0D50` (9 podmínek)
a `$0D59` / `$0D6E` (21 akcí) – `sources/docs/c64/disasm_notes.md`.

    ./tools/c64/dumpscripts.py            # všech 30 místností
    ./tools/c64/dumpscripts.py 16         # jedna místnost
    ./tools/c64/dumpscripts.py --zx       # porovnání s pravidly verze ZX
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjc64lib as L                                             # noqa: E402

SCRIPTS_LO, SCRIPTS_HI = 0x0D83, 0x0DA1   # 30 ukazatelů na skripty
ROOM_X, ROOM_Y, ROOM_OBJECT = 0x19E0, 0x19FE, 0x1A1C   # předmět místnosti
NAMES_LO, NAMES_HI = 0x7D6B, 0x7D8B       # 32 ukazatelů na jména předmětů
ROOMS = 30

# jméno, počet parametrů, adresa rutiny
CONDITIONS = (
    ('near', 2, 0x0DBF),         # 0: Wally u bodu x,y (široké okno)
    ('at', 2, 0x0DE0),           # 1: Wally na bodu x,y (úzké okno), jen když ($8A76) = 0
    ('carrying', 1, 0x0E09),     # 2: nese předmět n
    ('flag77', 0, 0x0E1D),       # 3: ($8A77) ≠ 0
    ('count70', 0, 0x0F8C),      # 4: ($8A70) ≠ 0
    ('state7A', 1, 0x0FB3),      # 5: ($8A7A) = n
    ('nocount70', 0, 0x0FA2),    # 6: ($8A70) = 0
    ('noflag71', 0, 0x0F97),     # 7: ($8A71) = 0
    ('guard', 0, 0x8167),        # 8: s ručníkem ($15) platí vždy; jinak platí jen mimo místnost ($815E)
)
ACTIONS = (
    ('swapNamed', 1, 0x0E28),    # 0: nesený předmět n ↔ předmět místnosti
    ('swap', 0, 0x0E5A),         # 1: předmět místnosti → kapsa 1, kapsa 1 → 2, kapsa 2 → místnost
    ('goto', 3, 0x0EC1),         # 2: místnost n, x, y
    ('set73', 0, 0x0EDD), ('set72', 0, 0x0EFC), ('clear72', 0, 0x0F13), ('clear73', 0, 0x0EF4),
    ('set77', 0, 0x0F1B), ('clear77', 0, 0x0F32),
    ('count70=4', 0, 0x0F50),    # 9: a tvar `$71` do bitmapy na (19, 17)
    ('state7A=', 1, 0x0FAA),     # 10
    ('dec70', 0, 0x0F86),        # 11
    ('highlight', 1, 0x17CF),    # 12: barvy čtyř buněk řádku 12, jedna z nich jinak
    ('magnet', 0, 0x1804),       # 13: ($8A86) = $FF a barvy 18 buněk
    ('set71', 0, 0x0F42),        # 14: a tvar `$71` do bitmapy na (19, 12)
    ('clear71', 0, 0x0F3A),      # 15
    ('scrollA', 0, 0x0FC1), ('scrollB', 0, 0x0FD7),   # 16, 17: svislý posun pruhu obrazu (raketa)
    ('ride', 0, 0x1707),         # 18: Wally se veze do místnosti $0D
    ('arcade', 0, 0x8D13),       # 19: vložená hra
    ('finale', 0, 0x10AD),       # 20
)
# stejná pravidla ve verzi ZX se jmenují podle adres ZX
ZX_NAMES = {'flag77': 'flag169', 'count70': 'count162', 'state7A': 'state16C',
            'nocount70': 'nocount162', 'noflag71': 'noflag163', 'set73': 'set165',
            'set72': 'set164', 'clear72': 'clear164', 'clear73': 'clear165', 'set77': 'set169',
            'clear77': 'clear169', 'count70=4': 'count162=4', 'state7A=': 'state16C=',
            'dec70': 'dec162', 'set71': 'set163', 'clear71': 'clear163',
            'scrollA': 'scrollColumn22', 'scrollB': 'scrollColumn0'}


def check_tables(mem):
    """Adresy rutin v tabulkách skoků programu proti těm tady."""
    for i, (nm, n, a) in enumerate(CONDITIONS):
        assert mem[0x0D47 + i] | mem[0x0D50 + i] << 8 == a, nm
    for i, (nm, n, a) in enumerate(ACTIONS):
        assert mem[0x0D59 + i] | mem[0x0D6E + i] << 8 == a, nm


def start(mem, room):
    return mem[SCRIPTS_LO + room] | mem[SCRIPTS_HI + room] << 8


def name(mem, n):
    """Jméno předmětu `n` bez řídicích kódů (`$FE c` barva, `$FC dx dy`
    posun = nový řádek, `$FB lo hi` sada, `$FA`)."""
    a = mem[NAMES_LO + n] | mem[NAMES_HI + n] << 8
    out = []
    while mem[a] != 0xFF:
        if mem[a] in (0xFC, 0xFB):
            if mem[a] == 0xFC:
                out.append(' ')
            a += 3
            continue
        if mem[a] == 0xFE:
            a += 2
            continue
        if mem[a] < 0x80:
            out.append(chr(mem[a]))
        a += 1
    return ' '.join(''.join(out).split())


def script(mem, room):
    """Pravidla místnosti: seznam (podmínky, akce), každá (jméno, parametry)."""
    a = start(mem, room)
    rules = []
    while mem[a] != 0xFF:
        conds = []
        while mem[a] != 0xFD:
            nm, n, _ = CONDITIONS[mem[a]]
            conds.append((nm, list(mem[a + 1:a + 1 + n])))
            a += 1 + n
        a += 1
        acts = []
        while mem[a] != 0xFE:
            nm, n, _ = ACTIONS[mem[a]]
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


def compare_zx(mem):
    """Pravidla C64 proti pravidlům ZX: stejné podmínky a akce, parametry
    kromě souřadnic stejné."""
    sys.path.insert(0, os.path.join(HERE, '..'))
    import dumpscripts as Z
    import pyjlib
    zx = pyjlib.memory_image()
    place = ('near', 'at')
    same = other = 0
    for room in range(ROOMS):
        mine, theirs = script(mem, room)[0], Z.script(zx, room)[0]

        def shape(rules, names):
            out = []
            for conds, acts in rules:
                out.append(([(names.get(n, n), None if n in place else p) for n, p in conds],
                            [(names.get(n, n), p[:1] if n == 'goto' else p) for n, p in acts]))
            return out
        a, b = shape(mine, ZX_NAMES), shape(theirs, {})
        if a == b:
            same += 1
            continue
        other += 1
        print('místnost %2d: pravidla se liší (C64 %d, ZX %d)' % (room, len(mine), len(theirs)))
        for i in range(max(len(a), len(b))):
            x = a[i] if i < len(a) else None
            y = b[i] if i < len(b) else None
            if x != y:
                print('    C64 %s' % (x,))
                print('    ZX  %s' % (y,))
    print('%d místností má tatáž pravidla jako ZX (podmínky, akce, parametry mimo souřadnice), %d jiná'
          % (same, other))


def main():
    mem = L.memory_image()
    check_tables(mem)
    args = sys.argv[1:]
    if '--zx' in args:
        return compare_zx(mem)
    rooms = [int(v, 0) for v in args] or range(ROOMS)
    total = 0
    for room in rooms:
        obj = mem[ROOM_OBJECT + room]
        rules, end = script(mem, room)
        total += len(rules)
        print('místnost %2d ($%02X)  skript $%04X–$%04X  předmět $%02X %s na %d,%d'
              % (room, room, start(mem, room), end - 1, obj, name(mem, obj),
                 mem[ROOM_X + room], mem[ROOM_Y + room]))
        for conds, acts in rules:
            print('    %-44s → %s' % (' & '.join(text(mem, c) for c in conds),
                                      ', '.join(text(mem, c) for c in acts)))
    if not args:
        print('%d pravidel' % total)


if __name__ == '__main__':
    main()
