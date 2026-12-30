import { clamp, len, dist, segDist, angleDiff } from '../core/math.js';
import { PITCH } from '../core/config.js';
import { rollSpeedFor, loftSpeedFor, liftFor, R } from '../physics/ball.js';
import { setState } from '../players/player.js';

const noise = () => (Math.random() + Math.random() - 1);
export const nearestOpp = (m, p) => {
  let d = 99;
  for (const o of m.players) if (o.team !== p.team && !o.off) d = Math.min(d, dist(o, p));
  return d;
};

/** Pick the teammate that best matches the aim direction. */
export function pickTarget(m, p, dx, dz, kind) {
  const aim = len(dx, dz) > 0.25 ? Math.atan2(dz, dx) : p.face;
  const fwd = m.dir[p.team];
  let best = null, bs = -1e9;
  for (const q of m.players) {
    if (q.team !== p.team || q === p || q.off) continue;
    const d = dist(p, q);
    if (d < 3 || d > (kind === 'lob' ? 60 : 45)) continue;
    const ang = Math.abs(angleDiff(Math.atan2(q.z - p.z, q.x - p.x), aim));
    let lane = 9;
    for (const o of m.players) if (o.team !== p.team && !o.off) lane = Math.min(lane, segDist(o.x, o.z, p.x, p.z, q.x, q.z));
    let s = -ang * 55 - d * (kind === 'lob' ? -0.1 : 0.45) + (kind === 'lob' ? 0 : Math.min(lane, 4) * 4);
    if (kind === 'through') s += (q.x - p.x) * fwd * 1.1;
    if (q.slot.role === 'GK') s -= 25;
    if (s > bs) { bs = s; best = q; }
  }
  return best;
}

function release(m, p, vx, vy, vz, spin, kind) {
  const b = m.ball;
  if (m.owner !== p) { b.y = Math.max(b.y, R); }
  else { b.x = p.x + Math.cos(p.face) * 0.5; b.z = p.z + Math.sin(p.face) * 0.5; }
  b.vx = vx; b.vy = vy; b.vz = vz; b.spin = spin;
  m.owner = null;
  p.cool = 0.4;
  m.touch(p);
  p.face = Math.atan2(vz, vx);
  setState(p, b.y > 1.2 ? 'header' : 'kick', 0.32);
  m.emit(b.y > 1.2 ? 'header' : 'kick', { power: Math.hypot(vx, vy, vz), kind });
}

/** type: pass | through | lob. power 0..1 lengthens the ball when no teammate is chosen. */
export function doPass(m, p, type, dx, dz, power = 0, target = null, err = 1) {
  const t = target || pickTarget(m, p, dx, dz, type);
  const fwd = m.dir[p.team];
  let tx, tz;
  if (t) {
    const d = dist(p, t), lead = d / (type === 'lob' ? 17 : 15);
    tx = t.x + t.vx * lead; tz = t.z + t.vz * lead;
    if (type === 'through') { tx += fwd * (5 + power * 8); tz += t.vz * 0.3; }
  } else {
    const a = len(dx, dz) > 0.25 ? Math.atan2(dz, dx) : p.face, d = 14 + power * 30;
    tx = p.x + Math.cos(a) * d; tz = p.z + Math.sin(a) * d;
  }
  tx = clamp(tx, -PITCH.HL + 1, PITCH.HL - 1); tz = clamp(tz, -PITCH.HW + 1, PITCH.HW - 1);
  const b = m.ball, d = Math.max(2, len(tx - b.x, tz - b.z));
  const skill = (100 - p.attrs.passing) / 100;
  const pressure = nearestOpp(m, p) < 1.8 ? 1.5 : 1;
  const a = Math.atan2(tz - b.z, tx - b.x) + noise() * (0.02 + skill * 0.16) * err * pressure;
  m.offsideCheck(p);
  m.stats[p.team].passes++; p.stat.passes++;
  m.passer = p; m.intended = t;
  if (type === 'lob') {
    const elev = d < 25 ? 0.72 : 0.56, v = loftSpeedFor(d, elev);
    release(m, p, Math.cos(a) * v * Math.cos(elev), v * Math.sin(elev), Math.sin(a) * v * Math.cos(elev), 0, 'lob');
  } else {
    const v = Math.min(30, rollSpeedFor(d, type === 'through' ? 3 : 6 + power * 5));
    release(m, p, Math.cos(a) * v, 0, Math.sin(a) * v, 0, type);
  }
  if (t && m.userSide === p.team && !m.locked) m.setControlled(t);
  return t;
}

/** Shoot at goal. aimZ in -1..1 picks the side of the goal. */
export function doShot(m, p, dz, power, finesse = false, err = 1, freeKick = false) {
  const gx = m.dir[p.team] * PITCH.HL, b = m.ball;
  const keeper = m.players[(1 - p.team) * 11];
  const post = finesse ? 2.35 : 2.75;
  // With the stick idle, aim for the far post.
  const aimZ = Math.abs(dz) > 0.2 ? clamp(dz * 1.3, -1, 1) * post : (Math.abs(b.z) > 1.5 ? -Math.sign(b.z) : keeper.z > 0 ? -1 : 1) * (finesse ? post : 2.9);
  const d = Math.max(3, len(gx - b.x, aimZ - b.z));
  const header = b.y > 1.2;
  const speed = header ? 12 + p.attrs.physical * 0.07 : freeKick ? 19 + power * 6 + (finesse ? 0 : 2) : finesse ? 19 + power * 8 : 17 + power * 12 + p.attrs.shooting * 0.04;
  const ty = header ? 0.9 : freeKick ? 0.9 + power * 1.5 : finesse ? 0.7 + power * 1.5 : 0.25 + power * power * 2.5;
  const skill = (100 - p.attrs.shooting) / 100;
  const pressure = nearestOpp(m, p) < 1.6 ? 1.4 : 1;
  const e = err * pressure * (freeKick ? 2.3 : 1) * (finesse ? 0.6 : 1 + Math.max(0, power - 0.8) * 2);
  // Flight time estimate including drag, then solve the vertical launch speed.
  const t = (d / speed) * (1 + 0.006 * d);
  const spin = finesse ? (aimZ - b.z * 0.2 > 0 ? -1 : 1) * m.dir[p.team] * (0.3 + p.attrs.shooting * 0.002) : 0;
  const a = Math.atan2(aimZ - b.z, gx - b.x) - spin * t / 2 + noise() * (0.012 + skill * 0.11) * e;
  const vh = (d / t) * (1 + 0.005 * d);
  const vy = clamp(liftFor(d, vh, b.y, ty) + noise() * (0.3 + skill * 2) * e, header ? -6 : 0, 15);
  m.stats[p.team].shots++; p.stat.shots++;
  m.shot = { by: p, team: p.team, onTargetCounted: false };
  m.passer = null; m.intended = null;
  release(m, p, Math.cos(a) * vh, vy, Math.sin(a) * vh, spin, 'shot');
  m.emit('shot', { team: p.team });
}

export function doTackle(m, p, slide) {
  if (p.state !== 'run' || p.cool > 0) return;
  const b = m.ball;
  const a = dist(p, b) < 4 ? Math.atan2(b.z - p.z, b.x - p.x) : p.face;
  p.face = a;
  const v = slide ? 8.5 : 5.5;
  p.vx = Math.cos(a) * v; p.vz = Math.sin(a) * v;
  setState(p, slide ? 'slide' : 'tackle', slide ? 0.75 : 0.35);
  p.cool = slide ? 1.6 : 0.8;
  p.tackleDone = false;
  m.emit(slide ? 'slide' : 'tackle');
}

/** Resolve an in-progress tackle: win the ball, miss, or foul. */
export function resolveTackle(m, p) {
  if (p.tackleDone) return;
  const o = m.owner, b = m.ball, slide = p.state === 'slide';
  const reach = slide ? 1.35 : 1.15;
  if (o && o.team === p.team) return;
  if (o && o.slot.role === 'GK' && m.inBox(o.team, o.x, o.z)) return;
  const dBall = len(b.x - p.x, b.z - p.z);
  if (o) {
    const dOpp = dist(p, o);
    const behind = Math.abs(angleDiff(p.face, o.face)) < 0.9 && dOpp < dBall;
    if (dBall < reach && b.y < 0.8 || dOpp < 0.95) {
      p.tackleDone = true;
      const skill = (m.userSide === p.team ? 1 : m.diff.tackle);
      let win = (0.55 + (p.attrs.defending - o.attrs.dribbling) / 120 + (slide ? 0.12 : 0)) * skill;
      if (o.shielding) win -= 0.25;
      if (behind) win -= 0.25;
      if (dBall < reach && Math.random() < win) {
        m.owner = null; o.cool = 0.7;
        if (slide) { b.vx = Math.cos(p.face) * 8 + noise() * 3; b.vz = Math.sin(p.face) * 8 + noise() * 3; }
        else { b.vx = Math.cos(p.face) * 3.5 + noise() * 2; b.vz = Math.sin(p.face) * 3.5 + noise() * 2; }
        m.touch(p); p.stat.tackles++; m.stats[p.team].tackles++;
        setState(o, 'stumble', 0.55);
        m.emit('tackled');
      } else {
        const foul = slide ? (behind ? 0.75 : 0.28) : (behind ? 0.3 : 0.08);
        if (m.rules.fouls && dOpp < 1.2 && Math.random() < foul) m.foul(p, o, slide && behind);
      }
    }
  } else if (dBall < reach && b.y < 0.8) {
    p.tackleDone = true;
    b.vx = Math.cos(p.face) * 9; b.vz = Math.sin(p.face) * 9;
    m.touch(p); m.emit('tackled');
  }
}
