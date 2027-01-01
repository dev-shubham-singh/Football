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
const pace01 = (p) => clamp((p.attrs.pace - 50) / 45, 0, 1);
const tired = (p) => 0.85 + 0.15 * p.stamina;
/** Metres per second. Sprinting spans 6.3 to 8.3 across the pace range. */
export const topSpeed = (p, sprint) => (sprint ? 6.3 + pace01(p) * 2.0 : 4.3 + pace01(p) * 0.9) * tired(p);
export const WALK = 1.7, JOG = 3.1;
const BRAKE = 6.5;          // m/s² when stopping
const GRIP = 10;                      // lateral m/s² available for turning

/** Stick deflection 0..1 to target speed: walk, jog, then run. */
function paceFor(p, mag) {
  if (mag < 0.35) return WALK * clamp(mag / 0.25, 0.6, 1);
  if (mag < 0.7) return WALK + (JOG - WALK) * (mag - 0.35) / 0.35;
  return JOG + (topSpeed(p, false) - JOG) * clamp((mag - 0.7) / 0.28, 0, 1);
}

/**
 * Momentum-based locomotion shared by the user and the CPU. Velocity always has a
 * heading and a speed: the heading can only rotate as fast as grip allows, so there
 * is no sideways drift. opts: { ball, faceAt (jockey), cap (m/s) }.
 */
export function movePlayer(p, dx, dz, sprint, dt, speedMul = 1, opts = {}) {
  const mag = Math.min(1, len(dx, dz));
  let speed = len(p.vx, p.vz);
  let heading = speed > 0.05 ? Math.atan2(p.vz, p.vx) : p.face;
  const moving = mag > 0.08;
  p.sprint = sprint && mag > 0.5 && p.stamina > 0.08;
  let want = 0, aim = heading;
  if (moving) {
    aim = Math.atan2(dz, dx);
    p.intent = opts.intent ?? aim;
    want = (p.sprint ? topSpeed(p, true) : paceFor(p, mag)) * speedMul;
    if (opts.ball) want *= (p.sprint ? 0.84 : 0.9) + p.attrs.dribbling * 0.0006;
    if (opts.faceAt !== undefined) {
      // Jockeying: side steps are slower than running, back-pedalling slower still.
      const off = Math.abs(angleDiff(aim, opts.faceAt));
      want = Math.min(want, off < 0.8 ? 4.2 : off < 2.2 ? 3.2 : 2.6);
    }
    if (opts.cap !== undefined) want = Math.min(want, opts.cap);
  }

  let turn = moving ? angleDiff(aim, heading) : 0;
  const sharp = Math.abs(turn);
  if (speed < 0.6 && moving) {
    heading = aim; turn = 0;
    // Get the body round before pushing off.
    want *= clamp(Math.cos(angleDiff(aim, p.face)) * 0.6 + 0.6, 0.3, 1);
    if (opts.faceAt !== undefined) want = Math.max(want, Math.min(2.2, paceFor(p, mag)));
  } else if (sharp > 2.3) {
    want = 0;                               // reversing: brake first, then push back
  } else if (sharp > 0.55) {
    want *= clamp(1.25 - sharp * 0.5, 0.3, 1); // cut speed for a sharp turn
  }
  if (sharp <= 2.3 && turn) {
    // Agile dribblers cut tighter; strong, heavy players a little wider.
    const agile = 1 + ((p.attrs.dribbling ?? 70) - 70) * 0.004 - ((p.attrs.physical ?? 70) - 70) * 0.001;
    const rate = Math.min(9, (opts.ball ? GRIP * 0.85 : GRIP) * clamp(agile, 0.9, 1.04) / Math.max(speed, 0.5));
    heading += clamp(turn, -rate * dt, rate * dt);
  }

  if (!moving) p.intent = undefined;

  if (speed < want) {
    // Strong first steps that fade as top speed approaches.
    const top = Math.max(want, topSpeed(p, p.sprint));
    const acc = (4.4 + pace01(p) * 1.8) * (1 - 0.72 * clamp(speed / top, 0, 1));
    speed = Math.min(want, speed + acc * dt);
  } else speed = Math.max(want, speed - (want === 0 ? BRAKE : BRAKE * 0.8) * dt);
  if (speed < 0.03) speed = 0;
  const along = p.vx * Math.cos(heading) + p.vz * Math.sin(heading);
  p.accel = (speed - Math.max(0, along)) / Math.max(dt, 1e-4);
  p.vx = Math.cos(heading) * speed; p.vz = Math.sin(heading) * speed;

  // The body turns toward where the player is going (or watching), never instantly.
  const look = opts.faceAt ?? (moving ? aim : speed > 0.4 ? heading : null);
  if (look !== null) {
    const rate = clamp(11 - speed * 0.85, 4, 11);
    p.face += clamp(angleDiff(look, p.face), -rate * dt, rate * dt);
  }
  const effort = speed > 5.6 ? -0.035 * (1.4 - p.attrs.physical / 100) : speed > 3.5 ? 0.004 : 0.03;
  p.stamina = clamp(p.stamina + effort * dt, 0.05, 1);
}

export function integrate(p, dt) {
  p.x += p.vx * dt; p.z += p.vz * dt;
  p.x = clamp(p.x, -PITCH.HL - 2.5, PITCH.HL + 2.5);
  p.z = clamp(p.z, -PITCH.HW - 2.5, PITCH.HW + 2.5);
  p.cool = Math.max(0, p.cool - dt);
  if (p.state !== 'run') {
    p.t -= dt;
    if (p.turnTo !== undefined) p.face += clamp(angleDiff(p.turnTo, p.face), -14 * dt, 14 * dt);
    // Ground friction while committed to an action, in m/s² so momentum carries.
    const friction = { slide: 6, dive: 10.5, celebrate: 0, kick: 4, header: 3, throw: 8 }[p.state] ?? 8;
    const speed = len(p.vx, p.vz);
    if (speed > 0) { const k = Math.max(0, speed - friction * dt) / speed; p.vx *= k; p.vz *= k; }
    if (p.t <= 0) {
      p.turnTo = undefined;
      const fall = p.state === 'slide' || p.state === 'dive';
      p.dived = p.state === 'dive';
      setState(p, fall ? 'down' : 'run', p.dived ? 0.95 : fall ? 0.45 : 0);
    }
  }
}

export function separate(players) {
  for (let i = 0; i < players.length; i++) {
    const a = players[i]; if (a.off) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j]; if (b.off) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 >= 0.74 || d2 === 0) continue;
      const d = Math.sqrt(d2), push = (0.86 - d) * 0.5, nx = dx / d, nz = dz / d;
      // Running into each other costs both their speed toward the other one.
      const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (closing > 0 && a.state === 'run' && b.state === 'run') {
        const k = closing * 0.35;
        a.vx -= nx * k; a.vz -= nz * k; b.vx += nx * k; b.vz += nz * k;
        if (closing > 1.2) {
          const jolt = Math.min(0.28, closing * 0.05);
          a.bump = (Math.sin(a.face) * nx - Math.cos(a.face) * nz) * jolt;
          b.bump = -(Math.sin(b.face) * nx - Math.cos(b.face) * nz) * jolt;
        }
      }
      // Stronger players give less ground.
      const wa = b.attrs.physical / (a.attrs.physical + b.attrs.physical);
      a.x -= nx * push * 2 * wa; a.z -= nz * push * 2 * wa;
      b.x += nx * push * 2 * (1 - wa); b.z += nz * push * 2 * (1 - wa);
    }
  }
}
