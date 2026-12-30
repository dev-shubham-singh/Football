import { mulberry32, clamp } from '../core/math.js';
import { FORMATIONS } from './formations.js';

// [id, name, short, primary, secondary, keeper, attack, midfield, defence, goalkeeping, formation]
const T = [
  ['aur', 'Aurora City', 'AUR', 0x1e5bd8, 0xffffff, 0xf2c200, 86, 84, 82, 85, '4-3-3'],
  ['cri', 'Crimson Harbour', 'CRH', 0xc8102e, 0xffffff, 0x2bb673, 84, 85, 80, 83, '4-2-3-1'],
  ['ver', 'Verdant Rovers', 'VER', 0x0f8a4b, 0xf4f4f4, 0x8a2be2, 79, 82, 81, 80, '4-4-2'],
  ['sol', 'Solar Athletic', 'SOL', 0xf7b500, 0x16213e, 0x2d9cdb, 83, 78, 76, 79, '4-3-3'],
  ['obs', 'Obsidian United', 'OBU', 0x17171c, 0xd4af37, 0xff6f3c, 81, 83, 85, 82, '3-5-2'],
  ['tid', 'Tidewater FC', 'TID', 0x00a6b4, 0x08324a, 0xe63995, 77, 80, 78, 81, '4-4-2'],
  ['ivo', 'Ivory Park', 'IVP', 0xf2f2f2, 0x2a2a72, 0x3ccf4e, 85, 81, 79, 78, '4-2-3-1'],
  ['vio', 'Violet Town', 'VIO', 0x6a2c91, 0xffd6ff, 0xf2c200, 75, 77, 76, 77, '3-5-2'],
  ['emb', 'Ember Wanderers', 'EMB', 0xf26419, 0x1b1b1b, 0x33658a, 78, 75, 74, 76, '4-3-3'],
  ['gla', 'Glacier Sporting', 'GLA', 0x8ecae6, 0x023047, 0xfb5607, 73, 76, 80, 79, '4-4-2'],
  ['mon', 'Monsoon Stars', 'MON', 0x14213d, 0x00e0c6, 0xffd166, 80, 79, 75, 75, '4-2-3-1'],
  ['gra', 'Granite Borough', 'GRB', 0x6c757d, 0x7a0019, 0x80ed99, 71, 73, 79, 74, '4-4-2'],
];
const FIRST = ['Arin', 'Bruno', 'Cade', 'Dario', 'Emil', 'Farid', 'Goran', 'Hugo', 'Ivan', 'Joss', 'Kian', 'Luca', 'Mateo', 'Nico', 'Omar', 'Pavel', 'Quin', 'Rafa', 'Soren', 'Tariq', 'Uri', 'Vik', 'Wale', 'Yuto', 'Zane', 'Dev', 'Kofi', 'Milan', 'Teo', 'Aksel'];
const LAST = ['Almeida', 'Brandt', 'Cortez', 'Dufresne', 'Ekholm', 'Faro', 'Grell', 'Haddad', 'Ishida', 'Jovanic', 'Kessler', 'Lindqvist', 'Moreno', 'Nwosu', 'Okafor', 'Petrak', 'Quarles', 'Rinaldi', 'Sato', 'Teller', 'Ulrich', 'Varga', 'Wexler', 'Yilmaz', 'Zoric', 'Menon', 'Vale', 'Korr', 'Ashby', 'Dray'];
export const SKIN = [0xf1c7a3, 0xe0ac86, 0xc68a62, 0xa86f48, 0x7d4e30, 0x58341f];
export const HAIR = [0x14100d, 0x2e1d12, 0x5a3a1e, 0x9a6b32, 0xd9b36c, 0x8d2f1b];
const SUB_ROLES = ['GK', 'CB', 'RB', 'CM', 'CAM', 'LW', 'ST'];
const BIAS = {
  GK:  { keeping: 8, pace: -14, shooting: -30, dribbling: -18, defending: -20 },
  CB:  { defending: 8, physical: 7, shooting: -18, dribbling: -10, pace: -5 },
  LB:  { pace: 5, defending: 3, shooting: -12 }, RB: { pace: 5, defending: 3, shooting: -12 },
  CDM: { defending: 6, passing: 2, shooting: -8 }, CM: { passing: 6 },
  CAM: { passing: 7, dribbling: 6, defending: -14 },
  LM:  { pace: 4, passing: 3 }, RM: { pace: 4, passing: 3 },
  LW:  { pace: 9, dribbling: 8, defending: -20, physical: -6 }, RW: { pace: 9, dribbling: 8, defending: -20, physical: -6 },
  ST:  { shooting: 9, pace: 4, defending: -24 },
};
const NUMS = { GK: [1, 13, 31], CB: [4, 5, 6, 15], LB: [3, 17], RB: [2, 22], CDM: [6, 16, 25], CM: [8, 14, 18, 20], CAM: [10, 21], LM: [11, 19], RM: [7, 23], LW: [11, 19, 27], RW: [7, 23, 29], ST: [9, 24, 30, 12] };

export function makePlayer(rnd, role, rating, used) {
  const bias = BIAS[role] || {};
  const attrs = {};
  for (const k of ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical']) {
    attrs[k] = Math.round(clamp(rating + (bias[k] || 0) + (rnd() - 0.5) * 10, 30, 97));
  }
  attrs.keeping = role === 'GK' ? Math.round(clamp(rating + (rnd() - 0.5) * 6, 40, 96)) : 20;
  let num = (NUMS[role] || []).find((n) => !used.has(n));
  if (!num) { num = 2; while (used.has(num)) num++; }
  used.add(num);
  return {
    name: `${FIRST[(rnd() * FIRST.length) | 0]} ${LAST[(rnd() * LAST.length) | 0]}`,
    role, num, attrs,
    look: { skin: (rnd() * SKIN.length) | 0, hair: (rnd() * HAIR.length) | 0, style: (rnd() * 4) | 0, height: 0.94 + rnd() * 0.12 },
  };
}

const build = (t, i) => {
  const [id, name, short, primary, secondary, keeper, attack, midfield, defence, goalkeeping, formation] = t;
  const rnd = mulberry32(1000 + i * 77);
  const used = new Set();
  const rate = (role) => role === 'GK' ? goalkeeping : ['ST', 'LW', 'RW'].includes(role) ? attack : ['CB', 'LB', 'RB'].includes(role) ? defence : midfield;
  const roles = FORMATIONS[formation].map((s) => s.role).concat(SUB_ROLES);
  const squad = roles.map((role, n) => makePlayer(rnd, role, rate(role) - (n > 10 ? 5 : 0), used));
  return { id, name, short, primary, secondary, keeper, attack, midfield, defence, goalkeeping, formation, squad };
};
export const TEAMS = T.map(build);
// National sides use the same invented players.
export const NATIONS = [
  ['n-ind', 'India', 'IND', 0x1a6fe0, 0xff8a1f, 0x20a060, 78, 79, 77, 78, '4-2-3-1'],
  ['n-bra', 'Brazil', 'BRA', 0xf7d116, 0x1c4fb0, 0x2bb673, 88, 85, 83, 84, '4-3-3'],
  ['n-arg', 'Argentina', 'ARG', 0x7ec8f2, 0xffffff, 0x1b1b1b, 87, 86, 83, 85, '4-4-2'],
  ['n-fra', 'France', 'FRA', 0x14266e, 0xffffff, 0xf2c200, 88, 85, 85, 84, '4-3-3'],
  ['n-eng', 'England', 'ENG', 0xf4f4f4, 0x17245a, 0xf26419, 85, 86, 82, 82, '4-2-3-1'],
  ['n-esp', 'Spain', 'ESP', 0xc8102e, 0x10204d, 0x80ed99, 84, 89, 83, 83, '4-3-3'],
  ['n-ger', 'Germany', 'GER', 0xffffff, 0x141414, 0x2d9cdb, 83, 85, 82, 85, '4-2-3-1'],
  ['n-jpn', 'Japan', 'JPN', 0x10307a, 0xffffff, 0xe63995, 79, 82, 79, 79, '3-5-2'],
].map((t, i) => build(t, 20 + i));
export const KIT_COLOURS = [0x6a2c91, 0x1e5bd8, 0xc8102e, 0x0f8a4b, 0xf7b500, 0x17171c, 0xf2f2f2, 0x00a6b4, 0xf26419, 0xe63995];
/** The user's own side: their name and colours over an invented squad. */
export function customTeam(c = {}) {
  const name = (c.name || '').trim() || 'My Team';
  return build(['custom', name, name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'MYT', c.primary ?? KIT_COLOURS[0], c.secondary ?? KIT_COLOURS[6], 0xf2c200, 82, 82, 80, 80, '4-3-3'], 40);
}
let custom = customTeam();
export const setCustom = (c) => (custom = customTeam(c));
export const teamById = (id) => (id === 'custom' ? custom : TEAMS.find((t) => t.id === id) || NATIONS.find((t) => t.id === id) || TEAMS[0]);
export const overall = (t) => Math.round((t.attack + t.midfield + t.defence + t.goalkeeping) / 4);

/** Pick the best eleven for a formation; the rest are substitutes. */
export function lineup(team, formation = team.formation) {
  const pool = [...team.squad];
  const family = { LB: 'CB', RB: 'CB', CB: 'RB', CDM: 'CM', CM: 'CDM', CAM: 'CM', LM: 'LW', RM: 'RW', LW: 'LM', RW: 'RM', ST: 'CAM' };
  const starters = FORMATIONS[formation].map((slot) => {
    let i = pool.findIndex((p) => p.role === slot.role);
    if (i < 0) i = pool.findIndex((p) => p.role === family[slot.role]);
    if (i < 0) i = pool.findIndex((p) => p.role !== 'GK');
    return pool.splice(i, 1)[0];
  });
  return { starters, subs: pool };
}
