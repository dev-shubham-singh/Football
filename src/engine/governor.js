// Frame pacing and adaptive quality. Browsers do not expose temperature, so this works
// only from measured frame intervals. Pure logic: tests/governor.mjs runs it in Node.

/** Decides which animation frames to draw, so 90/120 Hz screens do not do double work. */
export class Limiter {
  constructor() { this.next = 0; }
  ready(now, fps) {
    const gap = 1000 / fps;
    if (now < this.next - 3) return false;   // tolerance for vsync jitter
    this.next = now - this.next > gap ? now + gap : this.next + gap;
    return true;
  }
}

/** Steps quality down when frames are late, and cautiously back up when they are steady. */
export class Governor {
  constructor(levels) {
    this.levels = levels; this.level = 0;
    this.sum = 0; this.n = 0; this.late = 0; this.good = 0; this.wait = 12; this.sinceUp = 99;
    this.trial = null; this.locked = 0; this.fps = 60;
  }
  /** dt: seconds since the previous drawn frame. Returns true when the level changed. */
  sample(dt, target = 60) {
    if (dt <= 0 || dt > 0.25) return false;   // a stall or a return from the background
    this.sum += dt; this.n++;
    if (dt > 1.5 / target) this.late++;
    if (this.sum < 2) return false;
    const fps = this.n / this.sum, lateShare = this.late / this.n;
    this.fps = fps; this.sinceUp += this.sum; this.locked -= this.sum;
    const span = this.sum;
    this.sum = this.n = this.late = 0;
    if (this.trial) {
      // If lowering quality bought nothing (e.g. iOS Low Power Mode caps the rate), undo it.
      const t = this.trial; this.trial = null;
      if (fps < t.fps + 3) { this.level = t.level; this.locked = 60; return true; }
    }
    const bad = fps < target * 0.86 || lateShare > 0.12;
    if (bad) {
      this.good = 0;
      if (this.locked > 0 || this.level >= this.levels - 1) return false;
      if (this.sinceUp < 10) this.wait = Math.min(120, this.wait * 2);   // that upgrade was too much
      this.trial = { fps, level: this.level };
      this.level++;
      return true;
    }
    this.good = fps > target * 0.96 && lateShare < 0.03 ? this.good + span : 0;
    if (this.level > 0 && this.good >= this.wait) { this.level--; this.good = 0; this.sinceUp = 0; return true; }
    return false;
  }
}
