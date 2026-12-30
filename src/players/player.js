import { clamp, len, angleDiff } from '../core/math.js';
import { PITCH } from '../core/config.js';

export function createPlayer(data, team, index, slot) {
  return {
    ...data, attrs: { ...data.attrs }, id: team * 11 + index, team, index, slot,
    x: 0, z: 0, vx: 0, vz: 0, face: 0, stamina: 1,
    state: 'run', t: 0, cool: 0, think: 0, tx: 0, tz: 0, sprint: false,
    yellow: 0, off: false, diveZ: 0, diveY: 0, anim: 0,
    stat: { goals: 0, assists: 0, shots: 0, passes: 0, tackles: 0, saves: 0 },
  };
}
export function setState(p, state, t = 0) { p.state = state; p.t = t; p.anim++; }
export const busy = (p) => p.state !== 'run';
export const topSpeed = (p, sprint) => (sprint ? 6.0 + p.attrs.pace * 0.031 : 4.0 + p.attrs.pace * 0.016) * (0.82 + 0.18 * p.stamina);

/** Accelerate toward a desired direction (magnitude 0..1). */
export function movePlayer(p, dx, dz, sprint, dt, speedMul = 1, withBall = false) {
  const mag = Math.min(1, len(dx, dz));
  p.sprint = sprint && mag > 0.5 && p.stamina > 0.05;
  let max = topSpeed(p, p.sprint) * speedMul;
  if (withBall) max *= 0.86 + p.attrs.dribbling * 0.001;
  const want = mag < 0.08 ? 0 : max * (mag < 0.45 ? 0.42 : 1);
  const n = mag || 1;
  const ax = (dx / n) * want - p.vx, az = (dz / n) * want - p.vz;
  const need = len(ax, az);
  const rate = (want === 0 ? 22 : 11 + p.attrs.pace * 0.07) * dt;
  const k = need > rate ? rate / need : 1;
  p.vx += ax * k; p.vz += az * k;
  const sp = len(p.vx, p.vz);
  const target = mag > 0.08 ? Math.atan2(dz, dx) : sp > 0.5 ? Math.atan2(p.vz, p.vx) : null;
  if (target !== null) p.face += clamp(angleDiff(target, p.face), -13 * dt, 13 * dt);
  p.stamina = clamp(p.stamina + (p.sprint ? -0.035 * (1.4 - p.attrs.physical / 100) : 0.03) * dt, 0.05, 1);
}

export function integrate(p, dt) {
  p.x += p.vx * dt; p.z += p.vz * dt;
  p.x = clamp(p.x, -PITCH.HL - 2.5, PITCH.HL + 2.5);
  p.z = clamp(p.z, -PITCH.HW - 2.5, PITCH.HW + 2.5);
  p.cool = Math.max(0, p.cool - dt);
  if (p.state !== 'run') {
    p.t -= dt;
    const drag = p.state === 'slide' ? 1.6 : p.state === 'celebrate' ? 0 : 5;
    p.vx *= Math.max(0, 1 - drag * dt); p.vz *= Math.max(0, 1 - drag * dt);
    if (p.t <= 0) setState(p, p.state === 'slide' || p.state === 'dive' ? 'down' : 'run', p.state === 'slide' || p.state === 'dive' ? 0.35 : 0);
  }
}

export function separate(players) {
  for (let i = 0; i < players.length; i++) {
    const a = players[i]; if (a.off) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j]; if (b.off) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 >= 0.56 || d2 === 0) continue;
      const d = Math.sqrt(d2), push = (0.75 - d) * 0.5, nx = dx / d, nz = dz / d;
      // Stronger players give less ground.
      const wa = b.attrs.physical / (a.attrs.physical + b.attrs.physical);
      a.x -= nx * push * 2 * wa; a.z -= nz * push * 2 * wa;
      b.x += nx * push * 2 * (1 - wa); b.z += nz * push * 2 * (1 - wa);
    }
  }
}
