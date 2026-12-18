#!/usr/bin/env python3
"""Panel originálu CPC v simulátoru → `build/cpc/panel/panel.json`.

    ./tools/cpc/tracerooms.py && ./tools/cpc/tracepanel.py

Rutiny se volají po jedné nad stavem hry před kreslením Wallyho (`$341C`,
místnost 1), kód se nezáplatuje – nesené předměty a příznaky se nastaví
zápisem do dat:

- **`$43EB`**: dva nesené předměty (`$29BA`, `$29BB`) – všech 32 × 32
  dvojic; kód `$FA` za jménem přidá `FULL` / `EMPTY` podle příznaku
  (`$51A9` u předmětu 13, `$51AE` u předmětu 8, jinak `$51AA`) – dvojice
  s takovým jménem i s příznakem 1
- **`$30FA`**, **`$30CC`**: tři životy, každý zvlášť
- **`$2319`**: prázdná sklenice mléka
- **mazání**: `$43C6` (panel s předměty), `$41CF` (místnost), `$3142` (vše)
  – nad obrazovkou hry i nad videopamětí celou popsanou `$FF`
- **`$5F55`**: tisk řetězce položeného do volné paměti `$1F40` (znak,
  opakování, posun, změna barvy) se znaky z místností
  (`build/cpc/rooms/reads.json`), s rutinou znaku a rutinou opakování
  (operandy `$5FAE`, `$5F9E`) ve všech čtyřech kombinacích – hra je má vždy
  stejné
- **`$51BD`**: stav nové hry nad pamětí přepsanou `$5A`
- **`$2057`**: barvy

U každého volání celá videopaměť, volání firmwaru a všechno, co program
zapsal jinam. Čtené adresy a tisknuté znaky → `build/cpc/panel/reads.json`.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402

OBJECTS = 32
FIRST, SECOND = 0x29BA, 0x29BB
FLAGS = (0x51A9, 0x51AE, 0x51AA)
NAMES = 0x4386
STRING = 0x1F40        # volná paměť mezi rozbalenou tabulkou a programem


def flagged():
    """Předměty, jejichž jméno končí `$FF $FA`."""
    M = S.L.memory_image()
    out = set()
    for n in range(OBJECTS):
        p = M[NAMES + 2 * n] | M[NAMES + 2 * n + 1] << 8
        while M[p] != 0xFF:
            p += 3 if M[p] in (0xF9, 0xFC, 0xFB) else 2 if M[p] == 0xFE else 1
        if M[p + 1] == 0xFA:
            out.add(n)
    return out


def main():
    rec = S.Recorder(S.at_loop)
    holds = flagged()
    print('jména s FULL / EMPTY: %s' % sorted(holds))
    for first in range(OBJECTS):
        for second in range(OBJECTS):
            pokes = [(FIRST, first), (SECOND, second)]
            rec.case('panel', {'first': first, 'second': second}, pokes, 0x43EB)
            if first in holds or second in holds:
                for flag in FLAGS:
                    rec.case('panel', {'first': first, 'second': second, 'flag': flag},
                             pokes + [(flag, 1)], 0x43EB)
    rec.case('lives', {}, [], 0x30FA)
    for life in (1, 2, 3):
        rec.case('life', {'life': life}, [], 0x30CC, regs={'A': life})
    rec.case('glass', {}, [], 0x2319)
    # mazání nad obrazovkou hry i nad videopamětí celou popsanou
    full = [(a, 0xFF) for a in range(S.SCREEN, S.SCREEN_END)]
    for address in (0x43C6, 0x41CF, 0x3142):
        rec.case('clear', {'address': address}, [], address)
        rec.case('clear', {'address': address}, full, address)
    # tisk `$5F55` s řetězcem ve volné paměti: znak, opakování, posun, barva;
    # znakové rutiny v obou operandech (`$5FAE` znak, `$5F9E` opakování) různé
    chars = sorted({(font, code) for routine, font, code in
                    json.load(open(os.path.join(S.L.BUILD, 'rooms', 'reads.json')))['chars']})
    routines = S.CHAR_ROUTINES
    for i in range(0, len(chars) - 3, max(1, len(chars) // 40)):
        font = chars[i][0]
        codes = [c for f, c in chars if f == font][:3]
        if len(codes) < 3:
            continue
        for k in range(4):
            single, repeat = routines[k & 1], routines[k >> 1]
            text = [codes[0], 0x83, 3, codes[1], 0xFC, 1, 1, codes[2], 0xFE, 0x20, codes[0], 0xFF, 0x00]
            pokes = ([(STRING + n, b) for n, b in enumerate(text)]
                     + [(0x5E79, font & 255), (0x5E7A, font >> 8),
                        (0x5FAE, single & 255), (0x5FAF, single >> 8),
                        (0x5F9E, repeat & 255), (0x5F9F, repeat >> 8)])
            x, y = (i * 3 + k * 9) % 90 + (k & 1), 0x38 + (i * 7 + k * 13) % 0x60
            rec.case('print', {'font': font, 'x': x, 'y': y}, pokes, 0x5F55,
                     regs={'HL': STRING, 'C': 0x88 if k & 2 else 0xA8, 'D': y, 'E': x})
    # stav nové hry: všechno, co nuluje, je předtím `$5A`
    dirty = ([(0x29BA, 0x5A), (0x29BB, 0x5A), (0x4E3C, 0x5A), (0x4E3D, 0x5A)]
             + [(a, 0x5A) for a in range(0x51A7, 0x51BD)]
             + [(a, 0x5A) for a in range(0x24FB, 0x24FB + 93)]
             + [(a, 0x5A) for a in range(0x2457, 0x2457 + 100)])
    rec.case('newgame', {}, dirty, 0x51BD)
    rec.case('colors', {}, [(0x21E9, 0x5A)], 0x2057)
    rec.save('panel')


if __name__ == '__main__':
    main()
