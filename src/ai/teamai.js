import { clamp, len, dist, segDist } from '../core/math.js';
import { PITCH } from '../core/config.js';
import { predict } from '../physics/ball.js';
import { movePlayer } from '../players/player.js';
import { doPass, doShot, doTackle, nearestOpp } from '../gameplay/actions.js';

const skillOf = (m, team) => (m.userSide === team ? { reaction: 0.25, error: 1, pressers: 1, speed: 1, awareness: 0.75 } : m.diff);

/** x of the second-last defender of `team`, expressed along the attacking direction of its opponent. */
export function offsideLine(m, team) {
  const d = m.dir[1 - team];
  let a = -99, b = -99;
  for (const p of m.players) {
    if (p.team !== team || p.off) continue;
    const v = p.x * d;
    if (v > a) { b = a; a = v; } else if (v > b) b = v;
  }
  return b;
}

/** Assign a target position to every outfield player of both teams. */
export function teamPlan(m) {
  const b = m.ball;
  const path = m.owner ? null : predict(b, 2.4, 0.15);
  for (let team = 0; team < 2; team++) {
    const d = m.dir[team], sk = skillOf(m, team);
    const mates = m.players.filter((p) => p.team === team && !p.off && p.slot.role !== 'GK');
    const holding = m.owner ? m.owner.team === team : m.lastTouch?.team === team;
    const bx = b.x * d; // ball progress in this team's frame
    const line = offsideLine(m, 1 - team);

    for (const p of mates) {
      const s = p.slot;
      const push = holding ? 9 : -4;
      let x = (s.x - 0.5) * PITCH.L * 0.82 + bx * 0.62 + push;
      let z = s.z * PITCH.HW * (holding ? 0.9 : 0.68) + b.z * (holding ? 0.16 : 0.34);
      if (holding && ['ST', 'LW', 'RW', 'CAM'].includes(s.role)) {
        // Attacking run: push against the last line, staying onside on higher levels.
        const run = Math.sin(m.clockReal * 0.55 + p.id * 2.1);
        if (bx > -18) x = Math.max(x, line - 1.5 + run * (6 - sk.awareness * 2.5));
        z += Math.cos(m.clockReal * 0.4 + p.id) * 5;
      }
      if (s.role === 'CB' || s.role === 'CDM') x = Math.min(x, holding ? 8 : bx - 4);
      x = clamp(x, -PITCH.HL + 5, PITCH.HL - 6);
      p.tx = x * d; p.tz = clamp(z, -PITCH.HW + 1.5, PITCH.HW - 1.5); p.role2 = 'shape'; p.urgent = false;
    }

    if (!holding) {
      // Goal-side marking of opponents near each defender's zone.
      const taken = new Set();
      for (const p of mates) {
        let mark = null, md = 9 + sk.awareness * 7;
        for (const o of m.players) {
          if (o.team === team || o.off || o === m.owner || o.slot.role === 'GK' || taken.has(o.id)) continue;
          const dd = len(o.x - p.tx, o.z - p.tz);
          if (dd < md) { md = dd; mark = o; }
        }
        if (mark) {
          taken.add(mark.id);
          const w = 0.45 + sk.awareness * 0.45;
          p.tx += (mark.x - d * 1.6 - p.tx) * w;
          p.tz += (mark.z + (b.z - mark.z) * 0.1 - p.tz) * w;
          p.role2 = 'mark';
        }
      }
    }

    // Chase the loose ball or press the carrier.
    const ctl = m.userSide === team ? m.controlled : null;
    if (!m.owner) {
      let best = null, bt = 1e9, bp = null;
      for (const p of mates) {
        const speed = 6 + p.attrs.pace * 0.025;
        const s = path.find((q) => q.y < 1.6 && len(q.x - p.x, q.z - p.z) < speed * q.t + 0.5) || path[path.length - 1];
        const t = s.t + len(s.x - p.x, s.z - p.z) / speed * 0.2;
        if (t < bt) { bt = t; best = p; bp = s; }
      }
      if (m.intended && m.intended.team === team && !m.intended.off) {
        const s = path.find((q) => q.y < 1.8 && len(q.x - m.intended.x, q.z - m.intended.z) < 7 * q.t + 0.5) || path[path.length - 1];
        m.intended.tx = s.x; m.intended.tz = s.z; m.intended.urgent = true;
        if (best === m.intended) best = null;
      }
      if (best) { best.tx = bp.x; best.tz = bp.z; best.urgent = true; }
    } else if (!holding && m.owner.slot.role !== 'GK') {
      const o = m.owner;
      const order = mates.filter((p) => p !== ctl).sort((a, c) => dist(a, o) - dist(c, o));
      let n = sk.pressers + (m.pressing && m.userSide === team ? 1 : 0);
      if (o.x * d < -30) n = Math.max(n, 2);
      for (let i = 0; i < Math.min(n, order.length); i++) {
        const p = order[i];
        p.tx = o.x + o.vx * 0.25 - d * (i ? 3 : 0.4); p.tz = o.z + o.vz * 0.25 + (i ? 2.5 : 0);
        p.urgent = i === 0 || o.x * d < -25; p.role2 = 'press';
      }
    }
  }
}

export function aiMove(m, p, dt) {
  if (p.state !== 'run') return;
  const sk = skillOf(m, p.team);
  const dx = p.tx - p.x, dz = p.tz - p.z, d = len(dx, dz);
  if (d > 0.5) {
    const k = p.urgent ? 1 : clamp(d / 5, 0.3, 1);
    movePlayer(p, (dx / d) * k, (dz / d) * k, p.urgent || d > 12, dt, sk.speed);
  } else {
    movePlayer(p, 0, 0, false, dt);
    p.face = Math.atan2(m.ball.z - p.z, m.ball.x - p.x);
  }
  // Defensive challenges.
  const o = m.owner;
  if (o && o.team !== p.team && p.role2 === 'press' && p.cool <= 0 && m.userSide !== p.team) {
    const od = dist(p, o);
    if (od < 1.5 && Math.random() < dt * (0.5 + sk.awareness * 1.6)) doTackle(m, p, false);
    else if (od < 3.2 && od > 1.8 && o.sprint && Math.random() < dt * 0.12 * sk.awareness) doTackle(m, p, true);
  } else if (o && o.team !== p.team && p.role2 === 'press' && p.cool <= 0 && dist(p, o) < 1.2 && Math.random() < dt * 0.6) {
    doTackle(m, p, false);
  }
}

/** Decision making for an AI player with the ball. */
export function aiCarrier(m, p, dt) {
  const sk = skillOf(m, p.team), d = m.dir[p.team];
  const gx = d * PITCH.HL, gd = len(gx - p.x, p.z);
  p.think -= dt;
  const press = nearestOpp(m, p);
  if (p.think <= 0 && p.state === 'run') {
    p.think = sk.reaction + Math.random() * 0.25;
    const angleOk = Math.abs(p.z) < (PITCH.HL - p.x * d) * 1.4 + 4;
    if (gd < 30 && angleOk) {
      let blockers = 0;
      for (const o of m.players) if (o.team !== p.team && o.slot.role !== 'GK' && !o.off && segDist(o.x, o.z, p.x, p.z, gx, 0) < 1) blockers++;
      const want = (gd < 13 ? 1 : gd < 20 ? 0.8 : 0.4) - blockers * 0.15;
      if (Math.random() < want) {
        const k = m.players[(1 - p.team) * 11];
        const side = (k.z > 0 ? -1 : 1) * (Math.random() < 0.5 + sk.awareness * 0.4 ? 1 : -1);
        doShot(m, p, side * (0.55 + Math.random() * 0.25), 0.3 + Math.random() * 0.45, gd > 16 && Math.random() < 0.3 * sk.awareness, sk.error);
        return;
      }
    }
    // Score passing options.
    let best = null, bs = -1e9, type = 'pass';
    const line = offsideLine(m, 1 - p.team);
    for (const q of m.players) {
      if (q.team !== p.team || q === p || q.off || q.slot.role === 'GK') continue;
      const pd = dist(p, q);
      if (pd < 4 || pd > 42) continue;
      let lane = 8, space = 8;
      for (const o of m.players) {
        if (o.team === p.team || o.off) continue;
        lane = Math.min(lane, segDist(o.x, o.z, p.x, p.z, q.x, q.z));
        space = Math.min(space, dist(o, q));
      }
      const gain = (q.x - p.x) * d;
      const lofted = lane < 1.6 && pd > 18;
      let s = gain * (0.5 + sk.awareness * 0.3) + space * 2.2 + (lofted ? 0 : Math.min(lane, 4) * (2 + sk.awareness * 4)) - pd * 0.15;
      if (q.x * d > line && sk.awareness > Math.random()) s -= 60;
      s += Math.random() * (1 - sk.awareness) * 30;
      if (s > bs) { bs = s; best = q; type = lofted ? 'lob' : gain > 8 && space > 4 && Math.random() < 0.4 ? 'through' : 'pass'; }
    }
    const eager = press < 3 ? 0.75 : p.x * d > 15 ? 0.3 : 0.2;
    const wide = Math.abs(p.z) > 17 && p.x * d > PITCH.HL - 20;
    if (wide && Math.random() < 0.6) { doPass(m, p, 'lob', gx - d * 9 - p.x, -p.z, 0.4, null, sk.error); return; }
    if (best && bs > 6 && Math.random() < eager) { doPass(m, p, type, best.x - p.x, best.z - p.z, 0.2, best, sk.error); return; }
    if (press < 1.6 && p.x * d < -30 && Math.random() < 0.6) { doPass(m, p, 'lob', d, 0, 0.9, null, sk.error); return; }
  }
  // Dribble toward goal while steering away from opponents.
  let dx = gx - p.x, dz = -p.z * 0.45;
  const n = len(dx, dz) || 1; dx /= n; dz /= n;
  for (const o of m.players) {
    if (o.team === p.team || o.off) continue;
    const od = dist(p, o);
    if (od < 6 && od > 0.01) { const w = (6 - od) / 6 * 1.3 * sk.awareness; dx += (p.x - o.x) / od * w; dz += (p.z - o.z) / od * w; }
  }
  if (Math.abs(p.z) > PITCH.HW - 4) dz -= Math.sign(p.z) * 1.2;
  movePlayer(p, dx, dz, press > 4, dt, sk.speed, true);
}
