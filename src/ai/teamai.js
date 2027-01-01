import { clamp, len, dist, segDist } from '../core/math.js';
import { PITCH } from '../core/config.js';
import { predict } from '../physics/ball.js';
import { intercept } from '../gameplay/receive.js';
import { movePlayer, topSpeed } from '../players/player.js';
import { doPass, doShot, doTackle, nearestOpp } from '../gameplay/actions.js';

const skillOf = (m, team) => (m.isHuman(team) ? { reaction: 0.25, error: 1, pressers: 1, speed: 1, awareness: 0.75 } : m.diff);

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
  const path = m.owner ? null : predict(b, 3.2, 0.1);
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

    if (holding && m.owner && m.owner.slot.role !== 'GK') support(m, mates, m.owner, d, line);
    spread(mates);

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
    const ctl = m.controlledBy(team);
    if (!m.owner) {
      let best = null, bt = 1e9, bp = null;
      // The side that did not pass takes a moment to react.
      const late = m.intended && m.intended.team !== team && m.clockReal - m.kickAt < 0.45;
      for (const p of late ? [] : mates) {
        const s = intercept(p, path);
        const t = s.t - Math.max(0, s.slack) * 0.3;
        if (t < bt) { bt = t; best = p; bp = s; }
      }
      const r = m.intended;
      if (r && r.team === team && !r.off) {
        const s = intercept(r, path);
        // Keep the run he is on unless the meeting point really moved: no weaving.
        if (r.meet !== m.kickAt || len(s.x - r.tx, s.z - r.tz) > 0.7) { r.tx = s.x; r.tz = s.z; r.meet = m.kickAt; }
        r.due = m.clockReal + s.t; r.urgent = true; r.role2 = 'receive';
        if (best === r) best = null;
      }
      if (best) { best.tx = bp.x; best.tz = bp.z; best.urgent = true; }
      // A slow, free ball close by draws a second man as well.
      if (!m.intended && len(m.ball.vx, m.ball.vz) < 6) {
        let next = null, nd = 9;
        for (const p of mates) if (p !== best && p !== ctl && dist(p, m.ball) < nd) { nd = dist(p, m.ball); next = p; }
        if (next) { next.tx = m.ball.x; next.tz = m.ball.z; next.urgent = true; }
      }
    } else if (!holding && m.owner.slot.role !== 'GK') {
      const o = m.owner;
      const order = mates.filter((p) => p !== ctl).sort((a, c) => dist(a, o) - dist(c, o));
      let n = sk.pressers + (m.seats[team]?.pressing ? 1 : 0);
      if (o.x * d < -30) n = Math.max(n, 2);
      for (let i = 0; i < Math.min(n, order.length); i++) {
        const p = order[i];
        p.tx = o.x + o.vx * 0.25 - d * (i ? 3 : 0.4); p.tz = o.z + o.vz * 0.25 + (i ? 2.5 : 0);
        p.urgent = i === 0 || o.x * d < -25; p.role2 = 'press';
      }
    }
  }
}

/** Two near team-mates offer a passing angle either side; a full-back overlaps outside his winger. */
function support(m, mates, o, d, line) {
  const ctl = m.controlledBy(o.team);
  const free = mates.filter((p) => p !== o && p !== ctl && p.slot.role !== 'CB').sort((a, b) => dist(a, o) - dist(b, o));
  for (let i = 0; i < Math.min(2, free.length); i++) {
    const p = free[i], side = i === 0 ? (p.z >= o.z ? 1 : -1) : (free[0].z >= o.z ? -1 : 1);
    let best = null, bs = -1e9;
    // Ahead, square or behind: take whichever spot has a clear lane to the ball.
    for (const [ax, az] of [[9, 8], [2, 12], [-7, 9]]) {
      const x = clamp(o.x + d * ax, -PITCH.HL + 4, PITCH.HL - 5), z = clamp(o.z + side * az, -PITCH.HW + 2, PITCH.HW - 2);
      let lane = 6;
      for (const q of m.players) if (q.team !== o.team && !q.off) lane = Math.min(lane, segDist(q.x, q.z, o.x, o.z, x, z));
      const s = lane * 3 + ax * 0.25 - len(x - p.x, z - p.z) * 0.3;
      if (s > bs) { bs = s; best = [x, z]; }
    }
    p.tx = best[0]; p.tz = best[1]; p.role2 = 'support';
  }
  if (Math.abs(o.z) > 14 && o.x * d > -5) {
    const back = mates.find((p) => (p.slot.role === 'LB' || p.slot.role === 'RB') && p !== o && p !== ctl && Math.sign(p.z) === Math.sign(o.z));
    if (back) {
      back.tx = d * clamp(Math.min(o.x * d + 14, line), -PITCH.HL + 5, PITCH.HL - 6);
      back.tz = Math.sign(o.z) * (PITCH.HW - 3); back.role2 = 'overlap'; back.urgent = back.stamina > 0.4;
    }
  }
}

/** No two team-mates head for the same patch of grass. */
function spread(mates) {
  for (let i = 0; i < mates.length; i++) for (let j = i + 1; j < mates.length; j++) {
    const a = mates[i], b = mates[j];
    const dx = b.tx - a.tx, dz = b.tz - a.tz, d = len(dx, dz);
    if (d >= 6) continue;
    const k = (6 - d) / 2, nx = d > 0.1 ? dx / d : 0, nz = d > 0.1 ? dz / d : 1;
    a.tx -= nx * k; a.tz -= nz * k; b.tx += nx * k; b.tz += nz * k;
  }
}

export function aiMove(m, p, dt) {
  if (p.state !== 'run') return;
  const sk = skillOf(m, p.team);
  const dx = p.tx - p.x, dz = p.tz - p.z, d = len(dx, dz);
  const o0 = m.owner, b = m.ball, dir = m.dir[p.team];
  const ballD = len(b.x - p.x, b.z - p.z);
  const role = p.slot.role;
  const defender = ['CB', 'LB', 'RB', 'CDM'].includes(role), attacker = ['ST', 'LW', 'RW'].includes(role);
  const opts = {};
  // Defenders near the carrier stay goal-side on their toes, watching the ball.
  if (o0 && o0.team !== p.team && ballD < (defender ? 9 : 6) && d < 7) opts.faceAt = Math.atan2(b.z - p.z, b.x - p.x);
  else if (m.intended === p && ballD < 6) opts.faceAt = Math.atan2(b.z - p.z, b.x - p.x);
  // Arrive under control: no faster than can be braked in the distance left.
  if (!p.urgent) opts.cap = Math.sqrt(2 * 3.5 * Math.max(0, d - 0.3));
  // A receiver times his run: brake onto the spot instead of sprinting through the ball's line.
  else if (m.intended === p && p.role2 === 'receive' && p.due - m.clockReal > d / 7 + 0.25) opts.cap = Math.max(1.5, Math.sqrt(2 * 3.5 * d));
  if (d > (p.speedNow > 0.3 || m.intended === p ? 0.35 : 1.1)) {
    const recovering = defender && (b.x - p.x) * dir < -8 && o0 && o0.team !== p.team;
    const breaking = attacker && o0?.team === p.team && b.x * dir > -10 && (p.tx - p.x) * dir > 7;
    const sprint = p.urgent ? p.stamina > 0.15 && d > 1.5 : p.stamina > 0.35 && d > 4 && (recovering || breaking);
    let effort;
    if (p.urgent) effort = 1;
    else if (d > 18 || recovering || breaking) effort = 0.95;
    else if (d > 8) effort = attacker || role === 'LM' || role === 'RM' ? 0.82 : 0.7;
    else effort = d > 3 ? 0.55 : 0.33;
    movePlayer(p, (dx / d) * effort, (dz / d) * effort, sprint, dt, sk.speed, opts);
  } else {
    opts.faceAt = Math.atan2(b.z - p.z, b.x - p.x);
    movePlayer(p, 0, 0, false, dt, 1, opts);
  }
  p.speedNow = len(p.vx, p.vz);
  // Defensive challenges: go in at once when the ball is left exposed.
  const o = m.owner;
  if (o && o.team !== p.team && p.cool <= 0) {
    const od = dist(p, o), bd = dist(p, b), mate = m.isHuman(p.team);
    const exposed = bd < 1.2 && b.y < 0.8 && bd < od + 0.15;
    const pressing = p.role2 === 'press';
    if (exposed && Math.random() < dt * (mate ? 2 : 2 + sk.awareness * 3)) doTackle(m, p, false);
    else if (pressing && od < 1.5 && Math.random() < dt * (mate ? 0.8 : 0.7 + sk.awareness * 1.8)) doTackle(m, p, false);
    else if (!mate && pressing && od < 3.2 && od > 1.8 && o.sprint && Math.random() < dt * 0.12 * sk.awareness) doTackle(m, p, true);
  }
}

/** Decision making for an AI player with the ball. */
export function aiCarrier(m, p, dt) {
  const sk = skillOf(m, p.team), d = m.dir[p.team];
  const gx = d * PITCH.HL, gd = len(gx - p.x, p.z);
  p.think -= dt;
  const press = nearestOpp(m, p);
  const reach = len(m.ball.x - p.x, m.ball.z - p.z);
  // Decisions can only be carried out with the ball at the player's feet.
  if (p.think <= 0 && p.state === 'run' && reach < 0.95) {
    p.think = sk.reaction + Math.random() * 0.25;
    const angleOk = Math.abs(p.z) < (PITCH.HL - p.x * d) * 1.4 + 4;
    if (gd < 30 && angleOk) {
      let blockers = 0;
      for (const o of m.players) if (o.team !== p.team && o.slot.role !== 'GK' && !o.off && segDist(o.x, o.z, p.x, p.z, gx, 0) < 1) blockers++;
      const want = (gd < 16 ? 1 : gd < 23 ? 0.9 : 0.55) - blockers * 0.12;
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
    // Through on goal: keep running at it instead of passing backwards.
    if (best && p.x * d > 25 && gd < 38 && press > 3 && (best.x - p.x) * d < 2) best = null;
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
  const sprint = press > 7 && p.x * d > -5 && p.stamina > 0.4;
  const n2 = len(dx, dz) || 1; dx /= n2; dz /= n2;
  const intent = Math.atan2(dz, dx);
  if (reach > 0.75) {
    const behind = dx * (m.ball.x - p.x) + dz * (m.ball.z - p.z) < 0;
    const k = behind && reach > 0.9 ? 1 : clamp((reach - 0.75) / 0.9, 0, 0.9);
    dx = dx * (1 - k) + (m.ball.x - p.x) / reach * k; dz = dz * (1 - k) + (m.ball.z - p.z) / reach * k;
  }
  movePlayer(p, dx * (press < 2.5 ? 0.75 : 0.95), dz * (press < 2.5 ? 0.75 : 0.95), sprint, dt, sk.speed, { ball: true, intent });
}
