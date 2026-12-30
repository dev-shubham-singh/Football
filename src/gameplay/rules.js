import { clamp, len, dist } from '../core/math.js';
import { PITCH } from '../core/config.js';
import { placeBall } from '../physics/ball.js';
import { setState } from '../players/player.js';
import { offsideLine } from '../ai/teamai.js';

export const RESTART_LABEL = { kickoff: 'KICK OFF', throwin: 'THROW-IN', corner: 'CORNER', goalkick: 'GOAL KICK', freekick: 'FREE KICK', penalty: 'PENALTY' };

export function formationPos(m, p, kickTeam) {
  const d = m.dir[p.team], s = p.slot;
  let x = -PITCH.HL + s.x * PITCH.HL * 1.25;
  if (s.role === 'GK') x = -PITCH.HL + 1.5;
  x = Math.min(x, -1.2);
  if (p.team !== kickTeam && len(x, s.z * PITCH.HW) < 10) x = -10;
  return { x: x * d, z: s.z * PITCH.HW * 0.85 };
}

function put(p, x, z, face) {
  p.x = x; p.z = z; p.vx = p.vz = 0; p.cool = 0; p.hold = 0; p.react = null;
  setState(p, 'run');
  if (face !== undefined) p.face = face;
}

/** Set every player for a dead ball. */
export function setupRestart(m, type, team, x = 0, z = 0) {
  const b = m.ball, d = m.dir[team];
  m.owner = null; m.intended = null; m.passer = null; m.shot = null; m.offsideFlag = null;
  if (type === 'penalty') { x = d * (PITCH.HL - PITCH.SPOT); z = 0; }
  if (type === 'goalkick') { x = -d * (PITCH.HL - PITCH.SIX_D); z = (z >= 0 ? 1 : -1) * 6; }
  if (type === 'corner') { x = d * (PITCH.HL - 0.3); z = (z >= 0 ? 1 : -1) * (PITCH.HW - 0.3); }
  if (type === 'throwin') { z = Math.sign(z || 1) * PITCH.HW; x = clamp(x, -PITCH.HL + 1, PITCH.HL - 1); }
  placeBall(b, x, z);
  const active = m.players.filter((p) => !p.off);
  if (type === 'kickoff') {
    for (const p of active) { const f = formationPos(m, p, team); put(p, f.x, f.z, m.dir[p.team] > 0 ? 0 : Math.PI); }
  } else {
    // Keep a sensible team shape around the dead ball.
    for (const p of active) {
      const pd = m.dir[p.team];
      let px = (p.slot.x - 0.5) * PITCH.L * 0.75 + x * pd * 0.6 + (p.team === team ? 7 : -5);
      let pz = p.slot.z * PITCH.HW * 0.7 + z * 0.3;
      if (p.slot.role === 'GK') { px = -PITCH.HL + 1; pz = clamp(z * 0.06, -2, 2); }
      put(p, clamp(px, -PITCH.HL + 1, PITCH.HL - 4) * pd, clamp(pz, -PITCH.HW + 1, PITCH.HW - 1));
      p.face = Math.atan2(z - p.z, x - p.x);
    }
  }
  const mates = active.filter((p) => p.team === team && p.slot.role !== 'GK');
  let taker;
  if (type === 'goalkick') taker = m.players[team * 11];
  else if (type === 'penalty' || type === 'freekick' && Math.abs(x - d * PITCH.HL) < 32) taker = mates.reduce((a, c) => (c.attrs.shooting > a.attrs.shooting ? c : a));
  else if (type === 'kickoff') taker = mates.reduce((a, c) => (c.slot.x > a.slot.x ? c : a));
  else if (type === 'corner') taker = mates.reduce((a, c) => (c.attrs.passing > a.attrs.passing ? c : a));
  else taker = mates.reduce((a, c) => (len(c.x - x, c.z - z) < len(a.x - x, a.z - z) ? c : a));
  if (m.locked && m.locked.team === team && (type === 'penalty')) taker = m.locked;

  const goalX = d * PITCH.HL;
  let face = Math.atan2(-z, (type === 'throwin' ? x + d * 8 : goalX) - x);
  if (type === 'kickoff') face = d > 0 ? Math.PI : 0;
  if (type === 'corner') face = Math.atan2(-z, -d * 9);
  put(taker, x - Math.cos(face) * 0.7, z - Math.sin(face) * 0.7, face);

  if (type === 'kickoff') {
    const second = mates.filter((p) => p !== taker).reduce((a, c) => (c.slot.x > a.slot.x ? c : a));
    put(second, -d * 1.5, 6, -Math.PI / 2);
  }
  if (type === 'corner') {
    let i = 0;
    for (const p of mates) {
      if (p === taker || p.slot.role === 'CB' && i > 3) continue;
      if (i >= 5) break;
      put(p, goalX - d * (6 + (i % 3) * 3), -7 + i * 3.4, Math.atan2(z, 0)); i++;
    }
    const defs = active.filter((p) => p.team !== team && p.slot.role !== 'GK');
    for (let j = 0; j < 7 && j < defs.length; j++) put(defs[j], goalX - d * (4.5 + (j % 3) * 3), -6 + j * 2.2);
  }
  if (type === 'penalty') {
    let i = 0;
    for (const p of active) {
      if (p === taker || p.slot.role === 'GK') continue;
      put(p, goalX - d * (PITCH.BOX_D + 3 + (i % 3) * 2), -18 + (i * 1.85), Math.atan2(0, d)); i++;
    }
    put(m.players[(1 - team) * 11], goalX - d * 0.3, 0, Math.atan2(0, -d));
  }
  if (type === 'freekick' || type === 'corner') {
    // Opponents must be 9.15 m away.
    for (const p of active) {
      if (p.team === team || p.slot.role === 'GK') continue;
      const dd = len(p.x - x, p.z - z);
      if (dd < 9.3) { const a = dd > 0.1 ? Math.atan2(p.z - z, p.x - x) : Math.atan2(0, -d); p.x = x + Math.cos(a) * 9.4; p.z = z + Math.sin(a) * 9.4; }
    }
  }
  if (type === 'freekick' && len(goalX - x, z) < 32) {
    // Defensive wall on the near-post line.
    const a = Math.atan2(-z * 0.85, goalX - x);
    const wall = active.filter((p) => p.team !== team && p.slot.role !== 'GK').sort((p, q) => dist(p, b) - dist(q, b)).slice(0, 4);
    wall.forEach((p, i) => put(p, x + Math.cos(a) * 9.3 - Math.sin(a) * (i - 1.5) * 0.65, z + Math.sin(a) * 9.3 + Math.cos(a) * (i - 1.5) * 0.65, a + Math.PI));
    m.wall = wall;
  }
  m.phase = 'restart';
  m.restart = { type, team, x, z, taker, t: 0 };
  if (!m.locked) m.seats.forEach((seat, t) => {
    if (!seat) return;
    if (t === team) return m.setControlled(taker);
    const mine = active.filter((p) => p.team === t && p.slot.role !== 'GK').sort((p, q) => dist(p, b) - dist(q, b))[0];
    if (mine) m.setControlled(mine);
  });
  m.emit('restart', { kind: type, team });
}

/** Record which attackers are in an offside position at the moment a pass is played. */
export function offsideCheck(m, passer) {
  m.offsideFlag = null;
  if (!m.rules.offside || m.noOffside) return;
  const d = m.dir[passer.team], line = offsideLine(m, 1 - passer.team), bx = m.ball.x * d;
  const ids = new Set();
  for (const p of m.players) {
    if (p.team !== passer.team || p === passer || p.off) continue;
    const v = p.x * d;
    if (v > 0 && v > bx + 0.1 && v > line + 0.25) ids.add(p.id);
  }
  if (ids.size) m.offsideFlag = { team: passer.team, ids };
}

export function callFoul(m, offender, victim, reckless) {
  m.stats[offender.team].fouls++;
  setState(victim, 'down', 1.1);
  let card = null;
  if (reckless || Math.random() < 0.12) {
    card = 'yellow';
    offender.yellow++;
    m.stats[offender.team].yellows++;
    const sendOff = offender.yellow >= 2 && offender.slot.role !== 'GK' && offender !== m.locked;
    if (sendOff) { card = 'red'; m.stats[offender.team].reds++; }
  }
  const team = victim.team;
  const inBox = m.inBox(offender.team, victim.x, victim.z);
  m.emit('foul', { team, card, name: offender.name, penalty: inBox });
  m.pending = { type: inBox ? 'penalty' : 'freekick', team, x: victim.x, z: victim.z, t: 1.4, sendOff: card === 'red' ? offender : null };
  m.phase = 'dead';
  m.owner = null;
  m.ball.vx *= 0.2; m.ball.vz *= 0.2;
}

/** Goal / out-of-play detection. */
export function checkBounds(m) {
  const b = m.ball, ax = Math.abs(b.x), az = Math.abs(b.z);
  if (ax > PITCH.HL + 0.11) {
    const side = Math.sign(b.x);
    const attacking = m.dir[0] === side ? 0 : 1;
    if (az < PITCH.GOAL_HW && b.y < PITCH.GOAL_H) return m.goal(attacking);
    const last = m.lastTouch ? m.lastTouch.team : attacking;
    if (m.shot && az < PITCH.GOAL_HW + 2.5) m.emit('miss', { team: m.shot.team });
    if (m.rules.drill) return m.drillOut();
    if (last === attacking) return m.deadBall('goalkick', 1 - attacking, b.x, b.z);
    m.stats[attacking].corners++;
    return m.deadBall('corner', attacking, b.x, b.z);
  }
  if (az > PITCH.HW + 0.11) {
    if (m.rules.drill) return m.drillOut();
    const team = m.lastTouch ? 1 - m.lastTouch.team : 0;
    return m.deadBall('throwin', team, b.x, b.z);
  }
}
