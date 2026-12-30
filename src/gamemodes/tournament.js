import { TEAMS, teamById, overall } from '../teams/teams.js';

export const ROUNDS = ['Quarter-finals', 'Semi-finals', 'Final'];

/** Quick statistical result for matches the user does not play. */
export function simulate(a, b) {
  const goals = (att, def) => {
    const mean = Math.max(0.3, 1.3 + (att.attack + att.midfield - def.defence - def.goalkeeping) / 22);
    let l = Math.exp(-mean), p = 1, k = 0;
    do { k++; p *= Math.random(); } while (p > l);
    return k - 1;
  };
  return [goals(a, b), goals(b, a)];
}

export function newTournament(userId) {
  const others = TEAMS.filter((t) => t.id !== userId).map((t) => [Math.random(), t.id]).sort().slice(0, 7).map((x) => x[1]);
  const ids = [userId, ...others];
  const first = [];
  for (let i = 0; i < 8; i += 2) first.push({ a: ids[i], b: ids[i + 1] });
  return { user: userId, round: 0, rounds: [first], out: false, champion: null };
}
export const userTie = (t) => t.rounds[t.round]?.find((m) => m.a === t.user || m.b === t.user);

/** Record the user's result, simulate the rest of the round and draw the next one. */
export function completeRound(t, score, pens) {
  const mine = userTie(t);
  if (mine) {
    mine.score = mine.a === t.user ? score : [score[1], score[0]];
    if (pens) mine.pens = mine.a === t.user ? pens : [pens[1], pens[0]];
  }
  for (const tie of t.rounds[t.round]) {
    if (!tie.score) {
      const a = teamById(tie.a), b = teamById(tie.b);
      tie.score = simulate(a, b);
      if (tie.score[0] === tie.score[1]) {
        const aw = Math.random() < 0.5 + (overall(a) - overall(b)) / 60;
        tie.pens = aw ? [5, 4] : [3, 4];
      }
    }
    const s = tie.score[0] === tie.score[1] ? tie.pens : tie.score;
    tie.winner = s[0] > s[1] ? tie.a : tie.b;
  }
  const winners = t.rounds[t.round].map((m) => m.winner);
  if (mine && mine.winner !== t.user) t.out = true;
  if (winners.length === 1) { t.champion = winners[0]; t.round++; return t; }
  const next = [];
  for (let i = 0; i < winners.length; i += 2) next.push({ a: winners[i], b: winners[i + 1] });
  t.rounds.push(next); t.round++;
  if (t.out) return completeRound(t);
  return t;
}
