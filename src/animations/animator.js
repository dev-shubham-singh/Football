import { clamp, damp, len } from '../core/math.js';

const NAMES = ['hips', 'spine', 'chest', 'neck', 'armL', 'foreL', 'armR', 'foreR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const zero = () => Object.fromEntries(NAMES.map((n) => [n, [0, 0, 0]]));
const ease = (t) => t * t * (3 - 2 * t);

/** Procedural skeletal animation: builds a target pose from the player state and blends toward it. */
export class Animator {
  constructor(model, seed) { this.m = model; this.drive = 0; this.phase = seed % 1; this.t = seed * 3; this.last = -1; this.since = 0; this.prevFace = 0; this.lean = 0; this.pose = zero(); this.bx = 0; this.bz = 0; this.by = 0; }

  update(p, dt) {
    if (p.anim !== this.last) { this.last = p.anim; this.since = 0; this.dur = Math.max(p.t, 0.001); }
    this.since += dt; this.t += dt;
    const speed = len(p.vx, p.vz);
    // Gait is driven by distance covered: a planted foot travels back exactly as fast
    // as the body moves forward, so it stays put on the grass.
    const scale = p.look.height;
    const heading = speed > 0.05 ? Math.atan2(p.vz, p.vx) - p.face : 0;
    const dirF = Math.cos(heading), dirS = Math.sin(heading);
    const run = clamp((speed - 1.8) / 5.5, 0, 1), move = clamp(speed / 0.7, 0, 1);
    const cycle = (1.45 + Math.max(0, speed - 2) * 0.4) * (dirF < -0.5 ? 0.75 : 1); // metres per two steps
    const reach = (0.6 + run * 0.28) * move;              // ground covered by one planted foot
    const duty = clamp((0.6 + run * 0.28) * scale / cycle, 0.18, 0.6);
    this.phase = (this.phase + dt * speed / cycle) % 1;
    const s = this.pose;
    for (const n of NAMES) s[n][0] = s[n][1] = s[n][2] = 0;
    let rollX = 0, pitch = 0, blend = 16;
    const set = (n, z, x = 0, y = 0) => { s[n][0] = x; s[n][1] = y; s[n][2] = z; };
    let lift = move * (-0.075 + run * 0.015 + (0.02 + run * 0.035) * Math.abs(Math.sin((this.phase - duty / 2) * Math.PI * 2)));

    const leg = (side, u, lateral) => {
      let along, up, toe;
      if (u < duty) {                                     // stance: planted
        const k = u / duty;
        along = reach * (0.5 - k);
        up = 0.11 * run * Math.pow(Math.abs(2 * k - 1), 3); // heel strike and push-off
        toe = -0.55 * Math.max(0, k - 0.7) / 0.3 * run;
      } else {                                            // swing: fold the knee and drive through
        const k = (u - duty) / (1 - duty);
        along = reach * (ease(k) - 0.5) - Math.sin(Math.PI * k) * (1 - k) * 0.28 * run;
        up = 0.11 * run * (1 - Math.sin(Math.PI * k)) + Math.sin(Math.PI * k) * (0.1 + run * 0.42 * (1.25 - k)) * move;
        toe = -0.5 * (1 - k) * run + 0.2 * k;
      }
      const x = along * dirF, z = along * dirS;
      const hipY = 0.93 + lift, dy = hipY - (0.09 + up);
      const d = clamp(Math.hypot(x, dy), 0.25, 0.8395);
      const bend = Math.acos(clamp(d / 0.84, -1, 1));     // two equal 0.42 m bones
      const thigh = Math.atan2(x, dy) + bend;
      set('thigh' + side, thigh, -Math.atan2(z, hipY) + lateral);
      set('shin' + side, -2 * bend);
      set('foot' + side, -(thigh - 2 * bend) + toe);
    };
    leg('R', this.phase, 0);
    leg('L', (this.phase + 0.5) % 1, 0);

    const c = Math.cos(this.phase * Math.PI * 2);
    const armSwing = (0.3 + run * 0.85) * move * (dirF < 0 ? -0.5 : 1);
    set('armR', -c * armSwing + run * 0.1, -0.12); set('armL', c * armSwing + run * 0.1, 0.12);
    set('foreR', 0.25 + run * 1.3 - c * 0.25 * run); set('foreL', 0.25 + run * 1.3 + c * 0.25 * run);
    // Lean into acceleration, sit back when braking.
    this.drive += (clamp((p.accel || 0) * 0.04, -0.3, 0.16) - this.drive) * damp(9, dt);
    set('spine', -run * 0.24 * dirF - this.drive);
    if (p.touchAnim > 0) {
      // Reach for the ball with alternate feet, only while that foot is off the ground.
      p.touchAnim -= dt;
      const side = p.foot > 0 ? 'R' : 'L', u = side === 'R' ? this.phase : (this.phase + 0.5) % 1;
      if (u >= duty || speed < 0.5) s['thigh' + side][2] += Math.sin(clamp(p.touchAnim / 0.2, 0, 1) * Math.PI) * 0.35;
    } set('chest', -run * 0.08, 0, c * 0.16 * move); set('neck', run * 0.2);
    if (speed < 0.3) {
      const breathe = Math.sin(this.t * 2.2);
      set('chest', breathe * 0.015); set('armR', 0.03, -0.14 - breathe * 0.02); set('armL', 0.03, 0.14 + breathe * 0.02);
      if (p.slot.role === 'GK') {
        set('thighR', 0.45, -0.12); set('thighL', 0.45, 0.12); set('shinR', -0.85); set('shinL', -0.85); set('footR', 0.4); set('footL', 0.4);
        set('spine', -0.35); set('neck', 0.3); set('armR', 0.55, -0.55); set('armL', 0.55, 0.55); set('foreR', 0.9); set('foreL', 0.9);
        lift = -0.13;
      }
    }
    if (p.shielding) { set('armR', 0, -0.9); set('armL', 0, 0.9); set('spine', -0.3); lift -= 0.06; }

    const k = clamp(this.since / this.dur, 0, 1);
    switch (p.state) {
      case 'kick': {
        const t = ease(k);
        set('thighR', -0.9 + t * 2.4); set('shinR', -1.5 * (1 - t) - 0.1); set('footR', -0.4);
        if (speed < 2) { set('thighL', 0.15); set('shinL', -0.3); set('footL', 0.15); } // otherwise keep striding
        set('armL', 0.2, 1.1); set('armR', -0.6, -0.5); set('chest', -0.1, 0, -0.4 + t * 0.8); set('spine', -0.1 + t * 0.2);
        blend = 30; break;
      }
      case 'header': {
        const j = Math.sin(Math.PI * k);
        lift = j * 0.5; set('spine', 0.35 - k * 0.8); set('neck', 0.3 - k * 0.7);
        set('thighR', 0.2); set('shinR', -0.9 * j); set('thighL', -0.2); set('shinL', -1.1 * j);
        set('armR', -0.4, -0.9); set('armL', -0.4, 0.9); blend = 25; break;
      }
      case 'tackle':
        set('thighR', 1.25); set('shinR', -0.2); set('thighL', -0.45); set('shinL', -0.9); set('spine', -0.45);
        set('armR', 0.2, -0.8); set('armL', 0.2, 0.8); lift = -0.2; blend = 25; break;
      case 'slide':
        pitch = 1.1; lift = -0.68; set('thighR', 0.55); set('shinR', -0.05); set('thighL', 0.1); set('shinL', -1.5);
        set('spine', -0.3); set('neck', -0.4); set('armR', -0.9, -0.7); set('armL', -0.5, 1.0); blend = 22; break;
      case 'down':
        pitch = 1.42; lift = -0.8; set('thighR', 0.5); set('shinR', -1.1); set('thighL', 0.15); set('shinL', -0.4);
        set('armR', 0.6, -0.9); set('armL', 0.2, 1.2); set('neck', -0.3); blend = 9; break;
      case 'stumble':
        set('spine', -0.65); set('armR', 1.2, -0.7); set('armL', 0.6, 0.9); set('thighR', 0.7); set('shinR', -1); blend = 14; break;
      case 'dive': {
        const side = Math.sign(p.diveZ * Math.cos(p.face)) || 1, e = ease(clamp(this.since / 0.3, 0, 1));
        rollX = side * 1.35 * e;
        lift = e * (p.diveY - 1) * 0.75;
        set('armR', 0.1, -2.85); set('armL', 0.1, 2.85); set('foreR', 0.15); set('foreL', 0.15);
        set('thighR', side < 0 ? 0.7 : 0); set('shinR', side < 0 ? -1.2 : -0.1);
        set('thighL', side > 0 ? 0.7 : 0); set('shinL', side > 0 ? -1.2 : -0.1);
        blend = 24; break;
      }
      case 'celebrate': {
        const w = Math.sin(this.t * 9);
        const style = p.id % 3;
        if (style === 0) { set('armR', 0, -2.6 + w * 0.3); set('armL', 0, 2.6 - w * 0.3); set('foreR', 0.3); set('foreL', 0.3); }
        else if (style === 1) { set('armR', 0.2, -1.5); set('armL', 0.2, 1.5); set('foreR', 0); set('foreL', 0); }
        else { set('armR', 2.7 + w * 0.3, -0.2); set('armL', -0.2, 0.3); set('foreR', 0.5); }
        if (speed < 1) lift = Math.abs(Math.sin(this.t * 6)) * 0.3;
        break;
      }
      case 'throw':
        set('armR', 3.1 - k * 1.4, -0.15); set('armL', 3.1 - k * 1.4, 0.15); set('foreR', 0.9 * (1 - k)); set('foreL', 0.9 * (1 - k));
        set('spine', 0.25 - k * 0.55); blend = 25; break;
    }

    const f = damp(blend, dt);
    // Running legs follow the gait exactly; blending would make the feet drag.
    const planted = p.state === 'run' && this.since > 0.18 && !p.shielding && !(p.slot.role === 'GK' && speed < 0.3);
    for (const n of NAMES) {
      const r = this.m.bones[n].rotation;
      const g = planted && (n.startsWith('thigh') || n.startsWith('shin') || n.startsWith('foot')) ? 1 : f;
      r.x += (s[n][0] - r.x) * g; r.y += (s[n][1] - r.y) * g; r.z += (s[n][2] - r.z) * g;
    }
    // Bank into turns.
    let turn = p.face - this.prevFace; this.prevFace = p.face;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.lean += (clamp(turn / Math.max(dt, 0.001) * speed * 0.009, -0.22, 0.22) - this.lean) * damp(8, dt);
    this.bx += (rollX + (p.state === 'run' ? this.lean : 0) - this.bx) * f;
    this.bz += (pitch - this.bz) * f;
    this.by += (lift - this.by) * (planted ? 1 : damp(22, dt));
    // Rotate the whole body about hip height so dives and slides look grounded.
    const body = this.m.body;
    body.rotation.set(this.bx, 0, this.bz);
    const H = 0.96, cz = Math.cos(this.bz), sz = Math.sin(this.bz), cx = Math.cos(this.bx), sx = Math.sin(this.bx);
    const pivot = p.state === 'dive' || p.state === 'slide' || p.state === 'down';
    body.position.set(pivot ? H * sz : 0, this.by + (pivot ? H - H * cz * cx : 0), pivot ? -H * sx : 0);
  }
}
