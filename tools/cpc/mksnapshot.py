#!/usr/bin/env python3
"""Kazeta CPC nahraná pulz po pulzu → stavy stroje v `build/cpc/`.

    tools/cpc/mksnapshot.py            # simulátor (ROM firmwaru + zavaděč originálu)
    tools/cpc/mksnapshot.py --mame     # druhý svědek: MAME `cpc464`

Není to build aplikace: je to svědek pro `matchimage.py` a výchozí stav
stroje pro všechny `trace*` (`simlib.machine()`), protože program volá
firmware a ten potřebuje paměť, jakou po zapnutí a nahrání opravdu má.

Simulátor (`svision/tools/retro/cpc/cpcemu.py`): zapne stroj, po 1,5 s
stiskne CTRL + malý ENTER (`RUN"`), po výzvě `Press PLAY then any key:`
mezerník a čeká na čtyři zastávky. Na každé uloží celý stav stroje
(`state-<jméno>.pkl`) a 64 KB RAM (`sim-<jméno>.bin`):

| zastávka | jméno | co je v paměti |
|---|---|---|
| výzva `Ready` po zapnutí | `ready` | nic z kazety |
| `$2000` poprvé | `loader` | BASIC a zavaděč na `$2000` |
| `$2000` podruhé | `screen` | zavaděč na `$1000`, kód úvodní obrazovky |
| `$2000` potřetí | `start` | program |

Časy zastávek (µs od zapnutí) a polohu pásky zapíše do `sim-load.json`.

MAME dělá totéž skriptem Lua (klávesy přes `natkeyboard`, zastávky čtecí
zarážkou na `$2000`) → `mame-<jméno>.bin`, `mame-load.json`. Chce sadu
`cpc464` – udělá si ji v `build/cpc/mame/roms/` z `sources/rom/cpc464.rom`.
"""
import argparse, json, os, pickle, re, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pyjcpclib as L                                             # noqa: E402
import cpcemu                                                     # noqa: E402

STAGES = ('loader', 'screen', 'start')
KEY_CTRL, KEY_ENTER, KEY_SPACE = 23, 6, 47


def save(m, name, info):
    state = m.state()
    pickle.dump(state, open(os.path.join(L.BUILD, 'state-%s.pkl' % name), 'wb'))
    open(os.path.join(L.BUILD, 'sim-%s.bin' % name), 'wb').write(state['ram'])
    info.append({'name': name, 'us': m.us, 'pc': m.r[cpcemu.PC], 'tapePulse': m.tape_index,
                 'tapeUnits': m.tape_pos, 'instructions': m.instructions})
    print('%-7s %11d us  PC $%04X  pulz %d' % (name, m.us, m.r[cpcemu.PC], m.tape_index))


def simulate():
    os.makedirs(L.BUILD, exist_ok=True)
    pulses, marks = cpcemu.cdt_pulses(L.all_blocks())
    m = cpcemu.Machine(L.rom(), pulses)
    info = []
    t = time.time()
    m.run_us(1_500_000)
    save(m, 'ready', info)
    m.press(KEY_CTRL, KEY_ENTER)
    m.run_us(100_000)
    m.release()
    m.run_us(400_000)
    m.press(KEY_SPACE)
    m.run_us(100_000)
    m.release()
    for name in STAGES:
        if m.r[cpcemu.PC] == L.ENTRY:
            m.step()
        m.run(stop={L.ENTRY}, limit_us=400_000_000)
        save(m, name, info)
    json.dump({'tape': os.path.basename(L.TAPE), 'pulses': len(pulses), 'stops': info},
              open(os.path.join(L.BUILD, 'sim-load.json'), 'w'), indent=1)
    print('%d instrukcí, %.0f s' % (m.instructions, time.time() - t))


LUA = r'''
local m = manager.machine
local cpu = m.devices[':maincpu']
local mem = cpu.spaces['program']
local cass = m.cassettes[':cassette']
local out = os.getenv('PYJ_OUT')
local frame, n, busy = 0, 0, false
local names = {'loader', 'screen', 'start'}
local logf = assert(io.open(out .. '/mame-load.txt', 'w'))
tap = mem:install_read_tap(0x2000, 0x2000, 'entry', function(offset, data, mask)
  if cpu.state['PC'].value == 0x2000 and n < 3 and not busy then
    busy = true
    n = n + 1
    local parts = {}
    for a = 0, 0xFFFF do parts[#parts + 1] = string.char(mem:read_u8(a)) end
    local h = assert(io.open(out .. '/mame-' .. names[n] .. '.bin', 'wb'))
    h:write(table.concat(parts))
    h:close()
    logf:write(string.format('%s %.6f %.6f\n', names[n], m.time:as_double(), cass.position))
    logf:flush()
    busy = false
    if n == 3 then m:exit() end
  end
end)
emu.register_frame_done(function()
  frame = frame + 1
  if frame == 100 then m.natkeyboard:post('run"\n') end
  if frame == 200 then cass:play() ; m.natkeyboard:post(' ') end
end)
'''


def mame():
    work = os.path.join(L.BUILD, 'mame')
    roms = os.path.join(work, 'roms', 'cpc464')
    os.makedirs(roms, exist_ok=True)
    shutil.copy(L.ROM, os.path.join(roms, 'cpc464.rom'))
    script = os.path.join(work, 'load.lua')
    open(script, 'w').write(LUA)
    env = dict(os.environ, PYJ_OUT=L.BUILD, SDL_VIDEODRIVER='dummy')
    r = subprocess.run(['/usr/games/mame', 'cpc464', '-rompath', os.path.join(work, 'roms'),
                        '-cass', L.TAPE, '-video', 'none', '-sound', 'none', '-nothrottle',
                        '-seconds_to_run', '600', '-autoboot_script', script, '-skip_gameinfo'],
                       cwd=work, env=env, capture_output=True, text=True)
    stops = []
    for line in open(os.path.join(L.BUILD, 'mame-load.txt')):
        name, t, pos = line.split()
        stops.append({'name': name, 'seconds': float(t), 'tapeSeconds': float(pos)})
        print('%-7s %10.6f s  páska %.3f s' % (name, float(t), float(pos)))
    if [s['name'] for s in stops] != list(STAGES):
        raise SystemExit('MAME nedošel na všechny zastávky\n' + r.stderr[-2000:])
    version = subprocess.run(['/usr/games/mame', '-version'], capture_output=True, text=True).stdout.strip()
    json.dump({'emulator': 'MAME ' + version, 'stops': stops},
              open(os.path.join(L.BUILD, 'mame-load.json'), 'w'), indent=1)
    os.remove(os.path.join(L.BUILD, 'mame-load.txt'))


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--mame', action='store_true')
    a = ap.parse_args()
    mame() if a.mame else simulate()
