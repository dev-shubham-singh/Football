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

/** Pick the teammate the passer is aiming at. Hold time sets how far to look. */
export function pickTarget(m, p, dx, dz, kind, power = 0) {
  const aimed = len(dx, dz) > 0.2;
  const aim = aimed ? Math.atan2(dz, dx) : p.face;
  const fwd = m.dir[p.team];
  const want = kind === 'lob' ? 22 + power * 30 : 8 + power * 28;
  let best = null, bs = -1e9;
  for (const q of m.players) {
    if (q.team !== p.team || q === p || q.off) continue;
    const d = dist(p, q);
    if (d < 3 || d > (kind === 'lob' ? 60 : 45)) continue;
    const ang = Math.abs(angleDiff(Math.atan2(q.z - p.z, q.x - p.x), aim));
    if (ang > (aimed ? 1.15 : 1.9)) continue;
    let lane = 6, space = 8;
    for (const o of m.players) {
      if (o.team === p.team || o.off) continue;
      lane = Math.min(lane, segDist(o.x, o.z, p.x, p.z, q.x, q.z));
      space = Math.min(space, dist(o, q));
    }
    // Direction dominates; distance, lane and marking separate similar options.
    let s = -ang * ang * (aimed ? 70 : 25) - ang * 15 - Math.abs(d - want) * 0.55 + space * 0.9;
    if (kind !== 'lob') s += Math.min(lane, 3.5) * 9 - (lane < 1 ? 22 : 0);
    if (kind === 'through') s += (q.x - p.x) * fwd * 0.9;
    if (q.slot.role === 'GK') s -= 30;
    if (s > bs) { bs = s; best = q; }
  }
  return best;
}

function release(m, p, vx, vy, vz, spin, kind) {
  const b = m.ball;
  // Struck from where it is: the ball never jumps to the boot.
  b.y = Math.max(b.y, R);
  b.vx = vx; b.vy = vy; b.vz = vz; b.spin = spin; b.grip = 0;
  m.owner = null;
  p.cool = 0.4;
  m.touch(p);
  p.turnTo = Math.atan2(vz, vx); // the body swings round through the strike
  setState(p, b.y > 1.2 ? 'header' : 'kick', kind === 'power' ? 0.44 : 0.32);
  m.emit(b.y > 1.2 ? 'header' : 'kick', { power: Math.hypot(vx, vy, vz), kind });
}

/** type: pass | through | lob. Hold time (power 0..1) sets range and weight. */
export function doPass(m, p, type, dx, dz, power = 0, target = null, err = 1) {
  const t = target || pickTarget(m, p, dx, dz, type, power);
  const fwd = m.dir[p.team], b = m.ball;
  const driven = type === 'pass' && power > 0.6;
  let tx, tz;
  if (t) {
    // Lead the receiver by the time the ball needs to get there.
    let time = 0;
    for (let i = 0; i < 2; i++) {
      const d = len(t.x + t.vx * time - b.x, t.z + t.vz * time - b.z);
      const e = d < 25 ? 0.7 : d < 40 ? 0.56 : 0.48;
      time = Math.min(2.8, type === 'lob' ? 2 * loftSpeedFor(Math.max(4, d), e) * Math.sin(e) / 9.81 : d / (driven ? 19 : 14));
    }
    tx = t.x + t.vx * time; tz = t.z + t.vz * time;
    if (type === 'through') { tx = t.x + t.vx * time * 0.5 + fwd * (7 + power * 9); tz = t.z + t.vz * time * 0.4; }
  } else {
    const a = len(dx, dz) > 0.2 ? Math.atan2(dz, dx) : p.face, d = 10 + power * 30;
    tx = b.x + Math.cos(a) * d; tz = b.z + Math.sin(a) * d;
  }
  tx = clamp(tx, -PITCH.HL + 1, PITCH.HL - 1); tz = clamp(tz, -PITCH.HW + 1, PITCH.HW - 1);
  const d = Math.max(2, len(tx - b.x, tz - b.z));
  const skill = (100 - p.attrs.passing) / 100;
  const line = Math.atan2(tz - b.z, tx - b.x);
  const twist = Math.abs(angleDiff(line, p.face)); // passing against the body shape is harder
  const pressure = nearestOpp(m, p) < 1.8 ? 1.5 : 1;
  const body = 1 + clamp((twist - 1) * 0.6, 0, 1) + clamp((len(p.vx, p.vz) - 4) * 0.12, 0, 0.5);
  const a = line + noise() * (0.008 + skill * 0.09) * err * pressure * body;
  const weak = twist > 2 ? 0.9 : 1;
  m.offsideCheck(p);
  m.stats[p.team].passes++; p.stat.passes++;
  m.passer = p; m.intended = t; m.kickAt = m.clockReal;
  if (type === 'lob') {
    const elev = d < 25 ? 0.7 : d < 40 ? 0.56 : 0.48, v = loftSpeedFor(d, elev) * weak;
    release(m, p, Math.cos(a) * v * Math.cos(elev), v * Math.sin(elev), Math.sin(a) * v * Math.cos(elev), 0, 'lob');
    b.grip = 1;   // backspin: the ball checks up when it lands
  } else {
    const arrive = type === 'through' ? 5 + power * 2 : driven ? 11 + power * 5 : 9 + power * 4;
    const v = clamp(rollSpeedFor(d, arrive), 11, driven ? 28 : 24) * weak;
    release(m, p, Math.cos(a) * v, 0, Math.sin(a) * v, 0, driven ? 'driven' : type);
  }
  if (t) m.setControlled(t);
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
  // Body shape, running speed, weak foot and power all affect the strike.
  const facing = Math.abs(angleDiff(Math.atan2(aimZ - b.z, gx - b.x), p.face));
  const footSide = -Math.sin(p.face) * (b.x - p.x) + Math.cos(p.face) * (b.z - p.z);
  const strong = p.index % 4 === 3 ? -1 : 1;
  const weakFoot = !header && Math.abs(footSide) > 0.18 && Math.sign(footSide) !== strong;
  const running = freeKick || header ? 1 : 1 + Math.max(0, len(p.vx, p.vz) - 3) * 0.09;
  const shape = freeKick || header ? 1 : 1 + clamp((facing - 0.9) * 0.7, 0, 1.2);
  const bite = (weakFoot ? 0.9 : 1) * (shape > 1.5 ? 0.85 : 1);
  const hit = !header && !finesse && !freeKick && power > 0.82 ? 'power' : !header && !finesse && power < 0.3 ? 'driven' : 'shot';
  const speed = header ? 12 + p.attrs.physical * 0.07 : freeKick ? 19 + power * 6 + (finesse ? 0 : 2) : finesse ? 19 + power * 8 : hit === 'power' ? 27 + p.attrs.shooting * 0.06 : 18 + power * 9 + p.attrs.shooting * 0.04;
  const ty = header ? 0.9 : freeKick ? 0.9 + power * 1.5 : finesse ? 0.7 + power * 1.5 : hit === 'driven' ? 0.3 + power : 0.25 + power * power * 2.5;
  const skill = (100 - p.attrs.shooting) / 100;
  const pressure = nearestOpp(m, p) < 1.6 ? 1.4 : 1;
  const e = err * pressure * running * shape * (weakFoot ? 1.25 : 1) * (hit === 'power' ? 1.3 : 1) * (freeKick ? 2.3 : 1) * (finesse ? 0.6 : 1 + Math.max(0, power - 0.8) * 2);
  // Flight time estimate including drag, then solve the vertical launch speed.
  const pace = speed * (header ? 1 : bite);
  const t = (d / pace) * (1 + 0.006 * d);
  const spin = finesse ? (aimZ - b.z * 0.2 > 0 ? -1 : 1) * m.dir[p.team] * (0.3 + p.attrs.shooting * 0.002) : 0;
  const a = Math.atan2(aimZ - b.z, gx - b.x) - spin * t / 2 + noise() * (0.012 + skill * 0.11) * e;
  const vh = (d / t) * (1 + 0.005 * d);
  const vy = clamp(liftFor(d, vh, b.y, ty) + noise() * (0.3 + skill * 2) * e, header ? -6 : 0, 15);
  m.stats[p.team].shots++; p.stat.shots++;
  m.shot = { by: p, team: p.team, onTargetCounted: false };
  m.passer = null; m.intended = null;
  release(m, p, Math.cos(a) * vh, vy, Math.sin(a) * vh, spin, hit);
  m.emit('shot', { team: p.team });
}

export function doTackle(m, p, slide) {
  if (p.state !== 'run' || p.cool > 0) return;
  const b = m.ball;
  const a = dist(p, b) < 4 ? Math.atan2(b.z - p.z, b.x - p.x) : p.face;
  p.face = a;
  // A challenge carries the runner's momentum rather than adding a burst of speed.
  const run = len(p.vx, p.vz);
  const v = slide ? clamp(run + 1.5, 4.5, 7.5) : clamp(run + 0.5, 3, 6);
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
      const skill = (m.isHuman(p.team) ? 1 : m.diff.tackle);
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
        const foul = slide ? (behind ? 0.65 : 0.2) : (behind ? 0.22 : 0.05);
        if (m.rules.fouls && dOpp < 1.2 && Math.random() < foul) m.foul(p, o, slide && behind);
      }
    }
  } else if (dBall < reach && b.y < 0.8) {
    p.tackleDone = true;
    b.vx = Math.cos(p.face) * 9; b.vz = Math.sin(p.face) * 9;
    m.touch(p); m.emit('tackled');
  }
}
