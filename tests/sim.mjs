// Headless engine test: full AI-vs-AI matches with invariant checks.
import assert from 'node:assert';
import { Match } from '../src/gameplay/match.js';
import { TEAMS, lineup } from '../src/teams/teams.js';
import { FORMATIONS } from '../src/teams/formations.js';

for (const t of TEAMS) for (const f of Object.keys(FORMATIONS)) {
  const { starters } = lineup(t, f);
  assert.equal(starters.length, 11);
  assert.equal(new Set(t.squad.map((p) => p.num)).size, t.squad.length, `duplicate numbers in ${t.id}`);
}
const forms = Object.keys(FORMATIONS);
const total = {};
const N = Number(process.argv[2] || 8);
const diff = process.argv[3] || 'professional';
for (let i = 0; i < N; i++) {
  const m = new Match({ home: TEAMS[i % 12], away: TEAMS[(i + 5) % 12], formations: [forms[i % 4], forms[(i + 1) % 4]], duration: 240, userSide: null, difficulty: diff });
  let steps = 0, stuck = 0, lx = 0, lz = 0;
  while (m.phase !== 'full' && steps < 60 * 900) {
    m.update(1 / 60);
    for (const e of m.drain()) total[e.type] = (total[e.type] || 0) + 1;
    if (m.phase === 'half') m.secondHalf();
    const b = m.ball;
    assert.ok([b.x, b.y, b.z, b.vx, b.vz].every(Number.isFinite), 'ball went NaN');
    for (const p of m.players) assert.ok(Number.isFinite(p.x + p.z + p.face), `player NaN ${p.id}`);
    if (++steps % 600 === 0) { if (Math.hypot(b.x - lx, b.z - lz) < 0.05) { stuck++; console.log("still", m.phase, m.restart?.type, b.x.toFixed(1), b.y.toFixed(2), b.z.toFixed(1), m.owner?.slot.role, m.owner?.state, m.clock|0); } lx = b.x; lz = b.z; }
  }
  assert.equal(m.phase, 'full', 'match did not finish');
  assert.ok(stuck < 3, `ball stuck ${stuck} times`);
  for (const k of Object.keys(m.stats[0])) total['st_' + k] = (total['st_' + k] || 0) + m.stats[0][k] + m.stats[1][k];
  console.log(`${m.teams[0].short} ${m.score[0]}-${m.score[1]} ${m.teams[1].short}`);
}
console.log('per match:', Object.fromEntries(Object.entries(total).map(([k, v]) => [k, +(v / N).toFixed(1)])));
