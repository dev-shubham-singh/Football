"""PC and multiplayer test. Needs `npm start`, and for online play a local PeerServer:
   npx -p peer peerjs --port 9000 -H 127.0.0.1"""
import json
from playwright.sync_api import sync_playwright

ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns']
FAKE_PADS = """
window.__pads = [];
navigator.getGamepads = () => window.__pads;
window.__plug = (n) => { window.__pads = Array.from({length: n}, (_, i) => ({ index: i, connected: true, mapping: 'standard', axes: [0,0,0,0], buttons: Array.from({length: 17}, () => ({ pressed: false, value: 0 })) })); };
window.__btn = (pad, i, on) => { window.__pads[pad].buttons[i] = { pressed: on, value: on ? 1 : 0 }; };
"""
errors = []

def page(b, name):
    ctx = b.new_context(viewport={'width': 1366, 'height': 768})
    ctx.add_init_script(FAKE_PADS)
    ctx.add_init_script("localStorage.setItem('ss3d.signal', JSON.stringify({host:'127.0.0.1',port:9000,path:'/',secure:false}))")
    pg = ctx.new_page()
    pg.set_default_timeout(60000)
    pg.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
    pg.on('console', lambda m: m.type in ('error', 'warning') and 'ReadPixels' not in m.text and errors.append(f'{name}: {m.text}'))
    pg.goto('http://localhost:8080/')
    pg.wait_for_selector('#loading.done', state='attached')
    return pg

def press(pg, pad, button, ms=250):
    pg.evaluate(f'__btn({pad},{button},true)'); pg.wait_for_timeout(ms)
    pg.evaluate(f'__btn({pad},{button},false)'); pg.wait_for_timeout(250)

ME = """(t)=>{const m=window.game.session.match,p=m.controlledBy(t);return {x:p.x,z:p.z,id:p.id,phase:m.phase,clock:m.clock}}"""
PLAY = """()=>{const m=window.game.session.match; if(m.phase==='restart'){m.restart.t=20;}}"""

def steer(pg, pad, team, watch=None):
    watch = watch or pg
    watch.wait_for_function("window.game.session.match.phase==='play'")
    a = watch.evaluate(ME, team)
    pg.evaluate(f'__pads[{pad}].axes[1]=-1; __btn({pad},7,true)'); pg.wait_for_timeout(2500)
    z = watch.evaluate(ME, team)
    pg.evaluate(f'__pads[{pad}].axes[1]=0; __btn({pad},7,false)')
    print(f'  side {team}: player {a["id"]}->{z["id"]} moved z {a["z"]:.1f} -> {z["z"]:.1f}')
    return a, z

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)

    print('controller and menus')
    pg = page(b, 'solo')
    pg.screenshot(path='/tmp/pc-menu.png')
    pg.evaluate('__plug(1)')
    press(pg, 0, 13); press(pg, 0, 12)   # move focus down and back up
    assert pg.locator('.padfocus').count() == 1, 'no controller focus'
    pg.evaluate("window.game.padMenu.focus(document.querySelector('[data-act=\"open:quick\"]'))")
    press(pg, 0, 0)
    assert pg.locator('.select').count() == 1, 'A did not open quick match'
    press(pg, 0, 1)
    assert pg.locator('.home').count() == 1, 'B did not go back'
    pg.click('[data-act="open:quick"]'); pg.click('.actions [data-act="play"]')
    pg.wait_for_timeout(1500); pg.evaluate(PLAY)
    a, z = steer(pg, 0, 0)
    assert z['z'] < a['z'] - 1 or z['id'] != a['id'], 'controller stick did not move the player'
    press(pg, 0, 9); assert pg.evaluate('window.game.paused'), 'Menu button did not pause'
    press(pg, 0, 9); assert not pg.evaluate('window.game.paused'), 'Menu button did not resume'
    pg.keyboard.press('f'); pg.wait_for_timeout(800)
    print('  fullscreen element:', pg.evaluate('!!document.fullscreenElement'))
    pg.screenshot(path='/tmp/pc-match.png')
    pg.context.close()

    print('two on one PC')
    pg = page(b, 'local')
    pg.evaluate('__plug(2)')
    pg.click('[data-act="open:multiplayer"]'); pg.screenshot(path='/tmp/mp-menu.png')
    pg.click('[data-act="playLocal"]'); pg.wait_for_timeout(1500); pg.evaluate(PLAY)
    for side, pad in ((0, 0), (1, 1)):
        a, z = steer(pg, pad, side)
        assert abs(z['z'] - a['z']) > 1 or z['id'] != a['id'], f'pad {pad} did not move side {side}'
    pg.screenshot(path='/tmp/mp-local.png')
    pg.context.close()

    print('online')
    host, guest = page(b, 'host'), page(b, 'guest')
    host.click('[data-act="open:multiplayer"]'); host.click('[data-act="hostOnline"]')
    host.wait_for_selector('.roomcode')
    code = host.inner_text('.roomcode').strip()
    guest.click('[data-act="open:multiplayer"]'); guest.fill('[data-code]', code); guest.click('[data-act="joinOnline"]')
    guest.wait_for_function('window.game.session && window.game.session.match.local===1')
    host.wait_for_timeout(1500); host.evaluate(PLAY)
    guest.evaluate('__plug(1)'); host.evaluate('__plug(1)')
    a, z = steer(guest, 0, 1, host)
    assert abs(z['z'] - a['z']) > 1 or z['id'] != a['id'], 'guest input did not reach the host'
    steer(host, 0, 0)
    host.wait_for_timeout(500)
    h, g = (q.evaluate('(()=>{const m=window.game.session.match;return [m.clock,m.ball.x,m.ball.z,m.players[5].x,m.players[16].x,m.teams[0].name,m.teams[1].name]})()') for q in (host, guest))
    print('  host ', h); print('  guest', g)
    assert abs(h[0] - g[0]) < 60 and abs(h[3] - g[3]) < 4 and h[5:] == g[5:], 'guest out of step'
    host.screenshot(path='/tmp/mp-host.png'); guest.screenshot(path='/tmp/mp-guest.png')
    press(host, 0, 9); guest.wait_for_function('window.game.halted')
    press(host, 0, 9); guest.wait_for_function('!window.game.halted')
    host.evaluate("window.game.session.match.clock=2699; window.game.session.match.ball.x=0; window.game.session.match.phase='play'")
    guest.wait_for_selector('text=Waiting for the host', state='attached')
    host.click('text=Start second half'); guest.wait_for_function('!window.game.halted && window.game.session.match.half===2')
    host.evaluate("window.game.session.match.clock=5399; window.game.session.match.ball.x=0; window.game.session.match.phase='play'")
    for q in (host, guest): q.wait_for_selector('h2:has-text("Full time")')
    host.click('text=Rematch'); guest.wait_for_function('!window.game.finished && window.game.session.match.half===1')
    print('  pause, half time, full time, rematch OK')
    host.wait_for_timeout(1000); host.click('.pause'); host.click('text=Leave match')
    guest.wait_for_selector('text=The other player left')
    print('  disconnect OK')
    b.close()
print('errors:', errors)
