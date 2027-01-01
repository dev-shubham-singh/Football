import { RESTART_LABEL } from '../gameplay/rules.js';
import { PITCH } from '../core/config.js';
import { crest } from './art.js';

export const hex = (n) => '#' + n.toString(16).padStart(6, '0');

/** Write a DOM property only when it differs: idle HUD frames cost no layout work. */
function set(obj, key, value) {
  const seen = obj._seen ??= {};
  if (seen[key] !== value) { seen[key] = value; obj[key] = value; }
}

export class Hud {
  constructor(root) {
    root.innerHTML = `
      <div class="score"><b class="t0"></b><strong class="num"></strong><b class="t1"></b><time></time></div>
      <div class="card"><span class="emblem"></span><div><b></b><i><u></u></i></div></div>
      <div class="card two"><span class="emblem"></span><div><b></b><i><u></u></i></div></div>
      <div class="live">APEX XI<small>LIVE</small></div>
      <div class="objective"></div>
      <div class="banner"></div>
      <div class="big"><b></b><small></small></div>
      <canvas class="radar" width="168" height="110"></canvas>
      <button class="pause" aria-label="Pause">II</button>`;
    this.root = root;
    const q = (s) => root.querySelector(s);
    this.el = { score: q('.score'), t0: q('.t0'), t1: q('.t1'), num: q('.num'), time: q('time'), card: q('.card'), badge: q('.card .emblem'), name: q('.card b'), stamina: q('.card u'), two: q('.card.two'), badge2: q('.card.two .emblem'), name2: q('.card.two b'), stamina2: q('.card.two u'), live: q('.live'), banner: q('.banner'), big: q('.big'), objective: q('.objective') };
    this.radar = q('.radar').getContext('2d');
    this.bannerT = 0; this.bigT = 0; this.radarT = 0;
  }
  setup(match, kind) {
    const [a, b] = match.teams;
    this.el.t0.textContent = a.short; this.el.t1.textContent = b.short;
    for (const [el, t] of [[this.el.t0, a], [this.el.t1, b]]) {
      el.style.background = hex(t.primary);
      const c = t.primary, light = ((c >> 16) * 0.3 + ((c >> 8) & 255) * 0.6 + (c & 255) * 0.1) > 150;
      el.style.color = light ? '#10132a' : '#fff';
    }
    this.el.badge.innerHTML = crest(match.teams[match.local]);
    this.el.badge2.innerHTML = crest(match.teams[1 - match.local]);
    this.split = false;   // two people on this screen: show both player cards
    this.el.score.style.display = kind === 'training' ? 'none' : 'flex';
    this.el.objective.textContent = '';
    this.el.banner.classList.remove('on'); this.el.big.classList.remove('on');
  }
  banner(text, t = 2) { this.el.banner.textContent = text; this.el.banner.classList.add('on'); this.bannerT = t; }
  big(title, sub = '', t = 3.5) { this.el.big.querySelector('b').textContent = title; this.el.big.querySelector('small').textContent = sub; this.el.big.classList.add('on'); this.bigT = t; }

  onEvent(e, m) {
    if (e.type === 'goal') this.big('GOAL!', `${e.name || ''}${e.ownGoal ? ' (own goal)' : ''}  ${e.minute}'${e.assist ? ' · assist ' + e.assist : ''}`);
    else if (e.type === 'restart' && !['kickoff'].includes(e.kind) && !m.rules.drill) this.banner(`${RESTART_LABEL[e.kind]} · ${m.teams[e.team].name}`);
    else if (e.type === 'offside') this.banner('OFFSIDE', 1.8);
    else if (e.type === 'foul') this.banner(`${e.penalty ? 'PENALTY!' : 'FOUL'}${e.card ? ` · ${e.card.toUpperCase()} CARD · ${e.name}` : ''}`, 2.4);
    else if (e.type === 'save' && m.mode === 'shootout') this.big('SAVED!', '', 1.6);
    else if (e.type === 'noGoal') this.banner('NO GOAL', 1.6);
    else if (e.type === 'drillGood') this.banner('NICE!', 1.2);
    else if (e.type === 'drillBad') this.banner('MISSED', 1.2);
    else if (e.type === 'sub') this.banner('SUBSTITUTION', 1.5);
  }

  update(m, dt, extra) {
    if ((this.bannerT -= dt) <= 0) this.el.banner.classList.remove('on');
    if ((this.bigT -= dt) <= 0) this.el.big.classList.remove('on');
    set(this.el.num, 'textContent', `${m.score[0]} - ${m.score[1]}`);
    const mm = Math.floor(m.clock / 60), ss = Math.floor(m.clock % 60);
    set(this.el.time, 'textContent', m.mode === 'shootout' ? 'PENS' : m.rules.timed ? `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : 'PRACTICE');
    set(this.el.objective, 'textContent', extra || '');
    const c = m.controlledBy(m.local), other = m.controlledBy(1 - m.local);
    const behind = m.mode === 'shootout' || (m.phase === 'restart' && ['penalty', 'freekick'].includes(m.restart.type));
    set(this.radar.canvas.style, 'display', behind ? 'none' : 'block');
    const closeUp = m.phase === 'goal' && m.goalT > 1.1 && (m.mode === 'match' || m.mode === 'practice');
    set(this.el.live.style, 'display', closeUp ? 'block' : 'none');
    document.body.classList.toggle('closeup', closeUp);
    if (closeUp) set(this.radar.canvas.style, 'display', 'none');
    set(this.el.card.style, 'display', c && !c.off && !closeUp ? 'flex' : 'none');
    const show2 = this.split && other && !other.off && !closeUp;
    set(this.el.two.style, 'display', show2 ? 'flex' : 'none');
    if (show2) { set(this.el.name2, 'textContent', `P2  ${other.num}  ${other.name.split(' ').pop().toUpperCase()}`); set(this.el.stamina2.style, 'width', other.stamina * 100 + '%'); }
    if (c) { set(this.el.name, 'textContent', `${c.num}  ${c.name.split(' ').pop().toUpperCase()}`); set(this.el.stamina.style, 'width', c.stamina * 100 + '%'); }
    if ((this.radarT -= dt) > 0) return;
    this.radarT = 1 / 15;
    const g = this.radar, W = 168, H = 110;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.strokeRect(4, 4, W - 8, H - 8);
    g.beginPath(); g.moveTo(W / 2, 4); g.lineTo(W / 2, H - 4); g.stroke();
    const X = (x) => 4 + (x + PITCH.HL) / PITCH.L * (W - 8), Y = (z) => 4 + (z + PITCH.HW) / PITCH.W * (H - 8);
    for (const p of m.players) {
      if (p.off) continue;
      g.fillStyle = p === c ? '#37f0ff' : p === other ? '#ff9b2f' : hex(p.team === 0 ? m.teams[0].primary : m.teams[1].primary === m.teams[0].primary ? m.teams[1].secondary : m.teams[1].primary);
      g.beginPath(); g.arc(X(p.x), Y(p.z), p === c || p === other ? 4 : 3, 0, 7); g.fill();
    }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(X(m.ball.x), Y(m.ball.z), 2.5, 0, 7); g.fill();
  }
}
