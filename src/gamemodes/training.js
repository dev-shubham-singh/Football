import { setupRestart } from '../gameplay/rules.js';
import { placeBall } from '../physics/ball.js';
import { setState } from '../players/player.js';
import { PITCH } from '../core/config.js';

export const DRILLS = {
  passing:   { name: 'Passing', goal: 'Pass to the marked teammate. 10 targets.', attempts: 10 },
  shooting:  { name: 'Shooting', goal: 'Score past the keeper from range. 10 balls.', attempts: 10 },
  dribbling: { name: 'Dribbling', goal: 'Take the ball through every gate as fast as you can.', attempts: 8 },
  freekick:  { name: 'Free Kicks', goal: 'Beat the wall and the keeper. 5 kicks.', attempts: 5 },
  penalty:   { name: 'Penalties', goal: 'Stick to aim, hold SHOOT for power. 5 kicks.', attempts: 5 },
};
const rnd = (a, b) => a + Math.random() * (b - a);

export class Drill {
  constructor(match, key) {
    this.m = match; this.key = key; this.def = DRILLS[key];
    match.rules.passive = true;
    this.score = 0; this.tries = 0; this.time = 0; this.done = false; this.wait = 0;
    this.gates = []; this.target = null;
    this.hero = match.players[9];
    this.next();
  }
  only(list) { for (const p of this.m.players) p.off = !list.includes(p); }
  put(p, x, z, face = 0) { Object.assign(p, { x, z, vx: 0, vz: 0, face, cool: 0 }); setState(p, 'run'); }
  give(p, x, z) {
    const m = this.m;
    placeBall(m.ball, x + Math.cos(p.face) * 0.6, z + Math.sin(p.face) * 0.6);
    m.phase = 'play'; m.offsideFlag = null; m.pending = null; m.intended = null; m.shot = null;
    m.owner = p; m.lastTouch = p; m.controlled = p;
  }
  next() {
    const m = this.m, p = this.hero;
    this.live = 0;
    if (this.key === 'passing') {
      const mates = [m.players[5], m.players[6], m.players[7], m.players[10]];
      if (!this.started) {
        this.only([p, ...mates]);
        const spots = [[0, -16], [18, -9], [16, 14], [-4, 15]];
        mates.forEach((q, i) => this.put(q, spots[i][0], spots[i][1], Math.atan2(-spots[i][1], 4 - spots[i][0])));
        this.put(p, 0, 0); this.give(p, 0, 0);
      }
      const others = [p, ...mates].filter((q) => q !== m.owner && q !== this.target);
      this.target = others[(Math.random() * others.length) | 0];
    } else if (this.key === 'shooting') {
      this.only([p, m.players[11]]);
      const x = PITCH.HL - rnd(15, 25), z = rnd(-15, 15);
      this.put(p, x, z, Math.atan2(-z, PITCH.HL - x));
      this.put(m.players[11], PITCH.HL - 1.5, 0, Math.PI);
      this.give(p, x, z);
    } else if (this.key === 'dribbling') {
      if (!this.started) {
        this.only([p]);
        this.gates = [[-20, 0], [-12, -8], [-3, 3], [6, -6], [14, 6], [22, -3], [28, 8], [34, 0]].map(([x, z]) => ({ x, z }));
        this.put(p, -28, 0); this.give(p, -28, 0);
      }
      this.target = this.gates[this.score];
    } else {
      this.only(m.players);
      for (const q of m.players) { q.off = false; }
      if (this.key === 'penalty') setupRestart(m, 'penalty', 0);
      else setupRestart(m, 'freekick', 0, PITCH.HL - rnd(20, 27), rnd(-13, 13));
      const keep = [m.restart.taker, m.players[11], ...(this.key === 'freekick' ? m.wall || [] : [])];
      this.only(keep);
      m.controlled = m.restart.taker;
    }
    this.started = true;
  }
  finishAttempt(ok) {
    if (ok) this.score++;
    this.tries++;
    this.m.emit(ok ? 'drillGood' : 'drillBad');
    this.wait = 1.6;
  }
  update(dt, events) {
    if (this.done) return;
    const m = this.m;
    this.time += dt;
    if (this.key === 'passing' && !this.passer) {
      // Recover a ball that ran away between attempts.
      this.idle = m.owner ? 0 : (this.idle || 0) + dt;
      if (m.phase === 'dead' || this.idle > 3) { let p = m.controlled || this.hero; if (p === this.target) p = this.passer || this.hero; if (p === this.target) this.target = m.players[5] === p ? m.players[6] : m.players[5]; this.give(p, p.x, p.z); this.idle = 0; }
    }
    if (this.wait > 0) {
      if ((this.wait -= dt) <= 0) {
        if (this.tries >= this.def.attempts) { this.done = true; m.emit('drillDone'); }
        else this.next();
      }
      return;
    }
    if (this.key === 'dribbling') {
      const g = this.target;
      if (m.owner === this.hero && Math.hypot(this.hero.x - g.x, this.hero.z - g.z) < 2.2) {
        this.score++; this.tries++; m.emit('drillGood');
        if (this.score >= this.gates.length) { this.done = true; m.emit('drillDone'); }
        else this.target = this.gates[this.score];
      }
      if (events.some((e) => e.type === 'drillOut') || m.phase === 'dead') this.give(this.hero, this.hero.x * 0.9, this.hero.z * 0.9);
      return;
    }
    if (this.key === 'passing') {
      if (this.wait <= 0 && events.some((e) => e.type === 'kick') && !this.passer) { this.passer = m.lastTouch; this.live = 0; }
      if (!this.passer) return;
      this.live += dt;
      const ok = m.owner === this.target;
      const stopped = !m.owner && this.live > 0.5 && Math.hypot(m.ball.vx, m.ball.vz) < 0.5;
      const wrong = m.owner && m.owner !== this.passer && !ok;
      if (ok || stopped || wrong || this.live > 6 || events.some((e) => e.type === 'drillOut')) {
        if (!ok) { let p = m.owner || this.passer; if (p === this.target) p = this.passer; this.give(p, p.x, p.z); }
        this.passer = null;
        this.finishAttempt(ok);
      }
      return;
    }
    if (m.phase === 'restart') return;
    if (events.some((e) => e.type === 'shot' || e.type === 'kick') && !this.live) this.live = 0.001;
    if (!this.live) return;
    this.live += dt;
    if (events.some((e) => e.type === 'goal')) this.finishAttempt(true);
    else if (events.some((e) => e.type === 'save' || e.type === 'drillOut') || this.live > 4) this.finishAttempt(false);
  }
}
