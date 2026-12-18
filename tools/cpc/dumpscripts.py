#!/usr/bin/env python3
"""Skripty místností originálu CPC čitelně: podmínky a akce interpretu `$2BF7`.

Skript místnosti = řada pravidel `podmínky $FD akce $FE`, konec `$FF` –
tentýž tvar jako ve verzi ZX (`tools/dumpscripts.py`, interpret `$8C08`).
Podmínka, která neplatí, přeskočí na bajt za nejbližším `$FE`. Počty
parametrů jsou z rozboru rutin tabulek `$2101` (10 podmínek) a `$2115`
(21 akcí) – `sources/docs/cpc/disasm_notes.md`.

    ./tools/cpc/dumpscripts.py            # všech 30 místností
    ./tools/cpc/dumpscripts.py 16         # jedna místnost
    ./tools/cpc/dumpscripts.py --zx       # porovnání s pravidly verze ZX
"""
import os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402

SCRIPTS = 0x221D                # 30 ukazatelů na skripty
OBJECTS = 0x24FB                # předmět místnosti: x, y, číslo
CONDITION_TABLE, ACTION_TABLE = 0x2101, 0x2115
ROOMS = 30

# jméno, počet parametrů, adresa rutiny
CONDITIONS = (
    ('near', 2, 0x2979),         # 0: Wally u bodu x,y (široké okno)
    ('at', 2, 0x2996),           # 1: Wally na bodu x,y (úzké okno), jen když ($51AD) = 0
    ('carrying', 1, 0x29BC),     # 2: nese předmět n
    ('flagAE', 0, 0x29CD),       # 3: ($51AE) ≠ 0
    ('countA7', 0, 0x2B52),      # 4: ($51A7) ≠ 0
    ('stateB1', 1, 0x2B73),      # 5: ($51B1) = n
    ('nocountA7', 0, 0x2B61),    # 6: ($51A7) = 0
    ('noflagA8', 0, 0x2B5C),     # 7: ($51A8) = 0
    ('guard', 0, 0x4023),        # 8: s ručníkem ($15) platí vždy; jinak platí jen mimo místnost ($4018)
    ('flagD7', 0, 0x29D8),       # 9: ($29D7) ≠ 0 – ★ jen CPC (místnost 13); nic ho nenastavuje
)
ACTIONS = (
    ('swapNamed', 1, 0x29E2),    # 0: nesený předmět n ↔ předmět místnosti
    ('swap', 0, 0x2A2E),         # 1: předmět místnosti → kapsa 1, kapsa 1 → 2, kapsa 2 → místnost
    ('goto', 3, 0x2A9B),         # 2: místnost n, x, y
    ('setAA', 0, 0x2ABB), ('setA9', 0, 0x2AD6), ('clearA9', 0, 0x2AEA), ('clearAA', 0, 0x2ACF),
    ('setAE', 0, 0x2AF1), ('clearAE', 0, 0x2B05),
    ('countA7=4', 0, 0x2B1D),    # 9: a tvary `$70`, `$71` na ($4E, $88)
    ('stateB1=', 1, 0x2B6B),     # 10
    ('decA7', 0, 0x2B48),        # 11
    ('highlight', 1, 0x21EA),    # 12: čtyři znaky řádku $60, jeden z nich jinou barvou
    ('magnet', 0, 0x46FD),       # 13: ($4669) = $FF; ★ skript tím končí (RET)
    ('setA8', 0, 0x2B13),        # 14: a tvary `$70`, `$71` na ($4A, $65)
    ('clearA8', 0, 0x2B0C),      # 15
    ('scrollA', 0, 0x2B80), ('scrollB', 0, 0x2B9C),   # 16, 17: svislý posun pruhu obrazu (raketa)
    ('ride', 0, 0x4D38),         # 18: Wally se veze do místnosti $0D
    ('arcade', 0, 0x5616),       # 19: vložená hra
    ('finale', 0, 0x3DA6),       # 20
)
# stejná pravidla ve verzi ZX se jmenují podle adres ZX
ZX_NAMES = {'flagAE': 'flag169', 'countA7': 'count162', 'stateB1': 'state16C',
            'nocountA7': 'nocount162', 'noflagA8': 'noflag163', 'setAA': 'set165',
            'setA9': 'set164', 'clearA9': 'clear164', 'clearAA': 'clear165', 'setAE': 'set169',
            'clearAE': 'clear169', 'countA7=4': 'count162=4', 'stateB1=': 'state16C=',
            'decA7': 'dec162', 'setA8': 'set163', 'clearA8': 'clear163',
            'scrollA': 'scrollColumn22', 'scrollB': 'scrollColumn0'}


def word(mem, a):
    return mem[a] | mem[a + 1] << 8


def check_tables(mem):
    """Adresy rutin v tabulkách skoků programu proti těm tady."""
    for i, (nm, n, a) in enumerate(CONDITIONS):
        assert word(mem, CONDITION_TABLE + 2 * i) == a, nm
    for i, (nm, n, a) in enumerate(ACTIONS):
        assert word(mem, ACTION_TABLE + 2 * i) == a, nm


def start(mem, room):
    return word(mem, SCRIPTS + 2 * room)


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


def text(item):
    nm, p = item
    return '%s(%s)' % (nm, ','.join('$%02X' % v for v in p)) if p else nm


def compare_zx(mem):
    """Pravidla CPC proti pravidlům ZX: stejné podmínky a akce, parametry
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
        print('místnost %2d: pravidla se liší (CPC %d, ZX %d)' % (room, len(mine), len(theirs)))
        for i in range(max(len(a), len(b))):
            x = a[i] if i < len(a) else None
            y = b[i] if i < len(b) else None
            if x != y:
                print('    CPC %s' % (x,))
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
        o = OBJECTS + 3 * room
        rules, end = script(mem, room)
        total += len(rules)
        print('místnost %2d ($%02X)  skript $%04X–$%04X  předmět $%02X na $%02X,$%02X'
              % (room, room, start(mem, room), end - 1, mem[o + 2], mem[o], mem[o + 1]))
        for conds, acts in rules:
            print('    %-44s → %s' % (' & '.join(text(c) for c in conds),
                                      ', '.join(text(c) for c in acts)))
    if not args:
        print('%d pravidel' % total)


if __name__ == '__main__':
    main()
