import { setupRestart } from '../gameplay/rules.js';

/** Five kicks each, then sudden death. */
export class Shootout {
  constructor(match, first = 0) {
    this.m = match; this.m.rules.passive = true;
    this.kicks = [[], []]; this.turn = first; this.first = first; this.winner = null;
    this.order = [0, 1].map((t) => match.players.filter((p) => p.team === t && !p.off && p.slot.role !== 'GK').sort((a, b) => b.attrs.shooting - a.attrs.shooting));
    this.setup();
  }
  setup() {
    const m = this.m, t = this.turn;
    m.dir = t === 0 ? [1, -1] : [-1, 1]; // both teams shoot at the +x goal
    setupRestart(m, 'penalty', t);
    const taker = this.order[t][this.kicks[t].length % this.order[t].length];
    const old = m.restart.taker;
    const spot = { x: old.x, z: old.z, face: old.face };
    if (old !== taker) Object.assign(old, { x: taker.x, z: taker.z });
    Object.assign(taker, spot);
    m.restart.taker = taker;
    let i = 0;
    for (const p of m.players) {
      if (p === taker || p === m.players[(1 - t) * 11] || p.off) continue;
      const a = (i++ / 20) * Math.PI * 2;
      p.x = Math.cos(a) * 8; p.z = Math.sin(a) * 8; p.face = 0;
    }
    m.controlled = m.userSide === t ? taker : null;
    this.result = null; this.wait = 0; this.live = 0;
  }
  score(t) { return this.kicks[t].filter(Boolean).length; }

  /** Call after match.update with the events it produced. */
  update(dt, events) {
    if (this.winner !== null) return;
    const m = this.m;
    if (this.result === null) {
      if (m.phase === 'restart') return;
      this.live += dt;
      let r = null;
      for (const e of events) {
        if (e.type === 'goal') r = true;
        else if (r === null && ['save', 'drillOut', 'woodworkOut'].includes(e.type)) r = false;
      }
      const slow = this.live > 0.8 && Math.hypot(m.ball.vx, m.ball.vz) < 1.5;
      if (r === null && (this.live > 3 || slow)) r = false;
      if (r !== null) {
        this.result = r; this.wait = 2.2;
        this.kicks[this.turn].push(r);
        m.score = [this.score(0), this.score(1)];
        if (!r) m.emit('noGoal');
      }
      return;
    }
    if ((this.wait -= dt) > 0) return;
    const w = this.decided();
    if (w !== null) { this.winner = w; m.phase = 'full'; m.emit('whistle', { kind: 'full' }); m.emit('shootoutEnd', { winner: w }); return; }
    this.turn = 1 - this.turn;
    this.setup();
  }
  decided() {
    const [a, b] = [this.score(0), this.score(1)], [na, nb] = [this.kicks[0].length, this.kicks[1].length];
    if (na <= 5 && nb <= 5) {
      if (a > b + (5 - nb)) return 0;
      if (b > a + (5 - na)) return 1;
      if (na === 5 && nb === 5 && a !== b) return a > b ? 0 : 1;
      return null;
    }
    return na === nb && a !== b ? (a > b ? 0 : 1) : null;
  }
}
