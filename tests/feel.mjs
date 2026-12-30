// Movement, ball control and passing behave like football, not like ice.
import assert from 'node:assert';
import { createPlayer, movePlayer, integrate, setState } from '../src/players/player.js';
import { Match } from '../src/gameplay/match.js';
import { doPass } from '../src/gameplay/actions.js';
import { placeBall } from '../src/physics/ball.js';
import { TEAMS } from '../src/teams/teams.js';

const DT = 1 / 60;
const speedOf = (p) => Math.hypot(p.vx, p.vz);
const athlete = (pace = 80) => createPlayer({ attrs: { pace, dribbling: 75, physical: 70 }, look: { height: 1 } }, 0, 9, { role: 'ST' });
const run = (p, x, z, sprint, secs, opts) => { for (let i = 0; i < secs * 60; i++) { movePlayer(p, x, z, sprint, DT, 1, opts); integrate(p, DT); } };

// Speed bands: walk, jog, run, sprint.
for (const [stick, sprint, lo, hi] of [[0.25, false, 1.5, 2], [0.7, false, 2.5, 3.5], [1, false, 4, 5.5], [1, true, 6, 8.5]]) {
  const p = athlete(); run(p, stick, 0, sprint, 5);
  assert.ok(speedOf(p) >= lo && speedOf(p) <= hi, `stick ${stick} sprint ${sprint}: ${speedOf(p).toFixed(2)}`);
}
const fast = athlete(94), slow = athlete(60); run(fast, 1, 0, true, 5); run(slow, 1, 0, true, 5);
assert.ok(speedOf(fast) - speedOf(slow) > 1, 'pace attribute must matter');

// Gradual start, controlled stop.
let p = athlete(); run(p, 1, 0, true, 0.4);
assert.ok(speedOf(p) < 3, `too quick off the mark: ${speedOf(p)}`);
run(p, 1, 0, true, 4);
let x = p.x; run(p, 0, 0, false, 2);
assert.ok(speedOf(p) === 0 && p.x - x > 1.5 && p.x - x < 6, `stopping distance ${(p.x - x).toFixed(1)}`);

// Turning: velocity never points away from the heading it had by more than grip allows.
for (const speed of [false, true]) {
  p = athlete(); run(p, 1, 0, speed, 3);
  let last = Math.atan2(p.vz, p.vx), worst = 0;
  for (let i = 0; i < 150; i++) {
    movePlayer(p, 0, 1, speed, DT); integrate(p, DT);
    if (speedOf(p) > 1) { const a = Math.atan2(p.vz, p.vx); worst = Math.max(worst, Math.abs(a - last) * speedOf(p) / DT); last = a; }
  }
  assert.ok(worst <= 10.5, `sideways grip exceeded: ${worst.toFixed(1)} m/s²`);
  assert.ok(Math.abs(Math.atan2(p.vz, p.vx) - Math.PI / 2) < 0.05, 'turn never completed');
}
// Reversing means braking first.
p = athlete(); run(p, 1, 0, true, 3); run(p, -1, 0, true, 0.3);
assert.ok(p.vx > 2, 'reversed direction instantly');

// Dribbling: the ball rolls free, stays in reach, and never jumps.
function dribbler(sprint) {
  const m = new Match({ home: TEAMS[0], away: TEAMS[1], mode: 'training' });
  m.rules.passive = true;
  const h = m.players[9];
  for (const q of m.players) q.off = q !== h;
  Object.assign(h, { x: -30, z: 0, vx: 0, vz: 0, face: 0 }); setState(h, 'run');
  placeBall(m.ball, -29.4, 0);
  Object.assign(m, { phase: 'play', owner: h, lastTouch: h, controlled: h, pending: null });
  return { m, h };
}
const gaps = {};
for (const sprint of [false, true]) {
  const { m, h } = dribbler();
  let bx = m.ball.x, bz = m.ball.z, max = 0, turnMax = 0;
  for (let i = 0; i < 420; i++) {
    const turned = i > 240;
    m.update(DT, { x: turned ? 0 : 1, z: turned ? 1 : 0, sprint, actions: [] });
    assert.ok(Math.hypot(m.ball.x - bx, m.ball.z - bz) < 0.25, 'ball teleported');
    bx = m.ball.x; bz = m.ball.z;
    const gap = Math.hypot(bx - h.x, bz - h.z);
    if (i > 90 && !turned) max = Math.max(max, gap);
    if (turned) turnMax = Math.max(turnMax, gap);
  }
  assert.equal(m.owner, h, 'lost the ball while dribbling alone');
  assert.ok(turnMax < 3.2, `ball ran ${turnMax.toFixed(1)} m away on the turn`);
  gaps[sprint] = max;
}
assert.ok(gaps[true] > gaps[false] + 0.2, `sprint touches should be longer: ${gaps[false]} ${gaps[true]}`);

// Passing: every type finds the man it was aimed at.
const success = {};
for (const [name, type, power, tx, tz] of [['short', 'pass', 0.1, 10, 4], ['driven', 'pass', 0.8, 25, -6], ['through', 'through', 0.3, 14, 8], ['lob', 'lob', 0.4, 28, 10], ['long', 'lob', 0.9, 42, -15]]) {
  let ok = 0;
  for (let n = 0; n < 40; n++) {
    const { m, h } = dribbler();
    const q = m.players[10], near = m.players[8];
    for (const [r, rx, rz] of [[q, -30 + tx, tz], [near, -34, -3]]) { r.off = false; Object.assign(r, { x: rx, z: rz, vx: 0, vz: 0, face: Math.PI }); setState(r, 'run'); }
    const t = doPass(m, h, type, tx, tz, power);
    assert.equal(t, q, `${name}: aimed at the far man, picked another`);
    for (let i = 0; i < 360 && m.owner !== q; i++) m.update(DT, { x: 0, z: 0, actions: [] });
    if (m.owner === q) ok++;
  }
  success[name] = `${ok}/40`;
  assert.ok(ok >= 30, `${name} pass completion ${ok}/40`);
}
console.log('feel OK', { dribbleGapJog: +gaps[false].toFixed(2), dribbleGapSprint: +gaps[true].toFixed(2), ...success });
