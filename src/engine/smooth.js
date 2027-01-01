// Render interpolation: remember positions before each physics step, draw part-way between,
// then put the true state back. No allocations after construction.
const TAU = Math.PI * 2;

export class Smoother {
  constructor() { this.prev = new Float64Array(23 * 3); this.cur = new Float64Array(23 * 3); this.match = null; }
  record(m) {
    const a = this.prev;
    this.match = m;
    for (let i = 0; i < 22; i++) { const p = m.players[i]; a[i * 3] = p.x; a[i * 3 + 1] = p.z; a[i * 3 + 2] = p.face; }
    a[66] = m.ball.x; a[67] = m.ball.y; a[68] = m.ball.z;
  }
  blend(m, k) {
    const a = this.prev, c = this.cur;
    if (this.match !== m) this.record(m);
    for (let i = 0; i < 22; i++) {
      const p = m.players[i], j = i * 3;
      c[j] = p.x; c[j + 1] = p.z; c[j + 2] = p.face;
      // A large jump is a restart or substitution: show it as it is.
      if (Math.abs(p.x - a[j]) + Math.abs(p.z - a[j + 1]) > 1) continue;
      p.x = a[j] + (p.x - a[j]) * k; p.z = a[j + 1] + (p.z - a[j + 1]) * k;
      let d = (p.face - a[j + 2]) % TAU;
      if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
      p.face = a[j + 2] + d * k;
    }
    const b = m.ball;
    c[66] = b.x; c[67] = b.y; c[68] = b.z;
    if (Math.abs(b.x - a[66]) + Math.abs(b.z - a[68]) < 2) { b.x = a[66] + (b.x - a[66]) * k; b.y = a[67] + (b.y - a[67]) * k; b.z = a[68] + (b.z - a[68]) * k; }
  }
  restore(m) {
    const c = this.cur;
    for (let i = 0; i < 22; i++) { const p = m.players[i], j = i * 3; p.x = c[j]; p.z = c[j + 1]; p.face = c[j + 2]; }
    m.ball.x = c[66]; m.ball.y = c[67]; m.ball.z = c[68];
  }
}
