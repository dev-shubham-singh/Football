import * as THREE from '../../vendor/three.module.min.js';
import { RESTART_LABEL } from '../gameplay/rules.js';
import { PITCH } from '../core/config.js';

export const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export class Hud {
  constructor(root) {
    root.innerHTML = `
      <div class="score"><span class="chip c0"></span><b class="t0"></b><strong class="num"></strong><b class="t1"></b><span class="chip c1"></span><time></time></div>
      <div class="objective"></div>
      <div class="tag"><span></span><i><u></u></i></div>
      <div class="banner"></div>
      <div class="big"><b></b><small></small></div>
      <canvas class="radar" width="168" height="110"></canvas>
      <button class="pause" aria-label="Pause">II</button>`;
    this.root = root;
    const q = (s) => root.querySelector(s);
    this.el = { score: q('.score'), t0: q('.t0'), t1: q('.t1'), num: q('.num'), time: q('time'), tag: q('.tag'), name: q('.tag span'), stamina: q('.tag u'), banner: q('.banner'), big: q('.big'), objective: q('.objective') };
    this.radar = q('.radar').getContext('2d');
    this.v = new THREE.Vector3();
    this.bannerT = 0; this.bigT = 0;
  }
  setup(match, kind) {
    const [a, b] = match.teams;
    this.el.t0.textContent = a.short; this.el.t1.textContent = b.short;
    this.root.querySelector('.c0').style.background = hex(a.primary);
    this.root.querySelector('.c1').style.background = hex(b.primary);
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

  update(m, dt, camera, width, height, extra) {
    if ((this.bannerT -= dt) <= 0) this.el.banner.classList.remove('on');
    if ((this.bigT -= dt) <= 0) this.el.big.classList.remove('on');
    this.el.num.textContent = `${m.score[0]} - ${m.score[1]}`;
    const mm = Math.floor(m.clock / 60), ss = Math.floor(m.clock % 60);
    this.el.time.textContent = m.mode === 'shootout' ? 'PENS' : m.rules.timed ? `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : 'PRACTICE';
    this.el.objective.textContent = extra || '';
    const c = m.controlled;
    const behind = m.mode === 'shootout' || (m.phase === 'restart' && ['penalty', 'freekick'].includes(m.restart.type));
    this.radar.canvas.style.display = behind ? 'none' : 'block';
    if (c && !c.off && m.phase !== 'goal' && !behind) {
      this.v.set(c.x, 2.75, c.z).project(camera);
      this.el.tag.style.display = 'block';
      this.el.tag.style.transform = `translate(-50%, -100%) translate(${(this.v.x + 1) / 2 * width}px, ${(1 - this.v.y) / 2 * height}px)`;
      this.el.name.textContent = `${c.num} ${c.name.split(' ').pop()}`;
      this.el.stamina.style.width = c.stamina * 100 + '%';
    } else this.el.tag.style.display = 'none';
    const g = this.radar, W = 168, H = 110;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.strokeRect(4, 4, W - 8, H - 8);
    g.beginPath(); g.moveTo(W / 2, 4); g.lineTo(W / 2, H - 4); g.stroke();
    const X = (x) => 4 + (x + PITCH.HL) / PITCH.L * (W - 8), Y = (z) => 4 + (z + PITCH.HW) / PITCH.W * (H - 8);
    for (const p of m.players) {
      if (p.off) continue;
      g.fillStyle = p === c ? '#37f0ff' : hex(p.team === 0 ? m.teams[0].primary : m.teams[1].primary === m.teams[0].primary ? m.teams[1].secondary : m.teams[1].primary);
      g.beginPath(); g.arc(X(p.x), Y(p.z), p === c ? 4 : 3, 0, 7); g.fill();
    }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(X(m.ball.x), Y(m.ball.z), 2.5, 0, 7); g.fill();
  }
}
