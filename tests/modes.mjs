// Shootout, training, tournament and career logic.
import assert from 'node:assert';
import { Match } from '../src/gameplay/match.js';
import { TEAMS } from '../src/teams/teams.js';
import { Shootout } from '../src/gamemodes/shootout.js';
import { Drill, DRILLS } from '../src/gamemodes/training.js';
import { newTournament, completeRound, userTie } from '../src/gamemodes/tournament.js';
import { newCareer, completeMatch, upgrade, seasonOver, startSeason } from '../src/gamemodes/career.js';

const press = (type) => ({ x: 0, z: 0, actions: [{ type, power: 0.5 }] });
const idle = { x: 0, z: 0, actions: [] };

let goals = 0, kicks = 0;
for (let i = 0; i < 20; i++) {
  const m = new Match({ home: TEAMS[i % 12], away: TEAMS[(i + 1) % 12], mode: 'shootout', userSide: null });
  const s = new Shootout(m);
  for (let f = 0; f < 60 * 400 && s.winner === null; f++) { m.update(1 / 60); s.update(1 / 60, m.drain()); }
  assert.notEqual(s.winner, null, 'shootout never ended');
  goals += s.score(0) + s.score(1); kicks += s.kicks[0].length + s.kicks[1].length;
}
console.log('penalty conversion', (goals / kicks).toFixed(2));

for (const key of Object.keys(DRILLS)) {
  const m = new Match({ home: TEAMS[0], away: TEAMS[1], mode: 'training' });
  const d = new Drill(m, key);
  for (let f = 0; f < 60 * 300 && !d.done; f++) {
    let input = idle;
    if (f % 90 === 45) input = press(key === 'passing' ? 'pass' : 'shoot');
    if (key === 'dribbling') {
      const h = d.hero, g = d.target, dx = g.x - h.x, dz = g.z - h.z, n = Math.hypot(dx, dz) || 1;
      input = { x: dx / n, z: dz / n, actions: [] };
    } else if (key === 'passing' && d.target && m.controlled) {
      input = { ...input, x: (d.target.x - m.controlled.x) / 20, z: (d.target.z - m.controlled.z) / 20 };
      const n = Math.hypot(input.x, input.z) || 1; input.x /= n; input.z /= n;
    }
    m.update(1 / 60, input); d.update(1 / 60, m.drain());
  }
  assert.ok(d.done, `${key} drill never finished (${d.tries}/${d.def.attempts})`);
  console.log(key, `${d.score}/${d.def.attempts}`);
}

for (let i = 0; i < 40; i++) {
  const t = newTournament(TEAMS[i % 12].id);
  while (!t.champion) completeRound(t, userTie(t) ? [i % 3, 1] : undefined, i % 3 === 1 ? [5, 4] : null);
  assert.equal(t.rounds.length, 3);
}
const c = newCareer({ name: 'T', role: 'ST', num: 9, teamId: 'aur', look: { skin: 1, hair: 1, style: 0, height: 1 } });
assert.ok(upgrade(c, 'pace'));
while (!seasonOver(c)) completeMatch(c, [2, 1], { goals: 1, assists: 0, tackles: 1 });
assert.equal(c.apps, 11);
assert.ok(c.table.every((r) => r.p === 11), 'uneven league table');
startSeason(c);
const m = new Match({ home: TEAMS[0], away: TEAMS[1], locked: c.player, userSide: 0 });
assert.equal(m.controlled.name, 'T');
for (let f = 0; f < 3000; f++) m.update(1 / 60, f % 50 ? idle : press('pass'));
assert.equal(m.controlled.name, 'T', 'career lock lost');
console.log('tournament + career OK');
