import { TEAMS, teamById } from '../teams/teams.js';
import { simulate } from './tournament.js';
import { load, save } from '../core/store.js';

export const POSITIONS = ['ST', 'LW', 'RW', 'CAM', 'CM', 'CDM', 'CB', 'LB', 'RB'];
export const ATTRS = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical'];

export function newCareer({ name, role, num, teamId, look }) {
  const base = { pace: 68, shooting: 62, passing: 64, dribbling: 65, defending: 45, physical: 62, keeping: 20 };
  if (['ST', 'LW', 'RW'].includes(role)) base.shooting += 7;
  if (['CM', 'CAM', 'CDM'].includes(role)) base.passing += 7;
  if (['CB', 'LB', 'RB', 'CDM'].includes(role)) { base.defending += 24; base.shooting -= 10; }
  const c = { player: { name, role, num, look, attrs: base }, teamId, season: 1, points: 3, xp: 0, total: { apps: 0, goals: 0, assists: 0, titles: 0 } };
  startSeason(c);
  return c;
}
export function startSeason(c) {
  c.week = 0; c.goals = 0; c.assists = 0; c.apps = 0; c.last = null;
  c.fixtures = TEAMS.filter((t) => t.id !== c.teamId).map((t) => t.id);
  c.table = TEAMS.map((t) => ({ id: t.id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }));
}
function record(c, id, gf, ga) {
  const r = c.table.find((x) => x.id === id);
  r.p++; r.gf += gf; r.ga += ga;
  if (gf > ga) { r.w++; r.pts += 3; } else if (gf === ga) { r.d++; r.pts++; } else r.l++;
}
export const standings = (c) => [...c.table].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
export const seasonOver = (c) => c.week >= c.fixtures.length;

export function completeMatch(c, score, stat) {
  const opp = c.fixtures[c.week];
  record(c, c.teamId, score[0], score[1]);
  record(c, opp, score[1], score[0]);
  const rest = TEAMS.map((t) => t.id).filter((id) => id !== c.teamId && id !== opp);
  // Rotate so pairings differ each week.
  for (let i = 0; i < c.week; i++) rest.push(rest.shift());
  for (let i = 0; i < rest.length / 2; i++) {
    const a = rest[i], b = rest[rest.length - 1 - i], s = simulate(teamById(a), teamById(b));
    record(c, a, s[0], s[1]); record(c, b, s[1], s[0]);
  }
  const xp = 60 + stat.goals * 40 + stat.assists * 30 + stat.tackles * 6 + (score[0] > score[1] ? 40 : 0);
  c.xp += xp;
  while (c.xp >= 100) { c.xp -= 100; c.points++; }
  c.week++; c.apps++; c.goals += stat.goals; c.assists += stat.assists;
  c.total.apps++; c.total.goals += stat.goals; c.total.assists += stat.assists;
  if (seasonOver(c) && standings(c)[0].id === c.teamId) c.total.titles++;
  c.last = { opp, score: [...score], goals: stat.goals, assists: stat.assists, xp };
  return c;
}
export function upgrade(c, attr) {
  if (c.points < 1 || c.player.attrs[attr] >= 99) return false;
  c.points--; c.player.attrs[attr] = Math.min(99, c.player.attrs[attr] + 2);
  return true;
}
export const loadCareer = () => load('career', null);
export const saveCareer = (c) => save('career', c);
