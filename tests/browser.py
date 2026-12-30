"""Browser smoke test at iPhone 16 landscape size. Needs `npm start` running and Python Playwright."""
import sys
from playwright.sync_api import sync_playwright

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = b.new_context(viewport={'width': 852, 'height': 393}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: m.type in ('error', 'warning') and errors.append(m.text))
    pg.goto('http://localhost:8080/')
    pg.wait_for_selector('#loading.done', state='attached', timeout=60000)
    shot = lambda n: pg.screenshot(path=f'/tmp/shot-{n}.png')
    pg.wait_for_timeout(1500); shot('menu')
    pg.click('[data-act="open:quick"]'); shot('quick')
    pg.click('[data-act="teamTab:national"]'); shot('national'); pg.click('[data-act="teamTab:custom"]'); shot('custom'); pg.click('[data-act="teamTab:clubs"]')
    pg.click('[data-act="go:squad"]'); shot('squad')
    pg.click('[data-act="back"]')
    pg.click('.actions [data-act="play"]')
    pg.wait_for_timeout(5000); shot('match')
    # Multitouch: hold the stick and sprint together, then tap pass.
    cdp = ctx.new_cdp_session(pg)
    box = pg.locator('[data-b=sprint]').bounding_box()
    stick = {'x': 130, 'y': 290, 'id': 1}
    spr = {'x': box['x'] + 20, 'y': box['y'] + 20, 'id': 2}
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [stick]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [stick, spr]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{**stick, 'x': 180}, spr]})
    pg.wait_for_timeout(300)
    state = pg.evaluate('(()=>{const c=window.game.controls;return {x:c.stick.x, sprint:!!c.held.sprint}})()')
    assert state['x'] > 0.8 and state['sprint'], f'multitouch failed: {state}'
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    pg.tap('[data-b="pass"]'); pg.wait_for_timeout(1500); shot('play')
    pg.evaluate('(()=>{const g=window.game,m=g.session.match; m.lastTouch=m.players[9]; m.phase="goal"; m.pending={type:"kickoff",team:1,t:60};})()'); pg.wait_for_timeout(1500); shot('goal')
    pg.evaluate('(()=>{window.game.session.match.phase="play";})()')
    pg.click('.pause'); shot('pause'); pg.click('text=Quit')
    pg.click('[data-act="open:shootout"]'); pg.click('[data-act="startShootout"]'); pg.wait_for_timeout(2500); shot('pens')
    pg.click('.pause'); pg.click('text=Quit')
    for k in ['passing', 'dribbling', 'freekick', 'shooting', 'penalty']:
        pg.click('[data-act="open:training"]'); pg.click(f'[data-act="startDrill:{k}"]'); pg.wait_for_timeout(2500); shot(k)
        pg.click('.pause'); pg.click('text=Quit')
    pg.click('[data-act="open:tournament"]')
    if pg.locator('[data-act="newCup"]').count(): pg.click('[data-act="newCup"]')
    shot('bracket'); pg.click('[data-act="playCup"]'); pg.wait_for_timeout(1500)
    pg.evaluate('(()=>{const m=window.game.session.match; m.score=[2,0]; m.half=2; m.phase="full"; window.game.fullTime();})()')
    pg.wait_for_timeout(500); shot('cup-result'); pg.click('text=View bracket')
    pg.click('[data-act="back"]')
    pg.click('[data-act="open:career"]'); shot('create'); pg.click('[data-act="createCareer"]'); shot('career'); pg.click('[data-act="playCareer"]'); pg.wait_for_timeout(4000); shot('career-match')
    pg.click('.pause'); pg.click('text=Quit')
    pg.click('[data-act="open:training"]'); pg.click('[data-act="open:practice"]'); pg.click('[data-act="startPractice"]'); pg.wait_for_timeout(2000)
    pg.click('.pause'); pg.click('text=Substitutes'); pg.locator('footer button').nth(9).click(); pg.locator('footer button').nth(6).click(); pg.click('text=Resume'); pg.wait_for_timeout(500)
    pg.set_viewport_size({'width': 393, 'height': 852}); pg.wait_for_timeout(600); shot('portrait')
    pg.click('#rotate button'); pg.wait_for_timeout(800); shot('portrait-menu')
    # Full match, shootout and cup final driven inside the page (AI plays both sides).
    drive = """(()=>{const g=window.game,s=g.session,m=s.match; m.userSide=null; m.controlled=null;
      for(let i=0;i<60*900&&m.phase!=='full'&&!(s.shootout&&s.shootout.winner!==null);i++){ m.update(1/60); const ev=m.drain();
        if(s.shootout){m.userSide=null; s.shootout.update(1/60,ev); m.controlled=null; ev.push(...m.drain());}
        for(const e of ev) g.handle(e);
        if(m.phase==='half'){m.secondHalf(); g.resume();} }
      return [m.phase, m.score.join('-')]})()"""
    pg.set_viewport_size({'width': 852, 'height': 393})
    pg.click('[data-act="open:quick"]'); pg.click('.actions [data-act="play"]'); pg.wait_for_timeout(500)
    print('full match', pg.evaluate(drive)); pg.wait_for_timeout(1800); shot('fulltime'); pg.click('text=Main menu')
    pg.click('[data-act="open:shootout"]'); pg.click('[data-act="startShootout"]'); pg.wait_for_timeout(300)
    print('shootout', pg.evaluate(drive)); pg.wait_for_timeout(1800); shot('shootout-end'); pg.click('text=Main menu')
    pg.click('[data-act="open:tournament"]'); pg.click('[data-act="resetCup"]'); pg.click('[data-act="newCup"]')
    for r in range(3):
        pg.click('[data-act="playCup"]'); pg.wait_for_timeout(300)
        pg.evaluate('(()=>{const g=window.game,m=g.session.match; m.score=[2,1]; m.half=2; m.phase="full"; g.fullTime();})()')
        if r < 2: pg.click('text=View bracket')
    pg.wait_for_timeout(2500); shot('trophy'); pg.click('text=Continue'); shot('champion')
    for key, value in [('quality', 'low'), ('quality', 'high')]:
        pg.click('[data-act="back"]') if pg.locator('[data-act="back"]').count() else None
        pg.click('[data-act="open:settings"]'); pg.click(f'[data-act="{key}:{value}"]'); pg.wait_for_timeout(1500)
        pg.wait_for_selector('#loading.done', state='attached', timeout=60000)
        (pg.click('[data-act="back"]') if pg.locator('[data-act="back"]').count() else None); pg.click('[data-act="open:quick"]'); pg.click('.actions [data-act="play"]'); pg.wait_for_timeout(5000); shot('q-' + value)
        print(value, pg.evaluate('(()=>{const i=window.game.view.renderer.info.render; return [i.calls,i.triangles]})()'))
        pg.click('.pause'); pg.click('text=Quit')
    b.close()
print('errors:', errors[:10])
sys.exit(1 if errors else 0)
