import { Match } from './gameplay/match.js';
import { TEAMS } from './teams/teams.js';
import { View, detectQuality } from './engine/view.js';
import { Controls, buzz } from './controls/touch.js';
import { Hud } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { settings, load, save } from './core/store.js';
import { unlockAudio, playEvent, setCrowd, setMusic, suspendAudio, sound } from './audio/audio.js';
import { Shootout } from './gamemodes/shootout.js';
import { Drill } from './gamemodes/training.js';
import { completeRound, userTie } from './gamemodes/tournament.js';
import { completeMatch, saveCareer } from './gamemodes/career.js';

const $ = (id) => document.getElementById(id);
const STEP = 1 / 60;

class App {
  constructor() {
    this.canvas = $('game');
    this.quality = settings.quality === 'auto' ? detectQuality() : settings.quality;
    this.view = new View(this.canvas, this.quality);
    this.controls = new Controls($('controls'));
    this.hud = new Hud($('hud'));
    this.menus = new Menus($('ui'), this);
    this.session = null; this.paused = false; this.acc = 0; this.last = performance.now();
    this.hud.root.querySelector('.pause').addEventListener('click', () => this.pause());
    addEventListener('resize', () => { this.onResize(); this.controls.layout(); });
    addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 250));
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.pause(); suspendAudio(true); } else suspendAudio(false); this.last = performance.now(); });
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.session) this.paused ? this.resume() : this.pause(); });
    const unlock = () => { unlockAudio(); if (!this.session) { setMusic(true); setCrowd(0.05); } };
    addEventListener('pointerdown', unlock, { once: false, capture: true });
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('The graphics context was lost. Reload the page, and try the Low graphics preset if it happens again.'); });
    this.attract();
    this.menus.home();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** AI-vs-AI match behind the menus. */
  attract() {
    const i = (Math.random() * TEAMS.length) | 0;
    const m = new Match({ home: TEAMS[i], away: TEAMS[(i + 3) % TEAMS.length], userSide: null, duration: 600, mode: 'practice' });
    this.view.build(m, { time: settings.time });
    this.demo = m;
    this.playing(false);
  }

  playing(on) {
    document.body.classList.toggle('playing', on);
    this.checkOrientation();
  }
  checkOrientation() {
    const portrait = innerHeight > innerWidth && navigator.maxTouchPoints > 0;
    const need = portrait && !!this.session && !this.paused;
    $('rotate').classList.toggle('on', need);
    this.blocked = need;
    if (need) this.controls.reset();
  }
  onResize() { this.view.resize(); this.checkOrientation(); }
  async landscape() {
    try {
      if (document.documentElement.requestFullscreen && navigator.maxTouchPoints > 0) await document.documentElement.requestFullscreen();
      await screen.orientation?.lock?.('landscape');
    } catch { /* iPhone Safari: the rotate overlay covers this */ }
  }

  begin(session, opts) {
    this.landscape();
    unlockAudio(); setMusic(false); setCrowd(0.16); sound.start();
    this.session = session; this.paused = false; this.acc = 0; this.halfShown = false; this.finished = false;
    this.view.rig.mode = settings.camera;
    this.view.trophy = null;
    this.view.build(session.match, { stadium: opts.stadium, time: settings.time });
    this.view.target = null;
    if (session.drill) this.view.setCones(session.drill.gates);
    this.hud.setup(session.match, session.kind);
    this.controls.reset(); this.controls.labelled = false; this.controls.layout();
    this.menus.hide();
    this.playing(true);
  }

  startMatch(opts) {
    const kind = opts.kind || 'quick';
    let locked = opts.locked;
    const match = new Match({ ...opts, locked, duration: settings.duration * 60, difficulty: settings.difficulty, userSide: 0, mode: kind === 'practice' ? 'practice' : 'match' });
    // Career with whole-team control still puts your player in the side.
    if (kind === 'career' && !locked) { match.addCareerPlayer(opts.addPlayer); }
    this.last_ = { type: 'startMatch', opts };
    this.begin({ match, kind, opts }, opts);
    this.hud.big('KICK OFF', `${opts.home.name} v ${opts.away.name}`, 1.8);
  }
  startShootout(opts, then) {
    const match = new Match({ ...opts, mode: 'shootout', difficulty: settings.difficulty, userSide: 0 });
    const shootout = new Shootout(match);
    this.last_ = { type: 'startShootout', opts };
    this.begin({ match, kind: then ? then.kind : 'shootout', shootout, opts, then }, opts);
    this.hud.big('PENALTIES', 'Best of five', 1.8);
  }
  startDrill(key, opts) {
    const match = new Match({ ...opts, mode: 'training', difficulty: settings.difficulty, userSide: 0 });
    const drill = new Drill(match, key);
    this.last_ = { type: 'startDrill', opts, key };
    this.begin({ match, kind: 'training', drill, opts }, opts);
    this.hud.banner(drill.def.goal, 3.5);
  }
  replay() { const l = this.last_; if (l.type === 'startDrill') this.startDrill(l.key, l.opts); else this[l.type](l.opts); }

  applySettings(key) {
    if (key === 'opacity' || key === 'size' || key === 'extraButtons') this.controls.layout();
    if (key === 'camera') this.view.rig.mode = settings.camera;
    if (key === 'quality' || key === 'time') {
      // Antialiasing is fixed when the WebGL context is created, so a quality change reloads.
      if (key === 'quality') { if (!this.session) location.reload(); }
      else if (!this.session) this.attract();
    }
  }

  // ---------- pause, results ----------
  pause() {
    if (!this.session || this.paused || this.finished) return;
    this.paused = true; this.controls.reset(); this.checkOrientation(); this.pauseMenu();
  }
  resume() {
    this.paused = false; this.menus.hide(); this.last = performance.now(); this.checkOrientation();
  }
  overlay(title, body, buttons) {
    const el = $('ui');
    this.menus.stack = []; this.menus.current = null;
    el.className = 'on dim';
    el.innerHTML = `<div class="screen"><header><h2>${title}</h2></header><div class="body">${body}</div><footer>${buttons.map((b, i) => `<button data-o="${i}" class="${b[2] ? 'primary' : ''}">${b[0]}</button>`).join('')}</footer></div>`;
    buttons.forEach((b, i) => el.querySelector(`[data-o="${i}"]`).addEventListener('click', (e) => { e.stopPropagation(); sound.click(); b[1](); }));
  }
  statsTable(m) {
    const total = m.stats[0].possession + m.stats[1].possession || 1;
    const rows = [['Possession %', ...m.stats.map((s) => Math.round(s.possession / total * 100))], ['Shots', 'shots'], ['On target', 'onTarget'], ['Passes', 'passes'], ['Tackles won', 'tackles'], ['Saves', 'saves'], ['Fouls', 'fouls'], ['Corners', 'corners'], ['Offsides', 'offsides'], ['Yellow cards', 'yellows'], ['Red cards', 'reds']]
      .map((r) => (r.length === 3 ? r : [r[0], m.stats[0][r[1]], m.stats[1][r[1]]]));
    const goals = m.scorers.map((g) => `<p>${g.minute}' ${g.name}${g.ownGoal ? ' (og)' : ''} · ${m.teams[g.team].short}</p>`).join('');
    return `<h3 class="final">${m.teams[0].name} ${m.score[0]} – ${m.score[1]} ${m.teams[1].name}</h3>${goals}<table class="stats">${rows.map(([n, a, b]) => `<tr><td>${a}</td><th>${n}</th><td>${b}</td></tr>`).join('')}</table>`;
  }
  pauseMenu() {
    const s = this.session, m = s.match;
    const buttons = [['Quit', () => this.quit()], ['Restart', () => this.replay()], ['Camera', () => { const k = ['broadcast', 'close', 'tactical', 'endzone']; this.menus.set('camera', k[(k.indexOf(settings.camera) + 1) % 4]); this.view.rig.mode = settings.camera; this.pauseMenu(); }]];
    if (!s.drill && !s.shootout) buttons.push(['Substitutes', () => this.subsMenu()]);
    buttons.push(['Resume', () => this.resume(), true]);
    if (s.kind === 'tournament' || s.kind === 'career') buttons.splice(1, 1);
    this.overlay('Paused', `<p>Camera: ${settings.camera}</p>${s.drill ? `<p>${s.drill.def.goal}</p>` : this.statsTable(m)}`, buttons);
  }
  subsMenu(out = null) {
    const m = this.session.match;
    if (out === null) {
      this.overlay(`Substitutes (${5 - m.subsUsed[0]} left): who comes off?`, '', [...m.players.filter((p) => p.team === 0 && !p.off && !p.career).map((p) => [`${p.num} ${p.name} · ${p.slot.role}`, () => this.subsMenu(p.id)]), ['Back', () => this.pauseMenu(), true]]);
    } else {
      this.overlay('Who comes on?', '', [...m.benches[0].map((b, i) => [`${b.num} ${b.name} · ${b.role}`, () => {
        if (m.substitute(out, i)) for (const e of m.drain()) { this.view.onEvent(e); this.hud.onEvent(e, m); }
        this.pauseMenu();
      }]), ['Back', () => this.subsMenu(), true]]);
    }
  }
  quit() {
    this.session = null; this.paused = false; this.view.trophy = null; this.view.target = null;
    this.playing(false); document.body.classList.remove('closeup'); this.attract(); setMusic(true); setCrowd(0.05); this.menus.home();
  }

  halfTime() {
    const m = this.session.match;
    this.paused = true; this.controls.reset();
    this.overlay('Half time', this.statsTable(m), [['Start second half', () => { m.secondHalf(); this.resume(); }, true]]);
  }

  fullTime() {
    const s = this.session, m = s.match;
    this.finished = true; this.paused = true; this.controls.reset(); save('played', load('played', 0) + 1);
    const again = [['Main menu', () => this.quit()]];
    if (s.shootout) {
      if (s.then) return this.finishCompetitive(s.then.match, m.score);
      return this.overlay(s.shootout.winner === 0 ? 'You win the shootout!' : 'Shootout lost', `<h3 class="final">${m.teams[0].name} ${m.score[0]} – ${m.score[1]} ${m.teams[1].name}</h3>`, [...again, ['Again', () => this.replay(), true]]);
    }
    if (s.kind === 'tournament' && m.score[0] === m.score[1]) {
      return this.overlay('Full time: level', this.statsTable(m), [['Penalty shootout', () => this.startShootout(s.opts, { kind: 'tournament', match: s }), true]]);
    }
    if (s.kind === 'tournament' || s.kind === 'career') return this.finishCompetitive(s, null);
    this.overlay('Full time', this.statsTable(m), [...again, ['Rematch', () => this.replay(), true]]);
  }

  finishCompetitive(s, pens) {
    const m = s.match;
    this.finished = true; this.paused = true;
    if (s.kind === 'career') {
      const c = s.opts.career, mine = m.players.find((p) => p.career);
      completeMatch(c, m.score, mine?.stat || { goals: 0, assists: 0, tackles: 0 });
      saveCareer(c);
      return this.overlay('Full time', this.statsTable(m) + `<p><b>${c.player.name}</b>: ${c.last.goals} goals, ${c.last.assists} assists, +${c.last.xp} XP</p>`,
        [['Career hub', () => { this.quit(); this.menus.open('career'); }, true]]);
    }
    const t = s.opts.tour, round = t.round;
    if (userTie(t)) completeRound(t, m.score, pens);
    save('tour', t);
    const hub = () => { this.quit(); this.menus.open('tournament'); };
    if (t.champion === t.user) {
      // Trophy presentation on the pitch.
      this.view.showTrophy(); sound.cheer(); this.paused = false; this.presenting = true;
      $('controls').classList.add('off');
      return this.overlay(`🏆 ${m.teams[0].name} are champions!`, '', [['Continue', () => { $('controls').classList.remove('off'); this.presenting = false; hub(); }, true]]), $('ui').classList.add('clear');
    }
    const won = userTie({ ...t, round })?.winner === t.user;
    this.overlay(won ? 'You are through!' : 'Knocked out', this.statsTable(m), [['View bracket', hub, true]]);
  }

  // ---------- main loop ----------
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const s = this.session;
    if (!s) {
      const m = this.demo;
      m.update(STEP); if (m.phase === 'half') m.secondHalf(); m.drain();
      this.view.render(dt, { orbit: true });
      return;
    }
    const m = s.match, run = !this.paused && !this.blocked && !this.finished;
    if (run) {
      this.controls.active = true;
      this.updateControlMode(m);
      const raw = this.controls.read();
      const w = this.view.rig.toWorld(raw.x, raw.y);
      const input = { ...raw, x: w.x, z: w.z };
      this.acc = Math.min(this.acc + dt, STEP * 4);
      while (this.acc >= STEP && !this.finished && !this.paused) {
        this.acc -= STEP;
        m.update(STEP, input);
        input.actions = [];
        const events = m.drain();
        s.shootout?.update(STEP, events);
        s.drill?.update(STEP, events);
        const all = events.concat(m.drain());
        for (const e of all) this.handle(e);
      }
      this.view.adapt(dt);
    } else this.controls.active = false;
    if (!this.session) return;
    this.view.target = s.drill && !s.drill.done ? s.drill.target : null;
    this.view.render(dt, { paused: !run && !this.presenting });
    let extra = '';
    if (s.drill) extra = s.drill.key === 'dribbling' ? `Gates ${s.drill.score}/${s.drill.gates.length} · ${s.drill.time.toFixed(1)} s` : `${s.drill.def.name}: ${s.drill.score} scored · ${s.drill.tries}/${s.drill.def.attempts}`;
    if (s.shootout) extra = [0, 1].map((t) => `${m.teams[t].short} ${s.shootout.kicks[t].map((k) => (k ? '●' : '✕')).join('')}`).join('   ');
    if (this.controls.mode === 'keeper') extra += '  ·  Push the stick to the side you want to dive';
    this.hud.update(m, run ? dt : 0, extra);
  }
  updateControlMode(m) {
    let mode = 'defend';
    if (m.phase === 'restart') mode = m.restart.taker === m.controlled ? 'setpiece' : m.restart.type === 'penalty' && m.restart.team !== 0 ? 'keeper' : 'attack';
    else if ((m.owner || m.lastTouch)?.team === 0) mode = 'attack';
    this.controls.setMode(mode);
  }
  handle(e) {
    const m = this.session.match;
    playEvent(e, m); this.view.onEvent(e); this.hud.onEvent(e, m);
    if (e.type === 'goal') { buzz([80, 60, 160]); setCrowd(0.45); setTimeout(() => this.session && setCrowd(0.16), 4000); }
    if (e.type === 'halfTime') this.halfTime();
    if (e.type === 'fullTime' || e.type === 'shootoutEnd') setTimeout(() => this.session?.match === m && this.fullTime(), 1200);
    if (e.type === 'drillDone') this.drillDone();
  }
  drillDone() {
    const d = this.session.drill, best = load('best', {});
    this.finished = true; this.paused = true; this.controls.reset();
    const timed = d.key === 'dribbling', val = timed ? d.time : d.score;
    if (best[d.key] == null || (timed ? val < best[d.key] : val > best[d.key])) { best[d.key] = val; save('best', best); }
    this.overlay(`${d.def.name} complete`, `<h3 class="final">${timed ? val.toFixed(1) + ' seconds' : `${val} / ${d.def.attempts}`}</h3><p>Best: ${timed ? best[d.key].toFixed(1) + ' s' : best[d.key]}</p>`,
      [['Main menu', () => this.quit()], ['Retry', () => this.replay(), true]]);
  }
}

function fail(message) {
  const el = $('loading');
  el.classList.remove('done');
  el.innerHTML = `<div><h2>Something went wrong</h2><p></p><button onclick="location.reload()">Reload</button></div>`;
  el.querySelector('p').textContent = message;
}
addEventListener('error', (e) => fail(e.message || 'Unknown error'));
addEventListener('unhandledrejection', (e) => fail(String(e.reason)));

function supported() {
  const c = document.createElement('canvas');
  return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
}

async function boot() {
  const bar = document.querySelector('#loading u');
  const step = async (pct) => { bar.style.width = pct + '%'; await new Promise((r) => setTimeout(r, 30)); };
  if (!supported()) return fail('This browser cannot run WebGL 2. Update iOS or Safari (15 or newer).');
  await step(40);
  window.game = new App();
  await step(100);
  $('loading').classList.add('done');
}
boot();
