#!/usr/bin/env python3
"""Celá dohraná hra CPC od startu originálu: hledání kláves → `tools/cpc/fullgame.json`.

    ./tools/cpc/mkfullgame.py [--resume] [--dry]

Obdoba `tools/mkfullgame.py` (ZX) a `tools/c64/mkfullgame.py`. Originál běží
v simulátoru od startu hry `$33D0` **bez jediného zápisu do dat** (jen
místnost 1 jako každý záznam `tracerules.py`) a nástroj hledá klávesy,
kterými se hra dohraje do závěru.

★ Simulátor CPC je na hledání pomalý (průchod čeká na snímek ve firmwaru,
≈ 0,1 s procesoru) – hledání proto dělá `tools/cpc/fullgameplan.mjs` nad
**převodem** `app/cpc/gameRules.js` (plán řešení a A* jsou popsané tam)
a **originál každý průchod potvrzuje**: tenhle nástroj nalezené klávesy
průchod po průchodu provede v simulátoru a hledači vrátí, co originál četl
z registru R, a otisk videopaměti a stavu hry; hledač tytéž průchody
provede se skutečnou náhodou a otisky musí sedět. Kde originál čte náhodu
jinak, než hledač čekal, provádění se zastaví a hledač zbytek cesty ověří,
nebo najde jinou.

★ Firmware čte klávesnici v přerušení a hra se ptá `KM TEST KEY` na začátku
průchodu: klávesu zmáčknutou v průchodu n vidí až v průchodu n + 1. Nástroj
proto mačká o průchod napřed, z výsledků `KM TEST KEY` hlásí, co hra
opravdu viděla, a do `fullgame.json` jdou klávesy tak, jak je držel.

Běh je stejný jako v `tools/cpc/tracerules.py` (`record`), takže nalezené
klávesy dají v záznamu touž hru: výsledek je vstup
`tools/cpc/traceentities.py` (záznam `fullgame`). Po každém kroku plánu
uloží stav do `build/cpc/fullgame/resume.pkl` (`--resume` od něj pokračuje).
`--dry` = zkouška hledače bez originálu (klávesy provádí převod sám, nic
nezapíše).
"""
import argparse, base64, json, os, pickle, subprocess, sys, time, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import simlib as S                                                # noqa: E402
import cpcemu                                                     # noqa: E402
import dumpscripts as D                                           # noqa: E402
import tracephysics as P                                          # noqa: E402
import tracerules as T                                            # noqa: E402

OUT = os.path.join(HERE, 'fullgame.json')
WORK = os.path.join(S.L.BUILD, 'fullgame')
RESUME = os.path.join(WORK, 'resume.pkl')
KEYMAP = P.KEYMAPS[0]
# klávesy ovládání, jak se na ně program ptá `KM TEST KEY` (`app/cpc/gameLogic.js`, `KEYS_*`)
GROUPS = {'J': (0x4C, 0x00, 0x2F), 'R': (0x01, 0x3B, 0x07, 0x4B, 0x1B), 'L': (0x4A, 0x22, 0x43, 0x08, 0x0F)}
# otisk stavu hry – totéž počítá `fullgameplan.mjs`
STATE = (P.ROOM, P.X, P.Y, P.POCKET1, P.POCKET2, P.LIVES, P.GLASS,
         P.COUNT_A7, P.FLAG_A8, P.FLAG_A9, P.FLAG_AA, P.FLAG_AE, P.STATE_B1, P.GUARD_ROOM, 0x29D7)


class Original:
    """Originál v simulátoru, průchod po průchodu – jako `tracerules.record`."""

    def __init__(self):
        self.m = m = S.at_game()
        self.ram = m.mem.ram
        m.clear()
        m.pcs = None
        self.randoms = []
        for a in P.R_READS:
            m.traps[a + 2] = lambda mm: self.randoms.append(m.r[cpcemu.A])
        # `KM TEST KEY`: na kterou klávesu se hra ptala a co se dozvěděla
        self.tests, self.results, pending = [], [], []
        ram = m.mem.ram

        def test_key(mm):
            self.tests.append(m.r[cpcemu.A])
            m._firmware(mm)
            s = m.r[S.SP]
            pending.append(ram[s] | ram[(s + 1) & 0xFFFF] << 8)

        def key_result(mm):
            if pending and pending[-1] == m.r[S.PC]:
                pending.pop()
                self.results.append(0 if m.r[cpcemu.F] & 0x40 else 1)

        m.traps[P.TEST_KEY] = test_key
        for a in P.key_returns():
            m.traps[a] = key_result
        # obrazovka konce: klávesa, až na ni program čeká (`tracerules.record`)
        held_space = []

        def key_flush(mm):
            if not m.keys[T.SPACE >> 3] & 1 << (T.SPACE & 7) and not held_space:
                held_space.append(m.us)
            m.release()

        def key_wait(mm):
            if not held_space or m.us - held_space[0] >= 2 * P.FRAME_US:
                m.press(T.SPACE)
                del held_space[:]

        m.traps[T.KEY_FLUSH] = key_flush
        m.traps[T.KEY_WAIT] = key_wait
        m.run(stop={P.BUILD_ROOM}, limit_us=10_000_000)
        m.poke(P.ROOM, 1)
        m.run(stop={T.LOOP}, limit_us=10_000_000)
        self.at = T.LOOP
        self.stops = {T.LOOP, T.ARCADE, T.KEY, T.TITLE}

    def step(self, held, expected):
        """Jeden průchod s klávesami `held` dole; vrací (klávesy, které hra
        viděla, co četla z R, kde skončila). ★ Firmware čte klávesnici
        v přerušení: hra většinou vidí klávesy minulého průchodu
        (`expected`) – co se neptala, platí podle nich."""
        m = self.m
        m.release()
        m.press(*[KEYMAP[k] for k in held])
        del m.firmware[:], self.randoms[:], self.tests[:], self.results[:]
        P.leave(m, self.at)
        m.run(stop=self.stops, limit_us=600_000_000)
        self.at = m.r[S.PC]
        saw = expected
        for letter in 'LRJ':
            answers = [r for key, r in zip(self.tests, self.results) if key in GROUPS[letter]]
            if answers and any(answers) != (letter in saw):
                saw = saw.replace(letter, '') + (letter if any(answers) else '')
        return ''.join(k for k in 'LRJ' if k in saw), list(self.randoms), T.AT.get(self.at, 'title')

    def crc(self):
        c = zlib.crc32(bytes(self.m.video()))
        return zlib.crc32(bytes(self.ram[a] for a in STATE), c)

    def info(self):
        ram = self.ram
        return ('místnost %2d x %02X y %02X životů %d sklenice %02X kapsy %02X %02X'
                % (ram[P.ROOM], ram[P.X], ram[P.Y], ram[P.LIVES], ram[P.GLASS], ram[P.POCKET1], ram[P.POCKET2]))


def rle(keys):
    out = []
    for held in keys:
        if out and out[-1][1] == held:
            out[-1][0] += 1
        else:
            out.append([1, held])
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--resume', action='store_true', help='pokračovat od posledního uloženého kroku plánu')
    ap.add_argument('--dry', action='store_true', help='zkouška hledače bez originálu')
    args = ap.parse_args()
    image = S.L.memory_image()
    scripts = [D.script(image, room)[0] for room in range(D.ROOMS)]
    node = subprocess.Popen(['node', '--max-old-space-size=16384', os.path.join(HERE, 'fullgameplan.mjs')],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def ask(request):
        node.stdin.write(json.dumps(request) + '\n')
        node.stdin.flush()
        line = node.stdout.readline()
        if not line:
            raise SystemExit('hledač skončil')
        return json.loads(line)

    os.makedirs(WORK, exist_ok=True)
    # ★ paměť originálu na startu hry: data převodu nesou jen bajty, které záznamy četly
    game = Original()
    # `pressed` = co nástroj v průchodu držel (to jde do záznamu), `keys` = co hra viděla
    pressed, keys, randoms, step, latched = [], [], [], 0, ''
    init = {'cmd': 'init', 'scripts': scripts, 'ram': base64.b64encode(bytes(game.ram)).decode('ascii')}
    if args.resume and not args.dry and os.path.exists(RESUME):
        resume = pickle.load(open(RESUME, 'rb'))
        game.m.restore(resume['state'])
        game.at = resume['at']
        pressed, keys, randoms, step, latched = (resume[k] for k in ('pressed', 'keys', 'randoms', 'step', 'latched'))
        init.update(keys=keys, randoms=randoms, step=step, latched=latched)
        print('pokračuji od kroku %d, %d průchodů' % (step, len(keys)), flush=True)
    stats = {'predicted': 0, 'differed': 0, 'keys': 0}
    began, end = time.time(), None
    reply = ask(init)
    while True:
        for text in reply.get('log', []):
            print('%s; %.0f s' % (text, time.time() - began), flush=True)
        if 'error' in reply:
            print('NEZDAR: %s; %d průchodů' % (reply['error'], len(keys)), flush=True)
            raise SystemExit(1)
        if reply.get('finished'):
            break
        if not args.dry and reply['step'] > step:
            step = reply['step']
            pickle.dump({'state': game.m.state(), 'at': game.at, 'pressed': list(pressed), 'keys': list(keys),
                         'randoms': list(randoms), 'step': step, 'latched': latched}, open(RESUME, 'wb'))
        report = {'done': 0, 'keys': [], 'randoms': [], 'crcs': []}
        wanted = reply['keys']
        for n, (held, predicted) in enumerate(zip(wanted, reply['randoms'])):
            # ★ o průchod napřed: co je dole teď, uvidí hra příště
            latched = wanted[n + 1] if n + 1 < len(wanted) else reply.get('next', '')
            if args.dry:
                saw, read, end, crc = held, predicted, 'loop', None
            else:
                saw, read, end = game.step(latched, held)
                crc = game.crc()
            pressed.append(latched)
            keys.append(saw)
            randoms.append(read)
            report['done'] += 1
            report['keys'].append(saw)
            report['randoms'].append(read)
            report['crcs'].append(crc)
            if saw != held:
                stats['keys'] += 1
                print('  průchod %d: hra viděla „%s“, cesta chtěla „%s“ (dole „%s“; ptala se na %s)'
                      % (len(keys) - 1, saw, held, latched,
                         ' '.join('%02X=%d' % kr for kr in zip(game.tests, game.results))), flush=True)
                break
            if read != predicted:
                stats['differed'] += 1
                break
            stats['predicted'] += 1
            if end != 'loop' or (os.environ.get('PYJ_DEBUG') and not args.dry):
                break
        if os.environ.get('PYJ_DEBUG') and not args.dry:
            report['ram'] = base64.b64encode(bytes(game.ram)).decode('ascii')
        reply = ask(report)
    node.stdin.close()
    print('%d průchodů; %s; podle předpovědi %d průchodů, jiná náhoda v %d, jiné klávesy v %d; hledání %d, '
          'rozvojů %d; %.0f s'
          % (len(keys), 'bez originálu' if args.dry else game.info(), stats['predicted'], stats['differed'], stats['keys'],
             reply['stats']['searches'], reply['stats']['expanded'], time.time() - began), flush=True)
    if args.dry:
        return
    if end != 'key':
        raise SystemExit('originál neskončil závěrem (%s)' % end)
    # ★ tři průchody navíc: druhá obrazovka konce a návrat na titulku (klávesy mačká nástroj záznamu)
    json.dump({'note': 'Klávesy celé dohrané hry od startu originálu CPC ($33D0): [průchodů, klávesy] – '
                       'tools/cpc/mkfullgame.py; vstup tools/cpc/traceentities.py (záznam fullgame).',
               'passes': len(keys), 'lives': game.ram[P.LIVES], 'stats': stats, 'keys': rle(pressed + [''] * 3)},
              open(OUT, 'w'))
    print('hra dohraná -> tools/cpc/fullgame.json')


if __name__ == '__main__':
    main()
