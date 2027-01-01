// Meeting a moving ball: where can this player get to it first, and how long to spare?
import { len, angleDiff } from '../core/math.js';
import { topSpeed } from '../players/player.js';

/** Seconds for p to be at (x,z): reaction, turning his body and momentum, then running. */
export function arrivalTime(p, x, z, reach = 0.6) {
  const dx = x - p.x, dz = z - p.z, d = len(dx, dz);
  if (d <= reach) return 0;
  const top = topSpeed(p, true) * 0.9, speed = len(p.vx, p.vz);
  const toward = speed > 0.1 ? (p.vx * dx + p.vz * dz) / d : 0;
  const turn = Math.abs(angleDiff(Math.atan2(dz, dx), speed > 1 ? Math.atan2(p.vz, p.vx) : p.face));
  const accel = 3.6;
  // Time lost getting up to speed shrinks when he is already running the right way.
  const lost = Math.max(0, top - Math.max(0, toward)) / (2 * accel) + Math.max(0, -toward) / 6;
  return 0.08 + turn * 0.09 + lost + (d - reach) / top;
}

/**
 * First point on the predicted path that p can reach while the ball is low enough to play.
 * If there is none, the end of the path. `slack` is the time he has in hand there.
 */
export function intercept(p, path, maxY = 1.5) {
  for (let i = 0; i < path.length; i++) {
    const s = path[i];
    if (s.y > maxY) continue;
    const t = arrivalTime(p, s.x, s.z);
    if (t <= s.t) return { x: s.x, z: s.z, t: s.t, slack: s.t - t };
  }
  const s = path[path.length - 1];
  return { x: s.x, z: s.z, t: Math.max(s.t, arrivalTime(p, s.x, s.z)), slack: -1 };
}
