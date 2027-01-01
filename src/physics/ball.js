import { PITCH } from '../core/config.js';
export const R = 0.11, G = 9.81;
const DRAG = 0.011, ROLL = 1.7, BOUNCE = 0.62, POST_R = 0.07;

export function makeBall() { return { x: 0, y: R, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 }; }
export function placeBall(b, x, z, y = R) { b.x = x; b.y = y; b.z = z; b.vx = b.vy = b.vz = b.spin = b.grip = 0; }

/** Advance free-flight physics. Returns 'bounce' | 'post' | 'net' | null. */
export function stepBall(b, dt) {
  let ev = null;
  const air = b.y > R + 0.02;
  const sp = Math.hypot(b.vx, b.vy, b.vz);
  const drag = Math.max(0, 1 - DRAG * sp * dt);
  b.vx *= drag; b.vy *= drag; b.vz *= drag;
  if (b.spin) {
    // Magnus effect: rotate horizontal velocity at `spin` radians per second.
    const a = b.spin * dt * (air ? 1 : 0.25), c = Math.cos(a), s = Math.sin(a);
    const vx = b.vx * c - b.vz * s;
    b.vz = b.vx * s + b.vz * c; b.vx = vx;
    b.spin *= Math.max(0, 1 - (air ? 0.25 : 2.5) * dt);
  }
  if (air) b.vy -= G * dt;
  else {
    const h = Math.hypot(b.vx, b.vz);
    if (h > 0) {
      const k = Math.max(0, h - ROLL * dt) / h;
      b.vx *= k; b.vz *= k;
    }
  }
  const px = b.x, py = b.y, pz = b.z;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  if (b.y < R) {
    b.y = R;
    if (b.vy < -1.2) {
      const hold = b.grip ? 0.55 : 0.86;
      b.vy = -b.vy * BOUNCE; b.vx *= hold; b.vz *= hold; b.grip = 0; ev = 'bounce';
    }
    else b.vy = 0;
  }
  return collideGoal(b, px, py, pz) || ev;
}

function collideGoal(b, px, py, pz) {
  if (Math.abs(b.x) < PITCH.HL - 1) return null;
  const side = Math.sign(b.x), gx = side * PITCH.HL, hw = PITCH.GOAL_HW, H = PITCH.GOAL_H;
  const hit = (dx, dy, dz) => {
    const d = Math.hypot(dx, dy, dz), min = R + POST_R;
    if (d >= min || d === 0) return false;
    const nx = dx / d, ny = dy / d, nz = dz / d;
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (vn < 0) { b.vx -= 1.65 * vn * nx; b.vy -= 1.65 * vn * ny; b.vz -= 1.65 * vn * nz; }
    b.x += nx * (min - d); b.y += ny * (min - d); b.z += nz * (min - d);
    return true;
  };
  if (b.y < H + 0.1) {
    for (const s of [-1, 1]) if (hit(b.x - gx, 0, b.z - s * hw)) return 'post';
  }
  if (Math.abs(b.z) < hw && hit(b.x - gx, b.y - H, 0)) return 'post';
  // Net: a ball that crossed the line between the posts is held by the back, sides and roof.
  const depth = (b.x - gx) * side, pdepth = (px - gx) * side;
  const insideBefore = pdepth > 0 && Math.abs(pz) < hw && py < H;
  if (insideBefore) {
    let net = null;
    if (depth > PITCH.NET - R) { b.x = gx + side * (PITCH.NET - R); b.vx *= -0.1; b.vz *= 0.4; net = 'net'; }
    if (Math.abs(b.z) > hw - R) { b.z = Math.sign(b.z) * (hw - R); b.vz *= -0.1; b.vx *= 0.4; net = 'net'; }
    if (b.y > H - R) { b.y = H - R; b.vy = Math.min(0, b.vy); net = 'net'; }
    return net;
  }
  // Outside of the net.
  if (depth > 0 && depth < PITCH.NET && b.y < H && Math.abs(pz) >= hw && Math.abs(b.z) < hw) { b.z = Math.sign(pz) * hw; b.vz *= -0.2; }
  return null;
}

/** Initial rolling speed needed to cover `d` metres and arrive at `arrive` m/s. */
export function rollSpeedFor(d, arrive = 4) {
  let v = arrive, s = 0;
  const dt = 0.04;
  while (s < d && v < 34) { v += (ROLL + DRAG * v * v) * dt; s += v * dt; }
  return v;
}

/** Launch speed for a lofted ball at elevation `elev` to first land `d` metres away. */
export function loftSpeedFor(d, elev) {
  let lo = 4, hi = 40;
  for (let i = 0; i < 14; i++) {
    const v = (lo + hi) / 2;
    let x = 0, y = R, vx = v * Math.cos(elev), vy = v * Math.sin(elev);
    do {
      const k = 1 - DRAG * Math.hypot(vx, vy) * 0.03;
      vx *= k; vy *= k; vy -= G * 0.03; x += vx * 0.03; y += vy * 0.03;
    } while (y > R);
    if (x < d) lo = v; else hi = v;
  }
  return lo;
}

/** Sample the future path of the ball (used by AI and goalkeepers). */
export function predict(b, seconds, step = 0.1) {
  const c = { ...b }, out = [];
  for (let t = step; t <= seconds + 1e-6; t += step) {
    stepBall(c, step / 2); stepBall(c, step / 2);
    out.push({ t, x: c.x, y: c.y, z: c.z });
  }
  return out;
}

/** Vertical launch speed so a shot with horizontal speed `vh` is at height \`ty\` after \`d\` metres. */
export function liftFor(d, vh, y0, ty) {
  let lo = -7, hi = 16;
  for (let i = 0; i < 12; i++) {
    const vy = (lo + hi) / 2, c = { x: 0, y: y0, z: 0, vx: vh, vy, vz: 0, spin: 0 };
    let n = 0;
    while (c.x < d && n++ < 150) stepBall(c, 0.02);
    if (c.x < d || c.y < ty) lo = vy; else hi = vy;
  }
  return lo;
}
