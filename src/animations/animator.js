import { clamp, damp, len } from '../core/math.js';
import { CLIPS } from './clips.js';

const REACH = 0.05, SLOPE = 0.24;   // extra stride beyond the fastest recording
const GAITS = [CLIPS.walk, CLIPS.jog, CLIPS.run, CLIPS.sprint];
/** Metres covered in one full stride (two steps) at a given speed. */
function strideFor(speed) {
  const first = GAITS[0], last = GAITS[GAITS.length - 1];
  if (speed <= first.speed) return 0.8 + (first.length - 0.8) * speed / first.speed;
  for (let i = 1; i < GAITS.length; i++) {
    const a = GAITS[i - 1], b = GAITS[i];
    if (speed <= b.speed) return a.length + (b.length - a.length) * (speed - a.speed) / (b.speed - a.speed);
  }
  return last.length + (speed - last.speed) * SLOPE;
}
/** Write the blended pose for this speed and phase into out; returns the hip height offset. */
function gait(out, speed, phase) {
  let a = GAITS[0], b = GAITS[0], w = 0;
  for (let i = 1; i < GAITS.length && speed > GAITS[i - 1].speed; i++) {
    a = GAITS[i - 1]; b = GAITS[i]; w = clamp((speed - a.speed) / (b.speed - a.speed), 0, 1);
  }
  const at = phase * a.frames.length, i0 = (at | 0) % a.frames.length, i1 = (i0 + 1) % a.frames.length, k = at - (at | 0);
  for (let j = 0; j < 40; j++) {
    const va = a.frames[i0][j] * (1 - k) + a.frames[i1][j] * k, vb = b.frames[i0][j] * (1 - k) + b.frames[i1][j] * k;
    out[j] = va + (vb - va) * w;
  }
  return out[39];
}

const NAMES = ['hips', 'spine', 'chest', 'neck', 'armL', 'foreL', 'armR', 'foreR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const zero = () => Object.fromEntries(NAMES.map((n) => [n, [0, 0, 0]]));
const ease = (t) => t * t * (3 - 2 * t);

/** Procedural skeletal animation: builds a target pose from the player state and blends toward it. */
export class Animator {
  constructor(model, seed) { this.m = model; this.drive = 0; this.phase = seed % 1; this.t = seed * 3; this.last = -1; this.since = 0; this.prevFace = 0; this.lean = 0; this.pose = zero(); this.row = new Array(40); this.bx = 0; this.bz = 0; this.by = 0; }

  update(p, dt) {
    if (p.anim !== this.last) { this.last = p.anim; this.since = 0; this.dur = Math.max(p.t, 0.001); }
    this.since += dt; this.t += dt;
    const speed = len(p.vx, p.vz);
    // Gait is driven by distance covered, so feet stay with the ground at any speed.
    const scale = p.look.height;
    const heading = speed > 0.05 ? Math.atan2(p.vz, p.vx) - p.face : 0;
    const dirF = Math.cos(heading), dirS = Math.sin(heading);
    const run = clamp((speed - 1.8) / 5.5, 0, 1), move = clamp(speed / 0.7, 0, 1);
    const back = dirF < -0.5;
    const cycle = strideFor(speed) * scale * (back ? 0.7 : 1);   // metres per two steps
    this.phase = (this.phase + (back ? -dt : dt) * speed / cycle + 1) % 1;
    const s = this.pose;
    for (const n of NAMES) s[n][0] = s[n][1] = s[n][2] = 0;
    let rollX = 0, pitch = 0, blend = 16;
    const set = (n, z, x = 0, y = 0) => { s[n][0] = x; s[n][1] = y; s[n][2] = z; };
    // Motion-captured walk, jog, run and sprint, cross-faded by speed.
    const lift0 = gait(this.row, speed, this.phase);
    for (let i = 1; i < NAMES.length; i++) {
      const n = NAMES[i], j = (i - 1) * 3;
      set(n, this.row[j + 2] * move, this.row[j] * move, this.row[j + 1] * move);
    }
    // Sideways and backward running turn the same stride in another direction.
    for (const side of ['R', 'L']) {
      const th = s['thigh' + side], swing = th[2], along = Math.abs(dirF);
      th[2] = swing * along * move + 0.06 * (1 - move);
      th[0] -= swing * dirS * 0.8 * move;
      s['foot' + side][2] *= along;
    }
    // Arms keep a relaxed bend when standing.
    s.armR[0] -= 0.12 * (1 - move); s.armL[0] += 0.12 * (1 - move);
    s.foreR[2] += 0.25 * (1 - move); s.foreL[2] += 0.25 * (1 - move);
    // A flat-out sprint reaches further than the recorded one.
    const reach = 1 + Math.max(0, speed - CLIPS.sprint.speed) * REACH;
    s.thighR[2] *= reach; s.thighL[2] *= reach;
    let lift = lift0 * move - 0.02 * (1 - move);
    // Never let a foot go through the grass.
    for (const side of ['R', 'L']) {
      const th = s['thigh' + side], sh = s['shin' + side][2];
      lift = Math.max(lift, (0.42 * Math.cos(th[2]) + 0.42 * Math.cos(th[2] + sh)) * Math.cos(th[0]) - 0.84);
    }
    // Lean into acceleration, sit back when braking.
    this.drive += (clamp((p.accel || 0) * 0.04, -0.3, 0.16) - this.drive) * damp(9, dt);
    s.spine[2] += -run * 0.1 * dirF - this.drive;
    if (p.touchAnim > 0) {
      // Reach for the ball with alternate feet, only while that foot is off the ground.
      p.touchAnim -= dt;
      const side = p.foot > 0 ? 'R' : 'L', u = side === 'R' ? this.phase : (this.phase + 0.5) % 1;
      if (u > 0.4 || speed < 0.5) {
        const k = Math.sin(clamp(p.touchAnim / 0.2, 0, 1) * Math.PI);
        s['thigh' + side][2] += k * 0.5; s['foot' + side][2] -= k * 0.35;
      }
    }
    if (speed < 0.3) {
      const breathe = Math.sin(this.t * 2.2);
      set('chest', breathe * 0.015); set('armR', 0.03, -0.14 - breathe * 0.02); set('armL', 0.03, 0.14 + breathe * 0.02);
      if (p.slot.role === 'GK') {
        set('thighR', 0.45, -0.12); set('thighL', 0.45, 0.12); set('shinR', -0.85); set('shinL', -0.85); set('footR', 0.4); set('footL', 0.4);
        set('spine', -0.35); set('neck', 0.3); set('armR', 0.55, -0.55); set('armL', 0.55, 0.55); set('foreR', 0.9); set('foreL', 0.9);
        lift = -0.13;
      }
    }
    if (p.shielding) { set('armR', 0.1, -0.6); set('armL', 0.1, 0.6); set('spine', -0.3); lift -= 0.06; }

    const k = clamp(this.since / this.dur, 0, 1);
    switch (p.state) {
      case 'kick': {
        const rows = CLIPS.kick.frames, at = clamp(this.since / 0.42, 0, 1) * (rows.length - 1);
        const i0 = at | 0, i1 = Math.min(rows.length - 1, i0 + 1), w = at - i0;
        for (let i = 1; i < NAMES.length; i++) {
          const n = NAMES[i], j = (i - 1) * 3;
          if (speed >= 2 && (n === 'thighL' || n === 'shinL' || n === 'footL')) continue; // keep striding
          set(n, rows[i0][j + 2] * (1 - w) + rows[i1][j + 2] * w, rows[i0][j] * (1 - w) + rows[i1][j] * w, rows[i0][j + 1] * (1 - w) + rows[i1][j + 1] * w);
        }
        if (speed < 2) lift = rows[i0][39] * (1 - w) + rows[i1][39] * w;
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
        if (p.dived) {
          // Stay on his side for a moment, gather the knees, rise.
          const up = ease(clamp((k - 0.4) / 0.6, 0, 1)), side = this.side || 1, from = Math.min(this.hip ?? -0.72, -0.4);
          rollX = side * 1.45 * (1 - up);
          lift = k < 0.4 ? Math.max(-0.72, from - this.since * 3) : -0.72 * (1 - up);
          const tuck = Math.sin(up * Math.PI);
          set('thighR', 0.4 + tuck * 0.8); set('shinR', -0.6 - tuck); set('thighL', 0.2 + tuck * 0.5); set('shinL', -0.4 - tuck);
          set('spine', -0.5 * tuck); set('armR', 0.7 * (1 - up), -1.2 * (1 - up)); set('armL', 0.7 * (1 - up), 1.2 * (1 - up));
          blend = 14; break;
        }
        pitch = 1.42; lift = -0.8; set('thighR', 0.5); set('shinR', -1.1); set('thighL', 0.15); set('shinL', -0.4);
        set('armR', 0.6, -0.9); set('armL', 0.2, 1.2); set('neck', -0.3); blend = 9; break;
      case 'stumble':
        set('spine', -0.65); set('armR', 1.2, -0.7); set('armL', 0.6, 0.9); set('thighR', 0.7); set('shinR', -1); blend = 14; break;
      case 'dive': {
        const side = Math.sign(p.diveZ * Math.cos(p.face)) || 1, t = this.since, TOP = 0.28;
        this.side = side;
        const e = ease(clamp(t / 0.3, 0, 1));
        // Hip height: spring up to the ball, then gravity brings him down.
        const top = clamp(p.diveY, 0.3, 2.1);
        const h = t < TOP ? 0.8 + (top - 0.8) * Math.sin(t / TOP * Math.PI / 2) : Math.max(0.24, top - 4.9 * (t - TOP) ** 2);
        rollX = side * 1.45 * e;
        lift = h - 0.96; this.hip = lift;
        set('armR', 0.1, -2.85 * e); set('armL', 0.1, 2.85 * e); set('foreR', 0.15); set('foreL', 0.15);
        set('thighR', side < 0 ? 0.7 : 0.1); set('shinR', side < 0 ? -1.2 : -0.15);
        set('thighL', side > 0 ? 0.7 : 0.1); set('shinL', side > 0 ? -1.2 : -0.15);
        blend = 24; break;
      }
      case 'celebrate': {
        const w = Math.sin(this.t * 9);
        if (speed >= 1) { set('armR', 0.1, -1.3 - w * 0.15); set('armL', 0.1, 1.3 + w * 0.15); set('foreR', 0.25); set('foreL', 0.25); break; }
        // On the spot: a leaping fist pump, then both arms up bouncing, then arms wide.
        const beat = (this.since + (p.id % 3) * 0.5) % 3.6;
        if (beat < 1.2) {
          const j = Math.sin(clamp((beat - 0.25) / 0.7, 0, 1) * Math.PI), crouch = beat < 0.25 ? beat / 0.25 : beat > 0.95 ? (1.2 - beat) / 0.25 : 0;
          lift = j * 0.5 - crouch * 0.18;
          set('thighR', crouch * 0.6 + j * 0.9); set('shinR', -crouch * 1.1 - j * 1.6); set('thighL', crouch * 0.6 + j * 0.2); set('shinL', -crouch * 1.1 - j * 0.9);
          set('armR', 1.6 + j * 1.3, -0.25); set('foreR', 1.5 - j); set('armL', -0.4, 0.5); set('foreL', 0.8); set('spine', -0.3 * crouch + 0.15 * j);
        } else if (beat < 2.4) {
          const h = Math.abs(Math.sin(this.since * 7));
          lift = h * 0.14 - 0.05;
          set('armR', 0.3, -2.5 - w * 0.25); set('armL', 0.3, 2.5 + w * 0.25); set('foreR', 0.5 + h * 0.4); set('foreL', 0.5 + h * 0.4);
          set('thighR', 0.25 * h); set('shinR', -0.5 * h); set('thighL', 0.25 * (1 - h)); set('shinL', -0.5 * (1 - h)); set('spine', 0.1);
        } else {
          set('armR', 0.25, -1.45); set('armL', 0.25, 1.45); set('foreR', 0.25 + w * 0.1); set('foreL', 0.25 + w * 0.1);
          set('spine', 0.18); set('neck', 0.25); set('thighR', 0.1, -0.12); set('thighL', -0.05, 0.12);
        }
        blend = 14; break;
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
    this.lean += (clamp(turn / Math.max(dt, 0.001) * speed * 0.014, -0.34, 0.34) - this.lean) * damp(8, dt);
    if (p.bump) this.shove = clamp((this.shove || 0) + p.bump, -0.3, 0.3);
    p.bump = 0;
    this.shove = (this.shove || 0) * Math.exp(-7 * dt);
    this.bx += (rollX + (p.state === 'run' ? this.lean + this.shove : 0) - this.bx) * f;
    this.bz += (pitch - this.bz) * f;
    this.by += (lift - this.by) * (planted || p.state === 'dive' ? 1 : damp(22, dt));
    // Rotate the whole body about hip height so dives and slides look grounded.
    const body = this.m.body;
    body.rotation.set(this.bx, 0, this.bz);
    const H = 0.96, cz = Math.cos(this.bz), sz = Math.sin(this.bz), cx = Math.cos(this.bx), sx = Math.sin(this.bx);
    const pivot = p.state === 'dive' || p.state === 'slide' || p.state === 'down';
    body.position.set(pivot ? H * sz : 0, this.by + (pivot ? H - H * cz * cx : 0), pivot ? -H * sx : 0);
  }
}
