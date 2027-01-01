import { Match } from './gameplay/match.js';
import { TEAMS } from './teams/teams.js';
import { FORMATIONS } from './teams/formations.js';
import { STADIUMS } from './stadium/stadium.js';
import { View, detectQuality } from './engine/view.js';
import { Limiter } from './engine/governor.js';
import { Smoother } from './engine/smooth.js';
import { PerfPanel } from './ui/perf.js';
import { Controls, PadInput, buzz } from './controls/touch.js';
import { Pad, PadMenu, pads } from './controls/gamepad.js';
import { connect, cleanTeam, cleanInput, cleanEvent, snapshot, applySnapshot, follow } from './net/online.js';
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
const IDLE = () => ({ x: 0, z: 0, sprint: false, shield: false, press: false, actions: [] });
// Full screen is offered on computers; phones use the landscape handling instead.
const canFullscreen = () => !!document.documentElement.requestFullscreen && matchMedia('(pointer: fine)').matches;

class App {
  constructor() {
    this.canvas = $('game');
    this.quality = settings.quality === 'auto' ? detectQuality() : settings.quality;
    this.view = new View(this.canvas, this.quality);
    this.controls = new Controls($('controls'));
    this.hud = new Hud($('hud'));
    this.menus = new Menus($('ui'), this);
    this.session = null; this.paused = false; this.acc = 0; this.last = performance.now();
    this.net = null;
    this.limiter = new Limiter(); this.smooth = new Smoother(); this.perf = new PerfPanel();
    this.pad1 = new Pad(); this.pad2 = new Pad(); this.input2 = new PadInput(); this.padMenu = new PadMenu($('ui'));
    this.setupScreen();
    this.hud.root.querySelector('.pause').addEventListener('click', () => this.pause());
    addEventListener('resize', () => { this.onResize(); this.controls.layout(); });
    addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 250));
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.pause(); suspendAudio(true); } else suspendAudio(false); this.last = performance.now(); });
    addEventListener('keydown', (e) => {
      if (e.target.matches?.('input')) return;
      if (e.code === 'Escape' && this.session) this.togglePause();
      if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey) this.fullscreen();
    });
    const unlock = () => { unlockAudio(); if (!this.session) { setMusic(true); setCrowd(0.05); } };
    addEventListener('pointerdown', unlock, { once: false, capture: true });
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('The graphics context was lost. Reload the page, and try the Low graphics preset if it happens again.'); });
    this.attract();
    this.menus.home();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- PC: full screen and controllers ----------
  setupScreen() {
    const button = this.fsButton = document.createElement('button');
    button.id = 'fullscreen';
    button.addEventListener('click', (e) => { e.stopPropagation(); this.fullscreen(); button.blur(); });
    document.body.append(button);
    const label = () => { button.textContent = document.fullscreenElement ? '⛶ Exit full screen' : '⛶ Full screen (F)'; };
    document.addEventListener('fullscreenchange', label); label();
    document.body.classList.toggle('desktop', canFullscreen());
    // Keyboard and controller players do not need the on-screen buttons; a touch brings them back.
    const mouse = matchMedia('(pointer: fine)').matches && !navigator.maxTouchPoints;
    document.body.classList.toggle('nopads', mouse);
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') document.body.classList.remove('nopads'); }, true);
    addEventListener('gamepaddisconnected', (e) => {
      if (this.session && (e.gamepad.index === this.pad1.index || e.gamepad.index === this.pad2.index)) this.pause();
      else this.refreshPads();
    });
    addEventListener('gamepadconnected', () => this.refreshPads());
  }
  refreshPads() { if (this.menus.current?.[0] === 'multiplayer') this.menus.redraw(); }
  async fullscreen() {
    if (!document.documentElement.requestFullscreen) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Browsers only allow this from a click or key press, not from a controller button.
      if (this.session) this.hud.banner('Press F for full screen', 2);
    }
  }
  /** Read the controllers and hand each one to its player, or to the menu. */
  pollPads(dt) {
    const list = pads();
    const two = this.session?.kind === 'local';
    // Two on one PC: with a single controller it belongs to player two, and player one has the keyboard.
    const first = two ? (list.length > 1 ? list[0] : null) : list.find((p) => p.index === this.pad1.index) || list[0];
    const second = two ? list[list.length > 1 ? 1 : 0] : null;
    this.pad1.poll(first || null); this.pad2.poll(second || null);
    for (const pad of [this.pad1, this.pad2]) if (pad.used) document.body.classList.add('nopads');
    const menu = $('ui').classList.contains('on');
    const any = [this.pad1, this.pad2].find((p) => p.used || p.hit.a || p.hit.b) || (this.pad1.index !== null ? this.pad1 : this.pad2);
    if (this.pad1.hit.view || this.pad2.hit.view) this.fullscreen();
    if (this.session && (this.pad1.hit.menu || this.pad2.hit.menu)) return this.togglePause();
    if (menu) this.padMenu.update(any, dt, () => { if (this.session) { if (this.paused || this.guestMenu()) this.togglePause(); } else if (this.menus.current) this.menus.back(); });
    else this.padMenu.focus(null);
  }
  togglePause() {
    if (this.guestMenu()) return this.menus.hide();
    if (!this.paused) this.pause(); else if (!this.finished && !this.halted) this.resume();
  }
  /** An online guest's menu is open over a match that is still running. */
  guestMenu() { return this.net?.role === 'guest' && !this.paused && !!this.session && $('ui').classList.contains('on'); }

  // ---------- multiplayer ----------
  startLocal(opts) { this.leaveOnline(); this.startMatch({ ...opts, kind: 'local', versus: true }); }

  async hostOnline(opts) {
    this.leaveOnline();
    const net = this.net = { role: 'host', input: IDLE(), out: [], heard: 0, frame: 0 };
    this.overlay('Creating a room…', '<p>Contacting the matchmaking server.</p>', [['Cancel', () => this.cancelOnline(), true]]);
    try {
      const link = await connect('host', null, {
        code: (code) => this.overlay(`Room code: <b class="roomcode">${code}</b>`, '<p>On the other device open this game, choose Multiplayer, type this code and press Join room. The match starts when they join.</p>', [['Cancel', () => this.cancelOnline(), true]]),
        open: () => { net.joined = true; },
        data: (d) => this.hostData(net, d, opts),
        close: (why) => this.lostOnline(net, why),
      });
      if (this.net === net) net.link = link; else link.close();
    } catch (e) { this.lostOnline(net, e.message); }
  }
  hostData(net, d, opts) {
    if (this.net !== net) return;
    if (d.t === 'hello') {
      const away = cleanTeam(d.team);
      if (!away || net.opts) return;
      if (away.id === opts.home.id) { away.id += '-2'; away.name += ' II'; away.short = away.short.slice(0, 2) + '2'; [away.primary, away.secondary] = [away.secondary, away.primary]; }
      net.opts = { ...opts, away, formations: [opts.formations[0], away.formation in FORMATIONS ? away.formation : '4-4-2'], kind: 'online', versus: true };
      this.startOnline(net);
    } else if (d.t === 'i') {
      const next = cleanInput(d);
      next.actions = net.input.actions.concat(next.actions).slice(0, 4);
      net.input = next; net.heard = performance.now();
    }
  }
  startOnline(net) {
    const o = net.opts;
    net.input = IDLE(); net.out = [];
    this.startMatch(o);
    net.link?.send({ t: 'start', home: o.home, away: o.away, formations: o.formations, stadium: o.stadium, duration: settings.duration });
  }

  async joinOnline(code, team) {
    this.leaveOnline();
    const net = this.net = { role: 'guest', sent: 0, last: '' };
    this.overlay('Joining…', `<p>Room ${code}</p>`, [['Cancel', () => this.cancelOnline(), true]]);
    try {
      const link = await connect('guest', code, {
        open: () => { this.overlay('Connected', '<p>Waiting for the host to start.</p>', [['Leave', () => this.cancelOnline(), true]]); net.link?.send({ t: 'hello', team }); },
        data: (d) => this.guestData(net, d),
        close: (why) => this.lostOnline(net, why),
      });
      if (this.net !== net) return link.close();
      net.link = link;
    } catch (e) { this.lostOnline(net, e.message); }
  }
  guestData(net, d) {
    if (this.net !== net) return;
    const s = this.session;
    if (d.t === 'start') {
      const home = cleanTeam(d.home), away = cleanTeam(d.away);
      if (!home || !away || !d.formations?.every((f) => f in FORMATIONS)) return this.lostOnline(net, 'The host is running a different version of the game. Reload both.');
      const match = new Match({ home, away, formations: d.formations, duration: (+d.duration || 4) * 60, userSide: 0, versus: true });
      match.local = 1; match.drain();
      this.begin({ match, kind: 'online', opts: {} }, { stadium: STADIUMS.some((x) => x.id === d.stadium) ? d.stadium : undefined });
      this.hud.big('KICK OFF', `You are ${away.name}`, 2.5);
    } else if (!s || s.kind !== 'online') return;
    else if (d.t === 's') {
      const m = s.match;
      applySnapshot(m, d);
      for (const e of d.events) this.handle(cleanEvent(e));
    } else if (d.t === 'pause') {
      if (d.on && !this.finished) { if (!this.halted) { this.halted = true; this.paused = true; this.controls.reset(); this.checkOrientation(); this.overlay('Paused by the host', '', [['Leave match', () => this.quit(), true]]); } }
      else if (!d.on && this.halted) { this.halted = false; this.resume(); }
    }
  }
  lostOnline(net, why) {
    if (this.net !== net) return;
    this.leaveOnline();
    if (this.session?.kind === 'online') { this.paused = true; this.finished = true; this.controls.reset(); this.checkOrientation(); }
    this.overlay('Online match', `<p>${why}</p>`, [['Main menu', () => this.quit(), true]]);
  }
  leaveOnline() { this.net?.link?.close(); this.net = null; }
  cancelOnline() { this.leaveOnline(); $('ui').className = 'on'; this.menus.home(); this.menus.open('multiplayer'); }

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
    this.halted = false; this.input2.reset();
    this.view.rig.shared = session.kind === 'local';
    unlockAudio(); setMusic(false); setCrowd(0.16); sound.start();
    this.session = session; this.paused = false; this.acc = 0; this.halfShown = false; this.finished = false;
    this.view.rig.mode = settings.camera;
    this.view.trophy = null;
    this.view.build(session.match, { stadium: opts.stadium, time: settings.time });
    this.view.target = null;
    if (session.drill) this.view.setCones(session.drill.gates);
    this.hud.setup(session.match, session.kind);
    this.hud.split = session.kind === 'local';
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
    // An online guest cannot stop the host's clock: it gets a menu while play goes on.
    if (this.net?.role === 'guest') return this.overlay('Menu', '<p>The match is still being played. Only the host can pause it.</p>', [['Leave match', () => this.quit()], ['Back to match', () => this.menus.hide(), true]]);
    this.paused = true; this.controls.reset(); this.input2.reset(); this.checkOrientation(); this.pauseMenu();
    this.net?.link?.send({ t: 'pause', on: true });
  }
  resume() {
    if (this.net?.role === 'host') this.net.link?.send({ t: 'pause', on: false });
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
    if (s.kind === 'online') buttons.splice(0, buttons.length, ['Leave match', () => this.quit()], ['Resume', () => this.resume(), true]);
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
    this.leaveOnline(); this.halted = false;
    this.session = null; this.paused = false; this.view.trophy = null; this.view.target = null;
    this.playing(false); document.body.classList.remove('closeup'); this.attract(); setMusic(true); setCrowd(0.05); this.menus.home();
  }

  halfTime() {
    const m = this.session.match;
    this.paused = true; this.controls.reset();
    if (this.net?.role === 'guest') { this.halted = true; return this.overlay('Half time', this.statsTable(m) + '<p>Waiting for the host to start the second half.</p>', [['Leave match', () => this.quit(), true]]); }
    this.overlay('Half time', this.statsTable(m), [['Start second half', () => { m.secondHalf(); this.resume(); }, true]]);
  }

  fullTime() {
    const s = this.session, m = s.match;
    this.finished = true; this.paused = true; this.controls.reset(); save('played', load('played', 0) + 1);
    const again = [['Main menu', () => this.quit()]];
    if (s.kind === 'online') {
      const net = this.net;
      if (net?.role === 'host') return this.overlay('Full time', this.statsTable(m), [['Leave', () => this.quit()], ['Rematch', () => this.startOnline(net), true]]);
      return this.overlay('Full time', this.statsTable(m) + '<p>The host can start a rematch.</p>', [['Leave', () => this.quit(), true]]);
    }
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
    // Full rate only while a match is being played; menus and pause screens need far less.
    const s = this.session;
    const playing = !!s && (this.presenting || !this.paused && !this.blocked && !this.finished);
    const cap = playing ? settings.fps : s ? 20 : 30;
    if (document.hidden || !this.limiter.ready(now, cap)) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.pollPads(dt);
    if (this.session !== s) return;
    this.fsButton.hidden = !canFullscreen() || !!s && !this.paused && !$('ui').classList.contains('on');
    if (!s) {
      const m = this.demo;
      this.acc = Math.min(this.acc + dt, STEP * 4);
      while (this.acc >= STEP) { this.acc -= STEP; m.update(STEP); if (m.phase === 'half') m.secondHalf(); m.drain(); }
      this.view.render(dt, { orbit: true });
      this.perf.frame(settings.perf, dt, this.view, m, 0, 0);
      return;
    }
    const m = s.match, run = !this.paused && !this.blocked && !this.finished;
    const guest = s.kind === 'online' && m.local === 1;
    this.controls.active = run;
    let simMs = 0;
    if (run) {
      this.updateControlMode(m, m.local, this.controls);
      this.pad1.apply(this.controls);
      const input = this.worldInput(this.controls);
      let other = IDLE();
      if (s.kind === 'local') {
        this.updateControlMode(m, 1, this.input2);
        this.pad2.apply(this.input2);
        other = this.worldInput(this.input2);
      }
      if (guest) {
        this.sendInput(now, $('ui').classList.contains('on') ? IDLE() : input);
        follow(m, dt);
      } else {
        const net = this.net?.role === 'host' && s.kind === 'online' ? this.net : null;
        if (net) other = now - net.heard > 600 ? IDLE() : net.input;
        this.acc = Math.min(this.acc + dt, STEP * 4);
        const t0 = performance.now();
        while (this.acc >= STEP && !this.finished && !this.paused) {
          this.acc -= STEP;
          this.smooth.record(m);
          m.update(STEP, input, other);
          input.actions = []; other.actions = [];
          const events = m.drain();
          s.shootout?.update(STEP, events);
          s.drill?.update(STEP, events);
          const all = events.concat(m.drain());
          if (net) net.out.push(...all);
          for (const e of all) this.handle(e);
        }
        simMs = performance.now() - t0;
      }
      this.view.adapt(dt, cap);
    }
    if (!this.session) return;
    this.sendState(m);
    this.view.target = s.drill && !s.drill.done ? s.drill.target : null;
    // Draw between the last two physics steps so motion is even at any refresh rate.
    const t1 = performance.now();
    const smooth = run && !guest;
    if (smooth) this.smooth.blend(m, this.acc / STEP);
    this.view.render(dt, { paused: !run && !this.presenting });
    if (smooth) this.smooth.restore(m);
    this.perf.frame(settings.perf, dt, this.view, m, simMs, performance.now() - t1);
    let extra = '';
    if (s.drill) extra = s.drill.key === 'dribbling' ? `Gates ${s.drill.score}/${s.drill.gates.length} · ${s.drill.time.toFixed(1)} s` : `${s.drill.def.name}: ${s.drill.score} scored · ${s.drill.tries}/${s.drill.def.attempts}`;
    if (s.shootout) extra = [0, 1].map((t) => `${m.teams[t].short} ${s.shootout.kicks[t].map((k) => (k ? '●' : '✕')).join('')}`).join('   ');
    if (this.controls.mode === 'keeper') extra += '  ·  Push the stick to the side you want to dive';
    this.hud.update(m, run ? dt : 0, extra);
  }
  /** Stick directions are relative to the screen; the match wants pitch directions. */
  worldInput(controls) {
    const raw = controls.read();
    const w = this.view.rig.toWorld(raw.x, raw.y);
    return { ...raw, x: w.x, z: w.z };
  }
  sendInput(now, input) {
    const net = this.net;
    if (!net?.link) return;
    const msg = { t: 'i', ...input };
    const key = `${msg.sprint}${msg.shield}${msg.press}`;
    if (!input.actions.length && key === net.last && now - net.sent < 33) return;
    net.sent = now; net.last = key;
    net.link.send(msg);
  }
  /** Host: send the state of play about 30 times a second, and at once when something happens. */
  sendState(m) {
    const net = this.net;
    if (net?.role !== 'host' || !net.link || this.session?.kind !== 'online') return;
    if (!net.out.length && (this.paused || ++net.frame % 2)) return;
    net.link.send(snapshot(m, net.out));
    net.out = [];
  }
  updateControlMode(m, team, controls) {
    const mine = m.controlledBy(team);
    let mode = 'defend';
    if (m.phase === 'restart') mode = m.restart.taker === mine ? 'setpiece' : m.restart.type === 'penalty' && m.restart.team !== team ? 'keeper' : 'attack';
    else if ((m.owner || m.lastTouch)?.team === team) mode = 'attack';
    controls.setMode(mode);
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
