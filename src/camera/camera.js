import { clamp, damp, len } from '../core/math.js';
import { PITCH } from '../core/config.js';

export const CAMERAS = { broadcast: 'Broadcast', close: 'Close', tactical: 'Tactical', endzone: 'End-to-end' };

export class CameraRig {
  constructor(camera) { this.cam = camera; this.t = { x: 0, y: 0, z: 0 }; this.p = { x: 0, y: 30, z: 60 }; this.snap = true; this.mode = 'broadcast'; }

  update(m, dt, aspect) {
    const b = m.ball;
    let tx, ty = 0.5, tz, px, py, pz, fov = 30, rate = 3.2;
    const dirUser = m.dir[m.local];
    const lead = clamp(b.vx * 0.35, -7, 7);
    const nearGoal = clamp((Math.abs(b.x) - 28) / 18, 0, 1);
    const set = m.phase === 'restart' && ['penalty', 'freekick'].includes(m.restart.type) ? m.restart : null;
    const penaltyLive = m.mode === 'shootout';
    if (set || penaltyLive) {
      // Behind the taker, looking at goal.
      const d = m.dir[set ? set.team : (m.lastTouch?.team ?? 0)];
      const sx = set ? set.x : d * (PITCH.HL - PITCH.SPOT), sz = set ? set.z : 0;
      const gx = d * PITCH.HL, a = Math.atan2(-sz, gx - sx);
      px = sx - Math.cos(a) * 10; pz = sz - Math.sin(a) * 10; py = 4.2;
      tx = (sx + gx) / 2 + d * 2; tz = sz / 2; ty = 0.6; fov = 38; rate = 6;
    } else if (m.phase === 'goal' && m.goalT > 1.1 && (m.mode === 'match' || m.mode === 'practice')) {
      // Close-up of the scorer with the far stand behind him.
      const s = m.lastTouch || b;
      tx = s.x + 0.35; tz = s.z; ty = 1.25; px = s.x + 0.8; pz = s.z + 5.4; py = 1.5; fov = 32; rate = 14;
    } else if (m.phase === 'goal') {
      const s = m.lastTouch || b;
      tx = s.x; tz = s.z; ty = 1; px = s.x - Math.sign(s.x || 1) * 6; pz = s.z + 16; py = 5; fov = 32; rate = 2;
    } else if (this.mode === 'endzone') {
      px = b.x - dirUser * 26; pz = b.z * 0.75; py = 13; tx = b.x + dirUser * 8; tz = b.z * 0.85; fov = 40;
    } else if (this.mode === 'tactical') {
      tx = clamp(b.x * 0.85, -34, 34); tz = b.z * 0.25; px = tx; pz = tz + 46; py = 48; fov = 36;
    } else {
      const close = this.mode === 'close';
      // Wider in build-up, tighter near goal.
      const dist = (close ? 20 : 25) * (1 - nearGoal * 0.08);
      tx = clamp(b.x + lead, -43, 43); tz = clamp(b.z * 0.72, -22, 24);
      const c = this.shared ? null : m.controlledBy(m.local);
      if (c && len(c.x - b.x, c.z - b.z) < 30) tx = tx * 0.82 + c.x * 0.18;
      px = tx * 0.94; pz = tz + dist; py = dist * (close ? 0.34 : 0.35); tz -= 4;
    }
    // Narrow screens see the same width of pitch.
    if (aspect < 1.9 && m.phase !== 'goal') fov = Math.min(58, fov * Math.pow(1.9 / aspect, 0.75));
    const k = this.snap ? 1 : damp(rate, dt), kt = this.snap ? 1 : damp(rate * 1.5, dt);
    this.snap = false;
    this.t.x += (tx - this.t.x) * kt; this.t.y += (ty - this.t.y) * kt; this.t.z += (tz - this.t.z) * kt;
    this.p.x += (px - this.p.x) * k; this.p.y += (py - this.p.y) * k; this.p.z += (pz - this.p.z) * k;
    this.cam.position.set(this.p.x, this.p.y, this.p.z);
    this.cam.lookAt(this.t.x, this.t.y, this.t.z);
    if (Math.abs(this.cam.fov - fov) > 0.05) { this.cam.fov += (fov - this.cam.fov) * k; this.cam.updateProjectionMatrix(); }
  }

  /** Convert joystick (screen) coordinates into pitch coordinates for the current view. */
  toWorld(sx, sy) {
    let fx = this.t.x - this.p.x, fz = this.t.z - this.p.z;
    const n = Math.hypot(fx, fz) || 1; fx /= n; fz /= n;
    return { x: -fz * sx - fx * sy, z: fx * sx - fz * sy };
  }
}
