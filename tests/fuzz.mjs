// A random "human" plays full matches: exercises set pieces, switching, tackles, substitutions and career lock.
import assert from 'node:assert';
import { Match } from '../src/gameplay/match.js';
import { TEAMS } from '../src/teams/teams.js';

const TYPES = ['pass', 'through', 'shoot', 'lob', 'finesse', 'tackle', 'slide', 'switch'];
const hero = { name: 'T', role: 'ST', num: 9, look: { skin: 1, hair: 1, style: 0, height: 1 }, attrs: { pace: 70, shooting: 70, passing: 70, dribbling: 70, defending: 50, physical: 60, keeping: 20 } };
const total = { goals: 0, fouls: 0, pens: 0, subs: 0 };
for (let i = 0; i < 24; i++) {
  const m = new Match({ home: TEAMS[i % 12], away: TEAMS[(i + 7) % 12], duration: 120, userSide: 0, locked: i % 4 === 0 ? hero : null, difficulty: ['beginner', 'worldclass'][i % 2] });
  let input = { x: 0, z: 0, actions: [] }, f = 0;
  for (; f < 60 * 600 && m.phase !== 'full'; f++) {
    if (f % 20 === 0) {
      const a = Math.random() * 7;
      input = { x: Math.cos(a), z: Math.sin(a), sprint: Math.random() < 0.5, shield: Math.random() < 0.1, press: Math.random() < 0.2, actions: [] };
    }
    input.actions = f % 33 === 0 ? [{ type: TYPES[(Math.random() * TYPES.length) | 0], power: Math.random() }] : [];
    m.update(1 / 60, input);
    for (const e of m.drain()) if (e.type === 'foul') { total.fouls++; if (e.penalty) total.pens++; }
    if (m.phase === 'half') m.secondHalf();
    if (f === 2000 && m.substitute(5, 1)) total.subs++;
    assert.ok(Number.isFinite(m.ball.x + m.ball.y + m.ball.z), 'ball NaN');
    assert.ok(!m.controlled.off, 'controlling a sent-off player');
  }
  assert.equal(m.phase, 'full', `match ${i} stalled in ${m.phase} ${m.restart?.type}`);
  total.goals += m.score[0] + m.score[1];
}
console.log('fuzz OK', total);
