#!/usr/bin/env python3
"""Celá dohraná hra C64 od startu originálu: hledání kláves → `tools/c64/fullgame.json`.

    ./tools/c64/mkfullgame.py [--from KROK]

Obdoba `tools/mkfullgame.py` verze ZX nad simulátorem 6502. Originál běží od
startu `$4B09` bez jediného zápisu do dat a nástroj hledá klávesy, kterými
se hra dohraje: plán řešení (`PLAN` – **tentýž jako na ZX**, skripty obou
verzí jsou tatáž pravidla; jiné jsou jen souřadnice stanovišť výtahu)
a ke každému kroku plánu hledání cesty v místnosti nad **snímky stavu
simulátoru**:

- makrokroky: dva průchody chůze, skok s doběhem (★ skok bere směr z chůze
  v minulém průchodu `$8A7B`, jinak z toho, kam Wally hledí – skok do
  strany je proto dva průchody chůze a pak skok), čekání 4 a 12 průchodů
- A* k bodu z pravidla skriptu (`tools/c64/dumpscripts.py`), cena =
  průchody + 60 za dílek energie; stavy se slučují podle polohy a stavu
  skoku, při hledání s čekáním i podle fáze času a poloh sprajtů nepřátel
  (★ chodci místnosti 8 jdou stejně rychle jako Wally – minout se s nimi
  dá jen vyčkáním na mezeru, a to i déle než jednu periodu fáze)
- šest pokusů po sobě: bez ztráty energie, s čekáním do dvou dílků,
  s jakoukoli ztrátou, totéž s čekáním, s levnou ztrátou, a nakonec se
  ztrátou života; co stojí hlídač východu, se za ztrátu nepočítá
- cestou se nesmí vyměnit předmět a bod dosažený ve skoku platí, jen když
  dopad nic nepokazí
- v místnosti s jídlem, které je na řadě, ho Wally sní, má-li co doplnit

Běh je stejný jako v `tools/c64/tracerules.py` (zpoždění `$4260` se
přeskakuje a přičte se jeho délka, řádek rastru jde stejně), takže nalezené
klávesy dají v záznamu touž hru. Výsledek je vstup
`tools/c64/traceentities.py` (záznam `fullgame`). Po každém kroku plánu
uloží stav do `build/c64/fullgame/` (`--from` od něj pokračuje).
"""
import argparse, heapq, json, os, pickle, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as T                                            # noqa: E402

OUT = os.path.join(HERE, 'fullgame.json')
STATES = os.path.join(S.L.BUILD, 'fullgame')
IMAGE = S.L.memory_image()
KEYS = P.KEYS
WALLY_X, WALLY_Y, ROOM = 0x13, 0x14, 0x1C
FLAG71, FLAG73, LOCK = 0x8A71, 0x8A73, 0x8A86
# příznaky skriptů: výtah, vypínač, pistole, kbelík, kanystr, patro; a místnost
# hlídače východu (★ po odhození stojí Wally tam, kudy už šel – bez ní by
# hledání stav po odhození mělo za známý)
FLAGS = (0x8A70, 0x8A71, 0x8A72, 0x8A73, 0x8A77, 0x8A7A, 0x815E)
# stav Wallyho: směr chůze, skok (směr, pád, krok), kam hledí. Fáze kroku
# `$12` v klíči není – pohyb na ní nezávisí a stavů by bylo osmkrát víc
WALLY = (0x8A7B, 0x8A7C, 0x8A7D, 0x8A7E, 0x45B5)
JUMP = 13                        # průchodů doběhu po skoku
# makrokroky: [(klávesy, průchodů)], doběh
ACTIONS = [([('R', 2)], 0), ([('L', 2)], 0), ([('R', 2), ('RJ', 1)], JUMP), ([('L', 2), ('LJ', 1)], JUMP),
           ([('J', 1)], JUMP), ([('', 4)], 0), ([('', 12)], 0)]
# pokusy po sobě; `price` = cena dílku energie v průchodech
TIERS = [dict(max_loss=0, timed=False, limit=12000), dict(max_loss=2, timed=True, limit=40000),
         dict(max_loss=40, timed=False, limit=20000), dict(max_loss=40, timed=True, limit=40000),
         dict(max_loss=40, timed=False, limit=12000, price=10),
         dict(max_loss=40, timed=False, limit=12000, lose_life=True)]


class Game:
    """Originál v simulátoru: průchod po průchodu, snímky stavu."""

    def __init__(self):
        self.m = S.at_start(track=False)
        self.c = self.m.cpu
        self.mem = self.c.mem
        for a, v in P.MACHINE_STATE:
            self.m.poke(a, v)
        self.keys = []
        self.over = False
        self.delay = P.delay_cycles()
        c = self.c
        while c.pc != T.LOOP:
            c.step()

    def step(self, held):
        """Jeden průchod hlavní smyčky (nebo smyčky vložené hry) – stejně
        jako `tracerules.record`."""
        m, c = self.m, self.c
        self.keys.append(held)
        pressed = {KEYS[k] for k in held}
        m.keys = pressed
        first = True
        step = c.step
        while True:
            pc = c.pc
            if (pc == T.LOOP or pc == T.ARCADE) and not first:
                return
            first = False
            if pc == T.DELAY:
                c.wr(0x0D, c.x)
                c.wr(0x0E, c.y)
                c._nz(c.y)
                lo = c.pull()
                c.pc = ((lo | c.pull() << 8) + 1) & 0xFFFF
                c.cycles += self.delay
                continue
            if pc == T.KEY_WAIT:
                m.keys = set()
            elif pc == T.KEY_SCAN:
                m.keys = {KEYS['J']}
            elif pc == T.KEY_FOUND:
                m.keys = pressed
            elif pc == T.TITLE:
                self.over = True
                return
            step()

    def save(self):
        return (self.m.save(), len(self.keys), self.over)

    def load(self, snap, keys=None):
        self.m.load(snap[0])
        self.over = snap[2]
        if keys is not None:
            self.keys = keys
        else:
            del self.keys[snap[1]:]

    room = property(lambda self: self.mem[ROOM])
    x = property(lambda self: self.mem[WALLY_X])
    y = property(lambda self: self.mem[WALLY_Y])
    lives = property(lambda self: self.mem[T.LIVES])
    glass = property(lambda self: self.mem[T.GLASS])
    pockets = property(lambda self: (self.mem[T.POCKET1], self.mem[T.POCKET2]))

    def place(self):
        mem = self.mem
        return (self.x, self.y, self.lives) + tuple(mem[a] for a in WALLY) + tuple(mem[a] for a in FLAGS)

    def enemies(self):
        """Kde jsou nepřátelé: polohy sprajtů 0–4 po osmi bodech a které jsou vidět."""
        vic = self.m.vic
        return tuple(v >> 3 for v in vic[0:10]) + (vic[0x15] & 0x1F, vic[0x10] & 0x1F)

    def info(self):
        return ('mistnost %2d x %02X y %02X zivotu %d sklenice %02X kapsy %02X %02X pruchodu %d'
                % (self.room, self.x, self.y, self.lives, self.glass, self.mem[T.POCKET1], self.mem[T.POCKET2],
                   len(self.keys)))


def exit_point(room, to):
    """Bod východu z místnosti `room` do místnosti `to` (pravidlo skriptu)."""
    for conds, acts in D.script(IMAGE, room)[0]:
        for name, p in acts:
            if name == 'goto' and p[0] == to:
                for cond, cp in conds:
                    if cond in ('near', 'at'):
                        return cp[0], cp[1]
    raise KeyError((room, to))


def object_place(room):
    """Kde leží předmět místnosti (pravidlo výměny skriptu)."""
    for conds, acts in D.script(IMAGE, room)[0]:
        if any(name.startswith('swap') for name, p in acts):
            for cond, cp in conds:
                if cond == 'at':
                    return cp[0], cp[1]
    raise KeyError(room)


CONTEXT = {}    # hledání, které právě běží – procesy ho dědí
GUARD_INDEX = 0x815F


def spent(g):
    """Energie, kterou hra vzala, bez toho, co stojí hlídač východu: jeho
    pět dílků se obejít nedá (★ hledání by jinak nejdřív prošlo všechny
    stavy bez ztráty a na odhození hlídačem mu nezbyl rozpočet)."""
    return g.glass - 5 * g.mem[GUARD_INDEX]



def evaluate(task):
    """Jeden makrokrok ze snímku stavu (běží v procesu hledání)."""
    snap, action = task
    c = CONTEXT
    g, goal, room, pockets = c['game'], c['goal'], c['room'], c['pockets']
    g.load(snap, [])
    glass0, lives0 = spent(g), g.lives
    parts, tail = ACTIONS[action]
    held_all = [held for held, count in parts for _ in range(count)] + [''] * tail
    done = False
    for held in held_all:
        g.step(held)
        if goal(g):
            done = True
            if g.lives == c['lives'] and spent(g) - c['glass'] > c['max_loss']:
                done = False
            elif c['settle']:
                # doběh skoku: cíl platí, jen když dopad nic nepokazí
                mark, keys = g.save(), list(g.keys)
                for _ in range(14):
                    g.step('')
                if g.over or g.pockets != pockets or g.lives < lives0 or g.room != room:
                    done = False
                    g.load(mark, keys)
            if done:
                return 'done', list(g.keys), g.save(), None, 0
        if g.over or g.room != room:
            break
    if g.over or g.room != room or g.pockets != pockets:
        return 'dead', None, None, None, 0
    if g.lives < lives0 and not c['lose_life']:
        return 'dead', None, None, None, 0
    if g.lives == c['lives'] and spent(g) - c['glass'] > c['max_loss']:
        return 'dead', None, None, None, 0
    loss = max(spent(g) - glass0, 0) if g.lives == lives0 else 40
    return 'state', list(g.keys), g.save(), (g.place(), g.enemies() if c['timed'] else None), loss


def astar(g, target, goal, limit, max_loss, timed, lose_life=False, what='', settle=False, weight=1.3,
          price=60):
    """A* nad makrokroky k bodu `target`, dokud neplatí `goal(g)`.

    Makrokroky jednoho stavu se vyhodnocují naráz v procesech (výsledky se
    berou v pořadí `ACTIONS`, takže hledání dává vždy touž cestu). Najde-li
    cestu, nechá hru v cíli (klávesy v `g.keys`) a vrátí True."""
    from multiprocessing import get_context
    tx, ty = target
    start = g.save()
    base = list(g.keys)
    CONTEXT.update(game=g, goal=goal, room=g.room, pockets=g.pockets, lives=g.lives, glass=spent(g),
                   max_loss=max_loss, lose_life=lose_life, settle=settle, timed=timed)

    def h(snap):
        mem = snap[0][0]
        dx = max(abs(mem[WALLY_X] - tx) - 6, 0)
        dy = abs(mem[WALLY_Y] - ty)
        return (dx / 2 + max(dy - 16, 0) / 4) * weight

    actions = [n for n, (parts, tail) in enumerate(ACTIONS) if timed or parts[0][0]]
    phase = (lambda t: (t >> 3) & 7) if timed else (lambda t: 0)
    seen = {((g.place(), g.enemies() if timed else None), 0)}
    heap = [(h(start), 0, 0, start, [])]
    n = 0
    t0 = time.time()
    found = None
    with get_context('fork').Pool(min(6, len(actions))) as pool:
        while heap and n < limit and found is None:
            _, cost, _, snap, path = heapq.heappop(heap)
            for status, added, after, place, loss in pool.map(evaluate, [(snap, action) for action in actions]):
                n += 1
                if status == 'done':
                    found = (after, base + path + added)
                    break
                if status == 'dead':
                    continue
                k = (place, phase(len(path) + len(added)))
                if k in seen:
                    continue
                seen.add(k)
                c = cost + len(added) + price * loss
                heapq.heappush(heap, (c + h(after), c, n, after, path + added))
    if found:
        g.load(found[0], found[1])
        print('%-26s %5d rozvoju %6.1f s; %s' % (what, n, time.time() - t0, g.info()), flush=True)
        return True
    g.load(start, base)
    return False


def tiers(g, target, goal, what, settle=False):
    for n, tier in enumerate(TIERS):
        if astar(g, target, goal, what='%s [%d]' % (what, n), settle=settle, **tier):
            return True
    print('%-26s NENALEZENO; %s' % (what, g.info()), flush=True)
    return False


def food(g):
    """Jídlo, které je na řadě, je v téhle místnosti a je co doplnit."""
    n = g.mem[T.FOOD_INDEX]
    if g.mem[0x8789 + n] != g.room:
        n += 7
    if g.mem[0x8789 + n] == g.room and g.glass >= 10:
        glass, lives = g.glass, g.lives
        astar(g, (g.mem[0x8797 + n], 0x98), lambda g: g.glass < glass and g.lives == lives,
              what='%d: jidlo' % g.room, max_loss=4, timed=False, limit=2500)


def do(g, step):
    kind = step[0]
    if kind == 'exit':
        to = step[1]
        return tiers(g, exit_point(g.room, to), lambda g: g.room == to, '%d -> %d' % (g.room, to))
    if kind in ('take', 'swap'):
        room = g.room
        place = object_place(room)
        if kind == 'take':
            obj = step[1]
            return tiers(g, place, lambda g: obj in g.pockets, '%d: predmet %02X' % (room, obj))
        want = (step[1], step[2])
        return tiers(g, place, lambda g: g.pockets == want, '%d: kapsy %02X %02X' % ((room,) + want))
    _, x, y, goal, what, settle = step
    return tiers(g, (x, y), goal, '%d: %s' % (g.room, what), settle=settle)


def exits(*rooms):
    return [('exit', room) for room in rooms]


def take(obj):
    return [('take', obj)]


def point(x, y, goal, what, settle=True):
    return [('point', x, y, goal, what, settle)]


def flag(address):
    return lambda g: g.mem[address] != 0


def floor(x, n):
    """Stanoviště výtahu místnosti 8: `($8A7A) = n`."""
    return point(x, 0x88, lambda g: g.mem[0x8A7A] == n, 'patro %d' % n)


def swap(first, second):
    """Výměna u předmětu místnosti, po které jsou kapsy právě (první, druhá)."""
    return [('swap', first, second)]


COIN = point(0x78, 0x88, flag(0x8A70), 'mince')
PUMP = point(0x36, 0x98, flag(0x8A77), 'pumpa')
ROCKET = point(0xC2, 0x98, lambda g: g.room == 0x19, 'raketa', settle=False)
ROCKET_BACK = point(0x12, 0x88, lambda g: g.room == 7, 'raketa zpet', settle=False)

# ★ Co plán musí dodržet (pravidla originálu, `tools/c64/dumpscripts.py` –
# tatáž jako na ZX):
#   - výměna bere předmět místnosti do první kapsy, první kapsu posune do
#     druhé a druhou odloží – předmět tedy přežije jen jednu další výměnu;
#     výměny za určitý předmět (průkazka → kniha …) kapsy neposouvají
#   - místnost 6 (mucholapky) se nedá přejít, dokud nejsou zalité a kbelík
#     není nesený nebo u nich; do místnosti 7 se do té doby jde jen výtahem
#   - z místnosti 16 se bez ovladače pásu k výtahu nedojde
#   - oheň v místnosti 28 pustí jen s hasicím přístrojem, padající sprajty
#     místnosti 15 jen s helmou, Měsíc jen s nabitou pistolí nesenou nebo
#     ležící tam
#   - mince do výtahu platí čtyři jízdy a další jde koupit až po poslední
#     (proto jedna jízda naprázdno do místnosti 15 a zpět)
PLAN = (
    # libra → penny, s penny pro kladivo
    exits(3) + take(0x05) + exits(1, 5, 10, 13, 16, 17, 18) + take(0x14)
    + exits(17, 16, 13, 10, 5, 12) + take(0x0E)
    # mince, ve výtahu kladivo → hasicí přístroj; do třetího patra (hlídač
    # poprvé odhodí), oknem přes oheň k balonu pro čtvercový klíč
    + exits(5, 1, 2, 4) + COIN + exits(9, 14, 15, 8) + take(0x0A)
    + floor(0x4D, 3) + exits(22, 23, 24, 28, 0) + take(0x02)
    # ★ východ místnosti 0 do 17 je pod podlahou a dojít se k němu nedá: ven
    # vede jen časovač balonu `$8A85` – po 200 průchodech zpět do místnosti
    # 28 a stojí to život. Se čtvercovým klíčem přes místnost 21 pro pistoli
    + point(0x3C, 0x88, lambda g: g.room == 28, 'balon zpet', settle=False)
    + exits(21, 20, 19, 18, 17, 16, 13, 10, 11) + take(0x0D)
    # jízda naprázdno, výtahem pro trojúhelníkový klíč a s ním a s pistolí
    # k baterii: tři výměny u baterie pistoli nabijí a baterii vrátí
    + exits(10, 13, 14, 15, 8) + floor(0x72, 1) + exits(15, 8) + floor(0x95, 0) + exits(7) + take(0x09)
    + exits(8) + floor(0x4D, 3) + exits(22, 26, 27)
    + swap(0x1D, 0x09) + swap(0x0D, 0x1D) + swap(0x09, 0x0D)
    # pistole počká v místnosti 4; druhá mince
    + exits(4) + swap(0x06, 0x09) + COIN
    # průkazka → kniha, vypínač balonu místnosti 9
    + exits(9, 14, 13, 10) + take(0x0C) + exits(13, 16, 17) + take(0x13)
    + exits(18) + point(0x78, 0x60, flag(FLAG71), 'vypinac')
    # řidičák → klíčky, zábradlím k helmě, s helmou a knihou nůžky
    + exits(17, 16, 13, 14, 15, 8) + floor(0x4D, 3) + exits(22) + take(0x18) + exits(23, 24) + take(0x1A)
    + exits(23, 22, 8) + floor(0xB5, 2) + exits(16)
    # ★ k helmě vede jen jízda po zábradlí: skončí na truhle (`$99`, `$78`),
    # kam se ze schodů ani z podlahy doskočit nedá – obyčejný východ z místnosti
    # 16 do 13 (na schody) proto za cíl neplatí
    + point(0xC0, 0x88, lambda g: g.room == 13 and g.x >= 0x80, 'zabradli', settle=False) + take(0x0F)
    + exits(14, 15) + take(0x11)
    # balon místnosti 9 a klíč od bedny, magnet
    + exits(14, 13, 10, 5, 1, 2, 4, 9) + take(0x0B) + exits(14, 13, 10, 5, 1, 2) + take(0x04)
    # kbelík a voda z koupelny; v místnosti 4 pistole zpět (magnet tam počká)
    + exits(1, 5, 10, 13, 14) + take(0x10) + exits(13, 16, 17, 18, 19) + point(0x58, 0x98, flag(FLAG73), 'voda')
    + exits(18, 17, 16, 13, 10, 5, 1, 2, 4) + swap(0x0D, 0x10)
    # kanystr (kbelík zůstane u mucholapek), pumpa, raketa
    + exits(9, 14, 13, 10, 5, 1, 3, 6) + take(0x08) + exits(7, 8) + floor(0x4D, 3) + exits(22, 26) + PUMP
    + exits(22, 8) + floor(0x95, 0) + exits(7) + ROCKET
    # Měsíc poprvé: pistole tam zůstane, zpět s krystalem
    + swap(0x1B, 0x08) + ROCKET_BACK
    # třetí mince a magnet v místnosti 4 (dvě výměny: kanystr musí být
    # v první kapse), pumpa, raketa
    + exits(6, 3, 2, 4) + COIN + swap(0x04, 0x1B) + swap(0x08, 0x04)
    + exits(9, 14, 15, 8) + floor(0x4D, 3) + exits(22, 26) + PUMP + exits(22, 8) + floor(0x95, 0) + exits(7) + ROCKET
    # Měsíc podruhé: zámek, klíč od hodin, zpět
    + exits(29) + point(0x40, 0x88, lambda g: g.mem[LOCK] == 0xFF, 'magnet') + take(0x1F) + exits(25) + ROCKET_BACK
    # výtahem a přes pás do ložnice k budíku
    + exits(8) + floor(0xB5, 2) + exits(16, 17, 18, 19, 20)
    + point(0x8A, 0x98, lambda g: g.over, 'zaver', settle=False))




def run(first):
    g = Game()
    os.makedirs(STATES, exist_ok=True)
    state = lambda n: os.path.join(STATES, 'step%03d.pkl' % n)
    if first:
        snap, keys = pickle.load(open(state(first), 'rb'))
        g.load(snap, keys)
    for n in range(first, len(PLAN)):
        pickle.dump((g.save(), g.keys), open(state(n), 'wb'))
        food(g)
        if not do(g, PLAN[n]):
            print('konec na kroku %d' % n)
            return None
    return g


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--from', dest='first', type=int, default=0)
    args = ap.parse_args()
    g = run(args.first)
    if g is None or not g.over:
        sys.exit(1)
    keys = []
    for held in g.keys:
        if keys and keys[-1][1] == held:
            keys[-1][0] += 1
        else:
            keys.append([1, held])
    json.dump({'passes': len(g.keys), 'keys': keys}, open(OUT, 'w'))
    print('%d pruchodu -> tools/c64/fullgame.json; %s' % (len(g.keys), g.info()))


if __name__ == '__main__':
    main()
