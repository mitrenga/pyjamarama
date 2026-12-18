#!/usr/bin/env python3
"""Celá dohraná hra od startu originálu: hledání kláves → `tools/fullgame.json`.

    ./tools/mkfullgame.py [--from KROK]

Originál běží v simulátoru od startu `$B301` bez jediného zápisu do dat
a nástroj hledá klávesy, kterými se hra dohraje: plán řešení (`PLAN` –
předměty a východy v pořadí, ve kterém hádanky jdou, s pravidly, která
pořadí vynucují) a ke každému kroku plánu hledání cesty v místnosti nad
**snímky stavu simulátoru**:

- makrokroky: dva průchody chůze, skok (i do stran) s doběhem, čekání
- A* k bodu z pravidla skriptu (`tools/dumpscripts.py`), cena = průchody
  + 60 za dílek energie; stavy se slučují podle polohy a směru, při hledání
  s čekáním i podle fáze času (nepřátelé se míjejí čekáním)
- pět pokusů po sobě: bez ztráty energie, s čekáním do dvou dílků,
  s jakoukoli ztrátou (hlídač východu a některé místnosti jinak nejdou),
  totéž s čekáním, a nakonec se ztrátou života
- cestou se nesmí vyměnit předmět (průchod přes předmět místnosti ho
  vymění) a bod dosažený ve skoku platí, jen když dopad nic nepokazí
- v místnosti s jídlem, které je na řadě, ho Wally sní, má-li co doplnit

Běh je stejný jako v `tools/tracerules.py` (zpoždění `$AC3C` se přeskakuje,
registr R jde stejně), takže nalezené klávesy dají v záznamu touž hru.
Výsledek je vstup `tools/traceentities.py` (záznam `fullgame`). Hledání trvá
desítky minut; po každém kroku plánu uloží stav do `build/fullgame/`
(`--from` od něj pokračuje).
"""
import argparse, heapq, json, os, pickle, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
from skoolkit.simulator import Simulator                          # noqa: E402
from skoolkit.simutils import PC, SP                              # noqa: E402

OUT = os.path.join(HERE, 'fullgame.json')
STATES = os.path.join(S.L.BUILD, 'fullgame')
START, LOOP, ARCADE, TITLE, DELAY = 0xB301, 0xB33F, 0xF491, 0xB2C5, 0xAC3C
KEY_WAIT, KEY_PRESS, KEY_DONE = 0xB1A3, 0xB1AC, 0xB1B5
IMAGE = S.L.memory_image()
ACTIONS = [('R', 2), ('L', 2), ('RJ', 1), ('LJ', 1), ('J', 1), ('', 4)]
TIERS = [dict(max_loss=0, timed=False, limit=2500), dict(max_loss=2, timed=True, limit=12000),
         dict(max_loss=40, timed=False, limit=6000), dict(max_loss=40, timed=True, limit=24000),
         dict(max_loss=40, timed=False, limit=12000, lose_life=True)]


class Game:
    """Originál v simulátoru: průchod po průchodu, snímky stavu."""

    def __init__(self):
        self.mem = bytearray(IMAGE)
        self.sim = Simulator(self.mem, {'PC': START, 'SP': S.STACK_TOP})
        self.ports = P.Ports()
        self.sim.set_tracer(self.ports)
        self.r = self.sim.registers
        self.keys = []
        self.over = False
        self._run(lambda pc: pc == LOOP)

    def _run(self, stop, held=''):
        r, mem, step, ports = self.r, self.mem, self.sim.run, self.ports
        first = True
        while True:
            pc = r[PC]
            if stop(pc) and not first:
                return
            first = False
            if pc == DELAY:
                sp = r[SP]
                r[PC] = mem[sp] | mem[sp + 1] << 8
                r[SP] = (sp + 2) & 0xFFFF
                continue
            if pc == KEY_WAIT:
                ports.keys = ''
            elif pc == KEY_PRESS:
                ports.keys = 'J'
            elif pc == KEY_DONE:
                ports.keys = held
            elif pc == TITLE:
                self.over = True
                return
            step()

    def step(self, held):
        """Jeden průchod hlavní smyčky (nebo smyčky vložené hry)."""
        self.ports.keys = held
        self.keys.append(held)
        self._run(lambda pc: pc == LOOP or pc == ARCADE, held)

    def save(self):
        return (bytes(self.mem), list(self.r), len(self.keys), self.over)

    def load(self, snap, keys=None):
        self.mem[:] = snap[0]
        self.r[:] = snap[1]
        self.over = snap[3]
        if keys is not None:
            self.keys = keys
        else:
            del self.keys[snap[2]:]

    room = property(lambda self: self.mem[0xE538])
    x = property(lambda self: self.mem[0xAB7A])
    y = property(lambda self: self.mem[0xAB7B])
    lives = property(lambda self: self.mem[0xAB55])
    glass = property(lambda self: self.mem[0xF16A])
    pockets = property(lambda self: (self.mem[0x89D0], self.mem[0x89D1]))

    def info(self):
        return ('mistnost %2d x %02X y %02X zivotu %d sklenice %02X kapsy %02X %02X pruchodu %d'
                % (self.room, self.x, self.y, self.lives, self.glass, self.mem[0x89D0], self.mem[0x89D1],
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


def flags(g):
    # příznaky skriptů: výtah, vypínač, pistole, kbelík, kanystr, patro
    m = g.mem
    return (m[0xF162], m[0xF163], m[0xF164], m[0xF165], m[0xF169], m[0xF16C])


CONTEXT = {}    # hledání, které právě běží – procesy ho dědí


def evaluate(task):
    """Jeden makrokrok ze snímku stavu (běží v procesu hledání)."""
    snap, held, count = task
    c = CONTEXT
    g, goal, room, pockets = c['game'], c['goal'], c['room'], c['pockets']
    g.load(snap, [])
    glass0, lives0 = g.glass, g.lives
    done = False
    for i in range(count + (13 if 'J' in held else 0)):
        g.step(held if i < count else '')
        if goal(g):
            done = True
            if g.lives == c['lives'] and g.glass - c['glass'] > c['max_loss']:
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
    if g.lives == c['lives'] and g.glass - c['glass'] > c['max_loss']:
        return 'dead', None, None, None, 0
    place = (g.x, g.y, g.mem[0xF16F] >> 4, g.lives, g.mem[0xBF52], flags(g))
    loss = (g.glass - glass0) if g.lives == lives0 else 40
    return 'state', list(g.keys), g.save(), place, loss


def astar(g, target, goal, limit, max_loss, timed, lose_life=False, what='', settle=False, weight=1.3):
    """A* nad makrokroky k bodu `target`, dokud neplatí `goal(g)`.

    Makrokroky jednoho stavu se vyhodnocují naráz v procesech (výsledky se
    berou v pořadí `ACTIONS`, takže hledání dává vždy touž cestu). Najde-li
    cestu, nechá hru v cíli (klávesy v `g.keys`) a vrátí True."""
    from multiprocessing import get_context
    tx, ty = target
    start = g.save()
    base = list(g.keys)
    CONTEXT.update(game=g, goal=goal, room=g.room, pockets=g.pockets, lives=g.lives, glass=g.glass,
                   max_loss=max_loss, lose_life=lose_life, settle=settle)

    def h(snap):
        mem = snap[0]
        dx = max(abs(mem[0xAB7A] - tx) - 6, 0)
        dy = abs(mem[0xAB7B] - ty)
        return (dx / 2 + max(dy - 16, 0) / 4) * weight

    actions = [a for a in ACTIONS if timed or a[0]]
    phase = (lambda t: (t >> 3) & 7) if timed else (lambda t: 0)
    seen = {((g.x, g.y, g.mem[0xF16F] >> 4, g.lives, g.mem[0xBF52], flags(g)), 0)}
    heap = [(h(start), 0, 0, start, [])]
    n = 0
    t0 = time.time()
    found = None
    with get_context('fork').Pool(min(6, len(actions))) as pool:
        while heap and n < limit and found is None:
            _, cost, _, snap, path = heapq.heappop(heap)
            for status, added, after, place, loss in pool.map(evaluate, [(snap, held, count) for held, count in actions]):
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
                c = cost + len(added) + 60 * loss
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
    p = g.mem[0xEE78] | g.mem[0xEE79] << 8
    if g.mem[p] == g.room and g.glass >= 10:
        glass, lives = g.glass, g.lives
        astar(g, (g.mem[p + 1], 0x98), lambda g: g.glass < glass and g.lives == lives,
              what='%d: jidlo' % g.room, max_loss=4, timed=False, limit=2500)


def do(g, step):
    kind = step[0]
    if kind == 'exit':
        to = step[1]
        return tiers(g, exit_point(g.room, to), lambda g: g.room == to, '%d -> %d' % (g.room, to))
    if kind in ('take', 'swap'):
        room = g.room
        place = g.mem[0x8535 + 3 * room], g.mem[0x8536 + 3 * room]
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
    """Stanoviště výtahu místnosti 8: `($F16C) = n`."""
    return point(x, 0x88, lambda g: g.mem[0xF16C] == n, 'patro %d' % n)


def swap(first, second):
    """Výměna u předmětu místnosti, po které jsou kapsy právě (první, druhá)."""
    return [('swap', first, second)]


COIN = point(0x78, 0x88, flag(0xF162), 'mince')
PUMP = point(0x36, 0x98, flag(0xF169), 'pumpa')
ROCKET = point(0xC2, 0x98, lambda g: g.room == 0x19, 'raketa', settle=False)
ROCKET_BACK = point(0x12, 0x88, lambda g: g.room == 7, 'raketa zpet', settle=False)

# ★ Co plán musí dodržet (pravidla originálu, `tools/dumpscripts.py`):
#   - výměna bere předmět místnosti do první kapsy, první kapsu posune do
#     druhé a druhou odloží – předmět tedy přežije jen jednu další výměnu;
#     výměny za určitý předmět (průkazka → kniha …) kapsy neposouvají
#   - místnost 6 (mucholapky) se nedá přejít, dokud nejsou zalité a kbelík
#     není nesený nebo u nich; do místnosti 7 se do té doby jde jen výtahem
#   - z místnosti 16 se bez ovladače pásu k výtahu nedojde
#   - oheň v místnosti 28 pustí jen s hasicím přístrojem, písty v místnosti
#     15 jen s helmou, Měsíc jen s nabitou pistolí nesenou nebo ležící tam
#   - mince do výtahu platí čtyři jízdy a další jde koupit až po poslední
#     (proto jedna jízda naprázdno do místnosti 15 a zpět)
PLAN = (
    # libra → penny, s penny pro kladivo
    exits(3) + take(0x05) + exits(1, 5, 10, 13, 16, 17, 18) + take(0x14)
    + exits(17, 16, 13, 10, 5, 12) + take(0x0E)
    # mince, ve výtahu kladivo → hasicí přístroj; do třetího patra (hlídač
    # poprvé odhodí), oknem přes oheň k balonu pro čtvercový klíč
    + exits(5, 1, 2, 4) + COIN + exits(9, 14, 15, 8) + take(0x0A)
    + floor(0x3D, 3) + exits(22, 23, 24, 28, 0) + take(0x02)
    # ★ východ místnosti 0 do 17 je pod podlahou a dojít se k němu nedá: ven
    # vede jen časovač balonu `$E9B5` – po 200 průchodech zpět do místnosti
    # 28 a stojí to život. Se čtvercovým klíčem přes místnost 21 pro pistoli
    + point(0x3C, 0x88, lambda g: g.room == 28, 'balon zpet', settle=False)
    + exits(21, 20, 19, 18, 17, 16, 13, 10, 11) + take(0x0D)
    # jízda naprázdno, výtahem pro trojúhelníkový klíč a s ním a s pistolí
    # k baterii: tři výměny u baterie pistoli nabijí a baterii vrátí
    + exits(10, 13, 14, 15, 8) + floor(0x6D, 1) + exits(15, 8) + floor(0x9D, 0) + exits(7) + take(0x09)
    + exits(8) + floor(0x3D, 3) + exits(22, 26, 27)
    + swap(0x1D, 0x09) + swap(0x0D, 0x1D) + swap(0x09, 0x0D)
    # pistole počká v místnosti 4; druhá mince
    + exits(4) + swap(0x06, 0x09) + COIN
    # průkazka → kniha, vypínač balonu místnosti 9
    + exits(9, 14, 13, 10) + take(0x0C) + exits(13, 16, 17) + take(0x13)
    + exits(18) + point(0x78, 0x60, flag(0xF163), 'vypinac')
    # řidičák → klíčky, zábradlím k helmě, s helmou a knihou nůžky
    + exits(17, 16, 13, 14, 15, 8) + floor(0x3D, 3) + exits(22) + take(0x18) + exits(23, 24) + take(0x1A)
    + exits(23, 22, 8) + floor(0xCD, 2) + exits(16)
    + point(0xC0, 0x88, lambda g: g.room == 13, 'zabradli', settle=False) + take(0x0F)
    + exits(14, 15) + take(0x11)
    # balon místnosti 9 a klíč od bedny, magnet
    + exits(14, 13, 10, 5, 1, 2, 4, 9) + take(0x0B) + exits(14, 13, 10, 5, 1, 2) + take(0x04)
    # kbelík a voda z koupelny; v místnosti 4 pistole zpět (magnet tam počká)
    + exits(1, 5, 10, 13, 14) + take(0x10) + exits(13, 16, 17, 18, 19) + point(0x58, 0x98, flag(0xF165), 'voda')
    + exits(18, 17, 16, 13, 10, 5, 1, 2, 4) + swap(0x0D, 0x10)
    # kanystr (kbelík zůstane u mucholapek), pumpa, raketa
    + exits(9, 14, 13, 10, 5, 1, 3, 6) + take(0x08) + exits(7, 8) + floor(0x3D, 3) + exits(22, 26) + PUMP
    + exits(22, 8) + floor(0x9D, 0) + exits(7) + ROCKET
    # Měsíc poprvé: pistole tam zůstane, zpět s krystalem
    + swap(0x1B, 0x08) + ROCKET_BACK
    # třetí mince a magnet v místnosti 4 (dvě výměny: kanystr musí být
    # v první kapse), pumpa, raketa
    + exits(6, 3, 2, 4) + COIN + swap(0x04, 0x1B) + swap(0x08, 0x04)
    + exits(9, 14, 15, 8) + floor(0x3D, 3) + exits(22, 26) + PUMP + exits(22, 8) + floor(0x9D, 0) + exits(7) + ROCKET
    # Měsíc podruhé: zámek, klíč od hodin, zpět
    + exits(29) + point(0x40, 0x88, lambda g: g.mem[0xE745] == 0xFF, 'magnet') + take(0x1F) + exits(25) + ROCKET_BACK
    # výtahem a přes pás do ložnice k budíku
    + exits(8) + floor(0xCD, 2) + exits(16, 17, 18, 19, 20)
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
    print('%d pruchodu -> tools/fullgame.json; %s' % (len(g.keys), g.info()))


if __name__ == '__main__':
    main()
