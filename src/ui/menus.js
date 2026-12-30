import { TEAMS, teamById, lineup, overall, SKIN, HAIR } from '../teams/teams.js';
import { FORMATIONS } from '../teams/formations.js';
import { STADIUMS, TIMES } from '../stadium/stadium.js';
import { DIFFICULTIES, DURATIONS } from '../core/config.js';
import { settings, saveSettings, load, save } from '../core/store.js';
import { DRILLS } from '../gamemodes/training.js';
import { ROUNDS, newTournament, userTie } from '../gamemodes/tournament.js';
import { POSITIONS, ATTRS, newCareer, startSeason, standings, seasonOver, upgrade, loadCareer, saveCareer } from '../gamemodes/career.js';
import { CAMERAS } from '../camera/camera.js';
import { canVibrate } from '../controls/touch.js';
import { setVolumes, sound } from '../audio/audio.js';
import { hex } from './hud.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export class Menus {
  constructor(root, app) {
    this.root = root; this.app = app; this.stack = [];
    this.cfg = { home: 'aur', away: 'cri', formation: '', stadium: 'meridian', ...load('cfg', {}) };
    root.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el || el.disabled) return;
      sound.click();
      const [act, ...args] = el.dataset.act.split(':');
      this[act]?.(...args);
    });
    root.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.set) {
        settings[el.dataset.set] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
        saveSettings(); setVolumes(); this.app.applySettings(el.dataset.set);
      }
      if (el.dataset.field) this.draft[el.dataset.field] = el.value;
    });
  }

  show(view, ...args) { this.current = [view, args]; this.root.className = 'on'; this.root.innerHTML = this[view](...args); this.root.scrollTop = 0; }
  go(view, ...args) { if (this.current) this.stack.push(this.current); this.show(view, ...args); }
  back() { const prev = this.stack.pop(); if (prev) this.show(prev[0], ...prev[1]); else this.home(); }
  redraw() { const y = this.root.scrollTop; this.show(this.current[0], ...this.current[1]); this.root.scrollTop = y; }
  hide() { this.root.className = ''; this.root.innerHTML = ''; this.stack = []; this.current = null; }
  home() { this.stack = []; this.show('main'); }

  page(title, body, foot = '', back = true) {
    return `<div class="screen"><header>${back ? '<button class="back" data-act="back">‹ Back</button>' : ''}<h2>${title}</h2></header><div class="body">${body}</div>${foot ? `<footer>${foot}</footer>` : ''}</div>`;
  }
  main() {
    const tile = (act, title, sub, extra = '') => `<button class="tile ${extra}" data-act="${act}"><b>${title}</b><span>${sub}</span></button>`;
    return `<div class="screen home"><div class="logo"><em>STREET TO STADIUM</em><h1>APEX<i>ELEVEN</i></h1></div>
      <div class="tiles">${tile('play', 'PLAY', 'Instant kick-off', 'hero')}${tile('open:quick', 'Quick Match', 'Pick teams and stadium')}${tile('open:tournament', 'Tournament', 'Eight-team knockout')}
      ${tile('open:career', 'Career', 'Your player, your season')}${tile('open:shootout', 'Penalty Shootout', 'Best of five')}${tile('open:training', 'Training', 'Five drills')}
      ${tile('open:practice', 'Practice Match', 'No clock, no offside')}${tile('open:settings', 'Settings', 'Graphics, controls, sound')}</div></div>`;
  }
  open(view) {
    if (view === 'career') { this.cdata = loadCareer(); this.draft = { name: 'Alex Vega', role: 'ST', num: '10', teamId: this.cfg.home, skin: 2, hair: 0, style: 0 }; }
    if (view === 'tournament') this.tour = load('tour', null);
    this.go(view);
  }
  play() { this.app.startMatch(this.options()); }
  options(extra = {}) {
    const c = this.cfg, home = teamById(c.home), away = teamById(c.away);
    return { home, away, formations: [c.formation || home.formation, away.formation], stadium: c.stadium, ...extra };
  }
  store() { save('cfg', this.cfg); }

  // ---------- shared pickers ----------
  teamCard(key, label) {
    const t = teamById(this.cfg[key]);
    const bar = (n, v) => `<div class="stat"><span>${n}</span><i><u style="width:${v}%"></u></i><b>${v}</b></div>`;
    return `<div class="team"><small>${label}</small><div class="row"><button data-act="cycle:${key}:-1">‹</button>
      <div class="badge" style="--a:${hex(t.primary)};--b:${hex(t.secondary)}">${t.short}</div><button data-act="cycle:${key}:1">›</button></div>
      <h3>${t.name}</h3><div class="ovr">${overall(t)} OVR</div>${bar('ATT', t.attack)}${bar('MID', t.midfield)}${bar('DEF', t.defence)}${bar('GK', t.goalkeeping)}</div>`;
  }
  cycle(key, d) {
    let i = TEAMS.findIndex((t) => t.id === this.cfg[key]);
    const other = key === 'home' ? this.cfg.away : this.cfg.home;
    do { i = (i + +d + TEAMS.length) % TEAMS.length; } while (TEAMS[i].id === other);
    this.cfg[key] = TEAMS[i].id;
    if (key === 'home') this.cfg.formation = '';
    this.store(); this.redraw();
  }
  chips(name, items, value) {
    return `<div class="opt"><label>${name}</label><div class="chips">${items.map(([v, text, act]) => `<button class="${String(v) === String(value) ? 'sel' : ''}" data-act="${act}:${v}">${text}</button>`).join('')}</div></div>`;
  }
  set(k, v) { if (k === 'duration') v = +v; settings[k] = v; saveSettings(); this.app.applySettings(k); this.redraw(); }
  difficulty(v) { this.set('difficulty', v); }
  duration(v) { this.set('duration', v); }
  time(v) { this.set('time', v); }
  camera(v) { this.set('camera', v); }
  quality(v) { this.set('quality', v); }
  stadium(v) { this.cfg.stadium = v; this.store(); this.redraw(); }
  formation(v) { this.cfg.formation = v; this.store(); this.redraw(); }
  matchOptions(full = true) {
    return this.chips('Difficulty', Object.entries(DIFFICULTIES).map(([k, d]) => [k, d.label, 'difficulty']), settings.difficulty)
      + (full ? this.chips('Match length', DURATIONS.map((d) => [d, d + ' min', 'duration']), settings.duration) : '')
      + this.chips('Stadium', STADIUMS.map((s) => [s.id, s.name, 'stadium']), this.cfg.stadium)
      + this.chips('Time of day', Object.keys(TIMES).map((t) => [t, cap(t), 'time']), settings.time);
  }

  // ---------- modes ----------
  quick() {
    return this.page('Quick Match', `<div class="versus">${this.teamCard('home', 'YOU')}<div class="vs">VS</div>${this.teamCard('away', 'OPPONENT')}</div>${this.matchOptions()}`,
      `<button data-act="go:squad">Formation &amp; squad</button><button class="primary" data-act="play">Kick off</button>`);
  }
  squad() {
    const t = teamById(this.cfg.home), f = this.cfg.formation || t.formation, { starters, subs } = lineup(t, f);
    const dots = starters.map((p, i) => { const s = FORMATIONS[f][i]; return `<div class="dot" style="left:${50 + s.z * 40}%;bottom:${4 + s.x * 112}%"><b>${p.num}</b><span>${p.name.split(' ').pop()}</span></div>`; }).join('');
    const rows = (list) => list.map((p) => `<tr><td>${p.num}</td><td>${p.name}</td><td>${p.role}</td><td>${p.attrs.pace}</td><td>${p.attrs.shooting}</td><td>${p.attrs.passing}</td><td>${p.attrs.defending}</td></tr>`).join('');
    const head = '<tr><th>#</th><th>Name</th><th>Pos</th><th>PAC</th><th>SHO</th><th>PAS</th><th>DEF</th></tr>';
    return this.page(`${t.name} · Formation`, `${this.chips('Formation', Object.keys(FORMATIONS).map((k) => [k, k, 'formation']), f)}
      <div class="mini">${dots}</div><h4>Starting eleven</h4><table>${head}${rows(starters)}</table><h4>Substitutes</h4><table>${head}${rows(subs)}</table>`);
  }
  practice() {
    return this.page('Practice Match', `<p>Free play with no clock and no offside. Leave from the pause menu.</p><div class="versus">${this.teamCard('home', 'YOU')}<div class="vs">VS</div>${this.teamCard('away', 'OPPONENT')}</div>${this.matchOptions(false)}`,
      '<button class="primary" data-act="startPractice">Start</button>');
  }
  startPractice() { this.app.startMatch(this.options({ kind: 'practice' })); }
  shootout() {
    return this.page('Penalty Shootout', `<p>Shooting: stick aims, hold SHOOT for power. In goal: push the stick to the side you want to dive before the kick.</p>
      <div class="versus">${this.teamCard('home', 'YOU')}<div class="vs">VS</div>${this.teamCard('away', 'OPPONENT')}</div>${this.matchOptions(false)}`,
      '<button class="primary" data-act="startShootout">Start shootout</button>');
  }
  startShootout() { this.app.startShootout(this.options()); }
  training() {
    const best = load('best', {});
    return this.page('Training', `<div class="tiles">${Object.entries(DRILLS).map(([k, d]) => `<button class="tile" data-act="startDrill:${k}"><b>${d.name}</b><span>${d.goal}</span><em>${best[k] != null ? 'Best: ' + (k === 'dribbling' ? best[k].toFixed(1) + ' s' : best[k]) : ''}</em></button>`).join('')}</div>`);
  }
  startDrill(k) { this.app.startDrill(k, this.options()); }

  tournament() {
    const t = this.tour;
    if (!t) return this.page('Tournament', `<p>Quarter-final, semi-final and final. A drawn tie goes to penalties.</p><div class="versus">${this.teamCard('home', 'YOUR TEAM')}</div>${this.matchOptions()}`,
      '<button class="primary" data-act="newCup">Draw the bracket</button>');
    const name = (id) => `<span class="${id === t.user ? 'me' : ''}">${teamById(id).name}</span>`;
    const bracket = ROUNDS.map((r, i) => `<div class="round"><h4>${r}</h4>${(t.rounds[i] || []).map((m) => `<div class="tie">${name(m.a)}<b>${m.score ? `${m.score[0]}–${m.score[1]}${m.pens ? ` (${m.pens[0]}–${m.pens[1]} p)` : ''}` : 'v'}</b>${name(m.b)}</div>`).join('') || '<div class="tie">To be decided</div>'}</div>`).join('');
    const tie = !t.out && !t.champion && userTie(t);
    const note = t.champion ? `<h3 class="champ">${teamById(t.champion).name} are champions${t.champion === t.user ? ' 🏆' : ''}</h3>` : t.out ? '<h3>You have been knocked out.</h3>' : '';
    return this.page('Tournament', note + `<div class="bracket">${bracket}</div>`,
      `<button data-act="resetCup">New tournament</button>${tie ? `<button class="primary" data-act="playCup">Play ${ROUNDS[t.round].replace('s', '')}</button>` : ''}`);
  }
  newCup() { this.tour = newTournament(this.cfg.home); save('tour', this.tour); this.redraw(); }
  resetCup() { this.tour = null; save('tour', null); this.redraw(); }
  playCup() {
    const t = this.tour, tie = userTie(t), opp = tie.a === t.user ? tie.b : tie.a, home = teamById(t.user);
    this.app.startMatch(this.options({ home, away: teamById(opp), formations: [this.cfg.formation || home.formation, teamById(opp).formation], kind: 'tournament', tour: t }));
  }

  career() {
    const c = this.cdata;
    if (!c) {
      const d = this.draft;
      const sw = (key, list) => `<div class="chips">${list.map((v, i) => `<button class="swatch ${+d[key] === i ? 'sel' : ''}" style="background:${hex(v)}" data-act="look:${key}:${i}"></button>`).join('')}</div>`;
      return this.page('Create your player', `<div class="opt"><label>Name</label><input data-field="name" maxlength="18" value="${esc(d.name)}"></div>
        <div class="opt"><label>Shirt number</label><input data-field="num" type="number" min="1" max="99" value="${esc(d.num)}"></div>
        ${this.chips('Position', POSITIONS.map((p) => [p, p, 'pos']), d.role)}<div class="opt"><label>Skin</label>${sw('skin', SKIN)}</div><div class="opt"><label>Hair colour</label>${sw('hair', HAIR)}</div>
        ${this.chips('Hair style', ['Crop', 'Buzz', 'Long', 'Tuft'].map((n, i) => [i, n, 'style']), d.style)}<div class="versus">${this.teamCard('home', 'CLUB')}</div>`,
        '<button class="primary" data-act="createCareer">Start career</button>');
    }
    const p = c.player, table = standings(c), over = seasonOver(c);
    const rows = table.map((r, i) => `<tr class="${r.id === c.teamId ? 'me' : ''}"><td>${i + 1}</td><td>${teamById(r.id).name}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga}</td><td>${r.pts}</td></tr>`).join('');
    const attrs = ATTRS.map((a) => `<div class="stat"><span>${a.slice(0, 3).toUpperCase()}</span><i><u style="width:${p.attrs[a]}%"></u></i><b>${p.attrs[a]}</b><button data-act="train:${a}" ${c.points < 1 ? 'disabled' : ''}>+</button></div>`).join('');
    const last = c.last ? `<p>Last match: ${c.last.score[0]}–${c.last.score[1]} v ${teamById(c.last.opp).name} · ${c.last.goals} goals, ${c.last.assists} assists · +${c.last.xp} XP</p>` : '';
    return this.page(`${esc(p.name)} · ${p.role} #${p.num}`, `${over ? `<h3 class="champ">Season ${c.season} over: ${teamById(table[0].id).name} won the league.</h3>` : `<p>Season ${c.season}, match ${c.week + 1} of ${c.fixtures.length}: next opponent <b>${teamById(c.fixtures[c.week]).name}</b></p>`}${last}
      <p>This season: ${c.apps} apps · ${c.goals} goals · ${c.assists} assists &nbsp;|&nbsp; Career: ${c.total.apps} apps · ${c.total.goals} goals · ${c.total.titles} titles</p>
      <h4>Attributes · ${c.points} skill points · XP ${c.xp}/100</h4>${attrs}
      ${this.chips('You control', [['1', 'Only my player', 'control'], ['0', 'Whole team', 'control']], c.wholeTeam ? '0' : '1')}
      ${this.matchOptions()}<h4>League table</h4><table><tr><th></th><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr>${rows}</table>`,
      `<button data-act="deleteCareer">Delete career</button>${over ? '<button class="primary" data-act="nextSeason">Next season</button>' : '<button class="primary" data-act="playCareer">Play match</button>'}`);
  }
  pos(v) { this.draft.role = v; this.redraw(); }
  style(v) { this.draft.style = +v; this.redraw(); }
  look(k, v) { this.draft[k] = +v; this.redraw(); }
  createCareer() {
    const d = this.draft;
    this.cdata = newCareer({ name: d.name.trim() || 'Alex Vega', role: d.role, num: Math.max(1, Math.min(99, parseInt(d.num, 10) || 10)), teamId: this.cfg.home, look: { skin: d.skin, hair: d.hair, style: d.style, height: 1 } });
    saveCareer(this.cdata); this.redraw();
  }
  train(a) { if (upgrade(this.cdata, a)) { saveCareer(this.cdata); this.redraw(); } }
  control(v) { this.cdata.wholeTeam = v === '0'; saveCareer(this.cdata); this.redraw(); }
  nextSeason() { this.cdata.season++; startSeason(this.cdata); saveCareer(this.cdata); this.redraw(); }
  deleteCareer() { if (confirm('Delete this career?')) { this.cdata = null; saveCareer(null); this.redraw(); } }
  playCareer() {
    const c = this.cdata, home = teamById(c.teamId), away = teamById(c.fixtures[c.week]);
    this.app.startMatch(this.options({ home, away, formations: [home.formation, away.formation], kind: 'career', career: c, locked: c.wholeTeam ? null : c.player, addPlayer: c.player }));
  }

  settings() {
    const range = (k, text, min, max, step) => `<div class="opt"><label>${text}</label><input type="range" data-set="${k}" min="${min}" max="${max}" step="${step}" value="${settings[k]}"></div>`;
    return this.page('Settings', `${this.chips('Graphics', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([v, t]) => [v, t, 'quality']), settings.quality)}
      ${this.chips('Camera', Object.entries(CAMERAS).map(([k, v]) => [k, v, 'camera']), settings.camera)}
      ${range('opacity', 'Button opacity', 0.25, 1, 0.05)}${range('size', 'Button size', 0.75, 1.3, 0.05)}${range('sound', 'Sound volume', 0, 1, 0.05)}${range('music', 'Music volume', 0, 1, 0.05)}
      <div class="opt"><label>Vibration</label><input type="checkbox" data-set="vibration" ${settings.vibration ? 'checked' : ''} ${canVibrate() ? '' : 'disabled'}>${canVibrate() ? '' : '<small>This browser does not support vibration (iPhone Safari included).</small>'}</div>
      <h4>How to play</h4><p>Left thumb: move. SPRINT: run. Tap PASS, THROUGH, LOB or SHOOT; hold longer for more power. FINESSE curls a shot. SHIELD protects the ball. Without the ball: TACKLE, SLIDE, hold PRESS for a second defender, SWITCH player.</p>
      <p>Keyboard: WASD or arrows, Shift sprint, J pass, I through, K shoot, L lob, U finesse, Space switch.</p>`);
  }
}
