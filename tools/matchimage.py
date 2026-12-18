#!/usr/bin/env python3
"""Obraz paměti z kazety bez pulzů a bez CPU proti simulovanému nahrání
a proti druhému svědkovi programu.

    ./tools/matchimage.py

Akceptace M0 (`MILNIKY.md`). Kontroly, které musí dát **nulu**:

1. `pyjlib.memory_image(stage='loaded')` (oba turbo bloky na adresách ze
   zavaděče, zavaděč přesunutý na `$8016`) proti simulovanému nahrání pulz
   po pulzu kódem ROM a zavaděče (`build/pyjamarama-loaded.z80`,
   tools/mksnapshot.sh) na vstupu `$FC89` – videopaměť + bajt součtu
   `$4000`–`$5B00`, zavaděč `$8016`–`$80FC`, program `$8200`–`$FC9F`.
2. `pyjlib.memory_image(stage='start')` (rozpletení obou vrstev výpočtem)
   proti simulaci dovedené na start programu `$8200`
   (`build/pyjamarama.z80`) – rozpletení tam provedl simulovaný procesor
   včetně registru R. Tytéž tři oblasti.
3. **Druhý svědek**: kazeta Trade Copy (jiný převod téže kazety) – obraz
   bez pulzů proti obrazu předlohy, a její simulované nahrání
   (`build/trade.z80`, `tools/mksnapshot.sh <kazeta> trade`) proti obrazu
   předlohy. Tytéž tři oblasti.

A porovnání, která nulu dát nemůžou – **jiná sestavení programu**; jen se
vypíše, jak se liší, do kontrol se nepočítají:

4. snapshot vložený v nahrávce RZX (`sources/rzx/pyjama.rzx`),
5. italské vydání Jackson (`Pyjamarama (Italian).tzx`).
"""
import collections, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjlib as L   # noqa: E402

TRADE = os.path.join(L.BUILD, 'trade.z80')
TRADE_LOADED = os.path.join(L.BUILD, 'trade-loaded.z80')


def diff(a, b, lo, hi):
    """Adresy z `lo`..`hi`-1, kde se 64K obrazy liší."""
    return [x for x in range(lo, hi) if a[x] != b[x]]


def spans(addrs, gap=1):
    out = []
    for a in addrs:
        if out and a - out[-1][1] <= gap:
            out[-1][1] = a
        else:
            out.append([a, a])
    return out


def shifts(a, b, lo, hi, lo_b=0x8000):
    """Kolik šestnáctic bajtů z `a` se najde v `b` a s jakým posunem."""
    c = collections.Counter()
    for x in range(lo, hi - 16, 16):
        k = b.find(a[x:x + 16], lo_b)
        if k >= 0:
            c[k - x] += 1
    return c


def main():
    checks = fails = 0

    def report(name, a, b, areas):
        nonlocal checks, fails
        for what, lo, hi in areas:
            d = diff(a, b, lo, hi)
            checks += hi - lo
            fails += len(d)
            print('%-58s %-22s %6d kontrol, %d rozdilu'
                  % (name, '%s $%04X-$%04X' % (what, lo, hi - 1), hi - lo, len(d)))
            for s, e in spans(d)[:12]:
                print('    $%04X-$%04X' % (s, e))

    for p in (L.SNAPSHOT, L.SNAPSHOT_LOADED):
        if not os.path.exists(p):
            sys.exit('chybi %s - spust tools/mksnapshot.sh' % p)
    y = L.layout()
    ld = y['loader']
    assert (y['code'], y['codeEnd'], y['entryLoaded'], y['start']) == \
        (L.CODE, L.CODE_END, L.ENTRY_LOADED, L.ENTRY), 'konstanty pyjlib nesedi s kazetou'
    areas = [('videopamet', 0x4000, 0x4000 + ld['screen']['length']),
             ('zavadec', ld['address'], ld['address'] + ld['size']),
             ('program', L.CODE, L.CODE_END)]

    loaded = L.memory_image(stage='loaded')
    start = L.memory_image(stage='start')
    for path, pc in ((L.SNAPSHOT_LOADED, L.ENTRY_LOADED), (L.SNAPSHOT, L.ENTRY)):
        if L.snapshot_info(path).pc != pc:
            sys.exit('%s neni na $%04X' % (path, pc))
    report('1. bez pulzu x simulovane nahrani, vstup $%04X' % L.ENTRY_LOADED,
           loaded, L.memory64(L.SNAPSHOT_LOADED), areas)
    report('2. rozpleteni vypoctem x simulovany procesor, start $%04X' % L.ENTRY,
           start, L.memory64(L.SNAPSHOT), areas)

    if os.path.exists(L.TAPE_TRADE):
        report('3. Trade Copy bez pulzu x predloha, zamichane',
               L.memory_image(L.TAPE_TRADE, 'loaded'), loaded, areas)
        report('3. Trade Copy bez pulzu x predloha, rozpletene',
               L.memory_image(L.TAPE_TRADE, 'start'), start, areas)
        if os.path.exists(TRADE) and os.path.exists(TRADE_LOADED):
            report('3. Trade Copy simulovane nahrani x predloha, zamichane',
                   L.memory64(TRADE_LOADED), loaded, areas)
            report('3. Trade Copy simulovane nahrani x predloha, rozpletene',
                   L.memory64(TRADE), start, areas)
        else:
            print('3. chybi %s – tools/mksnapshot.sh "%s" trade' % (TRADE, L.TAPE_TRADE))
    else:
        print('3. chybi %s' % L.TAPE_TRADE)

    def other(name, img, hi):
        d = diff(img, start, L.CODE, L.CODE_END)
        sh = shifts(start, img, L.CODE, L.CODE_END)
        n = (L.CODE_END - L.CODE) // 16
        print('\n%s (nepocita se): na stejnych adresach jinak %d B z %d'
              % (name, len(d), L.CODE_END - L.CODE))
        print('   sestnactice predlohy nalezene jinde: %d z %d; posuny: %s'
              % (sum(sh.values()), n, ', '.join('%+d B ×%d' % kv for kv in sh.most_common(6))))
        print('   program konci na $%04X (predloha $%04X)' % (hi - 1, L.CODE_END - 1))

    if os.path.exists(L.RZX):
        ext, data = L.rzx_snapshot()
        ram, info = L.snapshot_from_bytes(data, ext)
        img = L.rom48() + ram
        # konec programu = poslední nenulový bajt pod zásobníkem
        hi = max(a for a in range(0x8200, info.sp - 0x100) if img[a]) + 1
        other('4. JINE SESTAVENI: snapshot nahravky RZX (PC $%04X, SP $%04X)' % (info.pc, info.sp),
              img, hi)
    if os.path.exists(L.TAPE_ITALIAN):
        yi = L.layout(L.TAPE_ITALIAN)
        other('5. JINE SESTAVENI: italske vydani Jackson (vstup $%04X, start $%04X)'
              % (yi['entryLoaded'], yi['start']), L.memory_image(L.TAPE_ITALIAN), yi['codeEnd'])

    print('\nmatchimage: %d kontrol, %d rozdilu' % (checks, fails))
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
