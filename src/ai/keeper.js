import { clamp, len, dist } from '../core/math.js';
import { PITCH } from '../core/config.js';
import { predict } from '../physics/ball.js';
import { setState, movePlayer } from '../players/player.js';

const keeperSkill = (m, k) => (k.attrs.keeping / 85) * (m.userSide === k.team ? 1 : m.diff.keeper);

/** Positioning, reading shots and diving. */
export function keeperThink(m, k, dt) {
  if (k.state !== 'run') return;
  const own = -m.dir[k.team] * PITCH.HL, b = m.ball, skill = keeperSkill(m, k);
  if (m.owner === k) { movePlayer(k, 0, 0, false, dt); return; }
  const toward = (b.vx * Math.sign(own)) > 7 && !m.owner;
  if (toward) {
    k.react = (k.react ?? clamp(0.36 - (skill - 1) * 0.3, 0.16, 0.55)) - dt;
    if (k.react <= 0) {
      const path = predict(b, 1.4, 0.05);
      const hit = path.find((s) => Math.abs(s.x - own) < Math.abs(k.x - own) + 0.3);
      if (hit && Math.abs(hit.z) < PITCH.GOAL_HW + 1 && hit.y < 3) {
        const off = hit.z - k.z;
        if ((Math.abs(off) > 0.7 || hit.y > 1.7) && hit.t < 0.6) {
          const sp = Math.min(3.8 * skill, Math.abs(off) / Math.max(0.12, hit.t));
          k.vz = Math.sign(off) * sp; k.vx = 0;
          k.diveZ = Math.sign(off); k.diveY = clamp(hit.y, 0.2, 2.3);
          k.face = Math.atan2(0, m.dir[k.team]);
          setState(k, 'dive', 0.75);
          m.emit('dive');
        } else movePlayer(k, 0, clamp(off * 2, -1, 1), false, dt);
        return;
      }
    } else { movePlayer(k, 0, 0, false, dt); return; }
  } else k.react = null;

  // Sweep up a loose ball inside the box if no opponent gets there first.
  if (!m.owner && m.inBox(k.team, b.x, b.z) && len(b.vx, b.vz) < 9) {
    const mine = dist(k, b);
    if (!m.players.some((o) => o.team !== k.team && dist(o, b) < mine)) {
      movePlayer(k, b.x - k.x, b.z - k.z, mine > 4, dt); return;
    }
  }
  const gx = b.x - own, gz = b.z, d = len(gx, gz) || 1;
  const out = clamp(d * 0.12, 0.8, m.owner && m.owner.team !== k.team && d < 18 ? 6 : 3.5);
  const tx = own + (gx / d) * out, tz = clamp((gz / d) * out, -3.2, 3.2);
  const ex = tx - k.x, ez = tz - k.z, e = len(ex, ez);
  movePlayer(k, e > 0.25 ? ex / Math.max(e, 1.5) : 0, e > 0.25 ? ez / Math.max(e, 1.5) : 0, e > 5, dt);
  if (e < 1) k.face = Math.atan2(b.z - k.z, b.x - k.x);
}

/** Returns true if the keeper stopped the ball this step. */
export function keeperSave(m, k) {
  const b = m.ball;
  if (m.owner === k || k.cool > 0 || k.off || !m.inBox(k.team, k.x, k.z) || !m.inBox(k.team, b.x, b.z)) return false;
  const skill = keeperSkill(m, k);
  let d;
  if (k.state === 'dive') {
    // Body is a segment from the hips toward the dive direction.
    const cz = clamp(b.z, k.z - (k.diveZ < 0 ? 1.2 : 0.3), k.z + (k.diveZ > 0 ? 1.2 : 0.3));
    d = Math.hypot(b.x - k.x, b.z - cz, (b.y - k.diveY) * 0.75);
    if (d > 0.43 * skill) return false;
  } else {
    d = len(b.x - k.x, b.z - k.z);
    if (d > 0.66 || b.y > 2.6 * k.look.height) return false;
  }
  const speed = Math.hypot(b.vx, b.vy, b.vz);
  const opp = m.lastTouch && m.lastTouch.team !== k.team;
  if (m.owner && m.owner.team !== k.team) {
    // Smother at an attacker's feet.
    if (d > 0.8 || Math.random() > 0.05 * skill) return false;
    m.owner.cool = 0.8; setState(m.owner, 'stumble', 0.5); m.owner = null;
  } else if (m.owner) return false;
  if (speed > 9 && opp) {
    m.stats[k.team].saves++; k.stat.saves++;
    if (m.shot && !m.shot.onTargetCounted) { m.stats[m.shot.team].onTarget++; m.shot.onTargetCounted = true; }
  }
  if (speed < 17 * skill || Math.random() < 0.25 * skill) {
    m.give(k); k.hold = 1.4;
    m.emit('save', { caught: true });
  } else {
    const away = m.dir[k.team];
    b.vx = away * speed * 0.25; b.vz = (b.z >= k.z ? 1 : -1) * speed * (0.25 + Math.random() * 0.2);
    b.vy = 2 + Math.random() * 3;
    // Low shots near the post are sometimes turned behind for a corner.
    if (Math.abs(b.z) > 2 && Math.random() < 0.7) b.vx = -away * speed * 0.2;
    m.touch(k); k.cool = 0.5;
    m.emit('save', { caught: false });
  }
  return true;
}
