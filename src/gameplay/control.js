// Ball control: the ball always rolls on its own physics and is moved by discrete touches.
import { clamp, len, dist, angleDiff } from '../core/math.js';
import { stepBall, R } from '../physics/ball.js';
import { setState } from '../players/player.js';

export const PLAY_RADIUS = 0.95;   // the carrier can strike the ball within this distance
export const LOSE_RADIUS = 3.2;    // beyond this it is a loose ball again

/** One step of dribbling for the player who owns the ball. */
export function dribble(m, o, dt) {
  const b = m.ball, speed = len(o.vx, o.vz);
  o.touchT = Math.max(0, (o.touchT || 0) - dt);
  const rx = b.x - o.x, rz = b.z - o.z, d = len(rx, rz);
  // Touches go where the player wants to go next, so turns start with the ball.
  // The touch only leads by as much as the body can follow before the next one.
  const run = speed > 0.5 ? Math.atan2(o.vz, o.vx) : o.face;
  const lead = o.sprint ? 0.55 : 1.4;
  const move = speed > 1.5 ? run + clamp(angleDiff(o.intent ?? run, run), -lead, lead) : o.intent ?? run;
  // Stride adjustment or turn: a touch is needed when the ball is not rolling our way.
  const rolling = len(b.vx, b.vz);
  const off = rolling > 0.4 ? Math.abs(angleDiff(move, Math.atan2(b.vz, b.vx))) : speed > 0.5 ? 3 : 0;
  const ahead = rx * Math.cos(move) + rz * Math.sin(move);
  const catching = speed - (b.vx * Math.cos(move) + b.vz * Math.sin(move)); // > 0 when gaining on it
  const inReach = d < (off > 0.9 ? 1.05 : 0.8) && b.y < 0.7;

  if (speed < 0.5) {
    // Standing: ease the ball to the front foot at a walking pace, or shield it.
    if (d < 1.1 && b.y < 0.7) {
      let a = o.face;
      if (o.shielding) {
        let nd = 3;
        for (const p of m.players) if (p.team !== o.team && !p.off && dist(p, o) < nd) { nd = dist(p, o); a = Math.atan2(o.z - p.z, o.x - p.x); }
      }
      let vx = (o.x + Math.cos(a) * 0.55 - b.x) * 4, vz = (o.z + Math.sin(a) * 0.55 - b.z) * 4;
      const v = len(vx, vz); if (v > 1.8) { vx *= 1.8 / v; vz *= 1.8 / v; }
      b.vx = vx; b.vz = vz; b.spin = 0;
    }
  } else if (inReach && o.touchT <= 0 && (off > 0.3 || catching > 0.15 || ahead < 0.35)) {
    // Short touches at a jog, longer ones when sprinting. Weaker dribblers are less tidy.
    const skill = o.attrs.dribbling / 100;
    let push = o.sprint ? 2.0 - skill * 0.6 : 0.4 + (speed > 3.5 ? 0.3 : 0);
    if (o.shielding) push = 0.25;
    if (off > 1.2) push *= 0.4;
    const err = (Math.random() - 0.5) * (1 - skill) * (o.sprint ? 0.3 : 0.16);
    const foot = ((o.foot = -(o.foot || -1)) * (o.shielding ? 0 : 0.05));
    const a = move + err + foot - clamp((rx * -Math.sin(move) + rz * Math.cos(move)) * 0.35, -0.25, 0.25);
    const v = off > 0.9 ? Math.min(speed, 3) + push + 0.4 : speed + push;
    b.vx = Math.cos(a) * v; b.vz = Math.sin(a) * v; b.vy = 0; b.spin = 0;
    o.touchT = o.sprint ? 0.3 : 0.2;
    o.touchAnim = 0.18;
    m.emit('touch', { speed });
  }
  const ev = stepBall(b, dt);
  if (ev) m.emit(ev);

  if (d > LOSE_RADIUS) { m.owner = null; o.cool = 0.15; return; }
  // A defender can nick a touch that strays too far.
  if (d > 0.7) for (const p of m.players) {
    if (p.team === o.team || p.off || p.cool > 0 || p.state !== 'run') continue;
    const pd = len(b.x - p.x, b.z - p.z);
    if (pd < 0.65 && pd < d && b.y < 0.8 && Math.random() < dt * 9) {
      m.owner = null; o.cool = 0.35; m.give(p); return;
    }
  }
}

/** Where he wants to take it: the stick, else his run, else away from the nearest marker or goalward. */
function touchHeading(m, p) {
  const stick = m.seatOf(p)?.input;
  if (stick && len(stick.x, stick.z) > 0.2) return Math.atan2(stick.z, stick.x);
  if (len(p.vx, p.vz) > 2) return Math.atan2(p.vz, p.vx);
  let near = 3, x = m.dir[p.team], z = 0;
  for (const o of m.players) if (o.team !== p.team && !o.off) {
    const d = dist(o, p);
    if (d < near && d > 0.01) { near = d; x = (p.x - o.x) / d + m.dir[p.team] * 0.3; z = (p.z - o.z) / d; }
  }
  return Math.atan2(z, x);
}

/** The receiving touch: kills most of the pace, never snaps the ball to the boot. */
export function firstTouch(m, p, pressured) {
  const b = m.ball;
  const rel = len(b.vx - p.vx, b.vz - p.vz);
  const skill = p.attrs.dribbling / 100;
  const speed = len(p.vx, p.vz);
  const aim = touchHeading(m, p);
  // A ball arriving from behind or dropping out of the air is harder to kill.
  const incoming = len(b.vx, b.vz) > 2 ? Math.abs(angleDiff(Math.atan2(-b.vz, -b.vx), p.face)) : 0;
  const difficulty = clamp((rel - 9) / 20, 0, 1) + (pressured ? 0.2 : 0) + clamp((speed - 4) / 10, 0, 0.3)
    + clamp((incoming - 1.6) * 0.15, 0, 0.2) + (b.y > 0.7 ? 0.12 : 0);
  const heavy = Math.random() < clamp(difficulty * (1.15 - skill), 0.02, 0.5);
  const keep = heavy ? 0.2 : 0.04;
  const nudge = heavy ? speed * 0.85 + 1.8 : speed > 0.6 ? speed * 0.85 + 0.5 : 0.5;
  // He can only redirect it so far from where he is already going.
  const a = speed > 2 ? Math.atan2(p.vz, p.vx) + clamp(angleDiff(aim, Math.atan2(p.vz, p.vx)), -0.6, 0.6) : aim;
  b.vx = Math.cos(a) * nudge + b.vx * keep + (heavy ? (Math.random() - 0.5) * 2 : 0);
  b.vz = Math.sin(a) * nudge + b.vz * keep + (heavy ? (Math.random() - 0.5) * 2 : 0);
  b.vy = 0; b.spin = 0;
  if (b.y > R + 0.3) b.vy = -1.5;
  p.touchT = 0.12; p.touchAnim = 0.22;
  if (speed < 0.6) p.intent = a;
  m.emit('control', { heavy });
}
