// Two-player online play. PeerJS (vendored) introduces the two browsers, which then talk directly.
// The host runs the match; the guest sends button presses and receives positions.
import { clamp } from '../core/math.js';

const PREFIX = 'apexeleven-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let loading = null;

function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../../vendor/peerjs.min.js', import.meta.url).href;
    s.onload = () => resolve(window.Peer);
    s.onerror = () => { loading = null; reject(new Error('Could not load the online module.')); };
    document.head.append(s);
  });
  return loading;
}

// A local signalling server can be used for testing, on localhost only.
function options() {
  if (location.hostname !== 'localhost') return {};
  try { return JSON.parse(localStorage.getItem('ss3d.signal')) || {}; } catch { return {}; }
}

const REASONS = {
  'peer-unavailable': 'No room has that code.',
  network: 'Cannot reach the matchmaking server. Check your internet connection.',
  'server-error': 'The matchmaking server is not responding. Try again in a minute.',
  'browser-incompatible': 'This browser does not support online play.',
};

/**
 * role 'host' makes a room and reports its code; role 'guest' joins one.
 * handlers: code(code), open(), data(msg), close(reason)
 */
export async function connect(role, code, handlers) {
  const Peer = await loadPeer();
  const room = role === 'host' ? Array.from({ length: 5 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('') : code;
  const peer = role === 'host' ? new Peer(PREFIX + room, options()) : new Peer(options());
  let conn = null, done = false;
  const close = (reason) => {
    if (done) return;
    done = true; clearTimeout(timer);
    peer.destroy();
    if (reason) handlers.close(reason);
  };
  const wire = (c) => {
    conn = c;
    c.on('open', () => { clearTimeout(timer); handlers.open(); });
    c.on('data', (d) => { if (!done && d && typeof d === 'object') handlers.data(d); });
    c.on('close', () => close('The other player left.'));
    c.on('error', () => close('The connection failed.'));
    c.on('iceStateChanged', (s) => { if (s === 'failed') close('These two networks cannot connect to each other. Try another network.'); });
  };
  let timer = setTimeout(() => { if (role === 'guest') close('Could not connect. Check the code and that the host is still waiting.'); }, 20000);
  peer.on('open', () => { if (role === 'host') handlers.code(room); else wire(peer.connect(PREFIX + room, { reliable: true, serialization: 'json' })); });
  peer.on('connection', (c) => { if (conn) c.on('open', () => c.close()); else wire(c); });
  peer.on('error', (e) => close(REASONS[e.type] || 'Online play failed: ' + e.type));
  return {
    send(msg) { if (!done && conn?.open) conn.send(msg); },
    close() { close(); },
    get open() { return !done && !!conn?.open; },
  };
}

// ---------- messages ----------
// Everything received is treated as untrusted: names end up in the page.
const text = (s, n = 24) => String(s ?? '').replace(/[<>&"'`]/g, '').slice(0, n);
const num = (v, lo, hi, def = 0) => (Number.isFinite(v) ? clamp(v, lo, hi) : def);
const ATTRS = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'keeping'];
const ROLES = ['GK', 'CB', 'LB', 'RB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'ST'];

const cleanPlayer = (p) => ({
  name: text(p?.name), num: num(p?.num, 0, 99, 1) | 0, role: ROLES.includes(p?.role) ? p.role : 'CM',
  attrs: Object.fromEntries(ATTRS.map((k) => [k, num(p?.attrs?.[k], 1, 99, 60)])),
  look: { skin: num(p?.look?.skin, 0, 5) | 0, hair: num(p?.look?.hair, 0, 5) | 0, style: num(p?.look?.style, 0, 3) | 0, height: num(p?.look?.height, 0.9, 1.1, 1) },
});
export function cleanTeam(t) {
  if (!t || !Array.isArray(t.squad) || t.squad.length < 18) return null;
  const out = { id: text(t.id), name: text(t.name), short: text(t.short, 4), formation: text(t.formation, 10) };
  for (const k of ['primary', 'secondary', 'keeper']) out[k] = num(t[k], 0, 0xffffff) | 0;
  for (const k of ['attack', 'midfield', 'defence', 'goalkeeping']) out[k] = num(t[k], 1, 99, 75);
  out.squad = t.squad.slice(0, 30).map(cleanPlayer);
  return out;
}

const ACTIONS = ['pass', 'through', 'shoot', 'lob', 'finesse', 'tackle', 'slide', 'switch'];
export function cleanInput(m) {
  return {
    x: num(m.x, -1, 1), z: num(m.z, -1, 1), sprint: !!m.sprint, shield: !!m.shield, press: !!m.press,
    actions: (Array.isArray(m.actions) ? m.actions.slice(0, 4) : []).filter((a) => ACTIONS.includes(a?.type)).map((a) => ({ type: a.type, power: num(a.power, 0, 1) })),
  };
}

// ---------- match snapshots ----------
const P = ['x', 'z', 'vx', 'vz', 'face', 't', 'anim', 'stamina', 'touchAnim', 'foot', 'diveZ', 'diveY', 'accel'];
const round = (v) => Math.round((v || 0) * 1000) / 1000;

export function snapshot(m, events) {
  const b = m.ball, r = m.restart, id = (p) => (p ? p.id : null);
  return {
    t: 's', goalT: round(m.goalT), phase: m.phase, half: m.half, clock: round(m.clock), score: m.score, dir: m.dir,
    ball: [b.x, b.y, b.z, b.vx, b.vy, b.vz].map(round),
    restart: r && { type: r.type, team: r.team, x: r.x, z: r.z, taker: id(r.taker) },
    owner: id(m.owner), last: id(m.lastTouch), ctl: [id(m.controlledBy(0)), id(m.controlledBy(1))],
    p: m.players.map((p) => [p.state, p.off ? 1 : 0, p.shielding ? 1 : 0, ...P.map((k) => round(p[k]))]),
    stats: m.stats, scorers: m.scorers, events,
  };
}

/** Put a snapshot onto the guest's copy of the match. Positions are eased in by follow(). */
export function applySnapshot(m, s) {
  const by = (id) => (Number.isInteger(id) ? m.players[id] || null : null);
  m.goalT = num(s.goalT, 0, 60); m.phase = s.phase; m.half = s.half; m.clock = num(s.clock, 0, 1e5); m.score = [num(s.score[0], 0, 99), num(s.score[1], 0, 99)]; m.dir = s.dir[0] > 0 ? [1, -1] : [-1, 1];
  [m.ball.tx, m.ball.ty, m.ball.tz, m.ball.vx, m.ball.vy, m.ball.vz] = s.ball;
  m.restart = s.restart && { ...s.restart, taker: by(s.restart.taker), t: 0 };
  m.owner = by(s.owner); m.lastTouch = by(s.last);
  s.ctl.forEach((id, t) => { if (m.seats[t]) m.seats[t].controlled = by(id); });
  s.p.forEach((row, i) => {
    const p = m.players[i], [state, off, shielding, ...v] = row;
    p.state = state; p.off = !!off; p.shielding = !!shielding;
    P.forEach((k, j) => {
      if (k === 'x') p.nx = v[j]; else if (k === 'z') p.nz = v[j];
      else if (k === 'face') p.nface = v[j];
      else if (k === 'touchAnim') { if (v[j] > p.hostTouch + 0.05 || p.hostTouch === undefined) p.touchAnim = v[j]; p.hostTouch = v[j]; }
      else p[k] = v[j];
    });
  });
  m.stats = s.stats.map((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, num(v, 0, 1e6)])));
  m.scorers = s.scorers.slice(0, 50).map((g) => ({ team: g.team ? 1 : 0, name: text(g.name), ownGoal: !!g.ownGoal, minute: num(g.minute, 0, 120) | 0 }));
}

/** Smooth motion between snapshots: carry on at the last known speed and ease onto it. */
export function follow(m, dt) {
  const k = 1 - Math.exp(-22 * dt);
  const ease = (o, a, t, v) => {
    if (o[t] === undefined) return;
    o[t] += v * dt;
    o[a] = Math.abs(o[t] - o[a]) > 6 ? o[t] : o[a] + v * dt + (o[t] - o[a] - v * dt) * k;
  };
  for (const p of m.players) {
    ease(p, 'x', 'nx', p.vx); ease(p, 'z', 'nz', p.vz);
    if (p.nface !== undefined) p.face += Math.atan2(Math.sin(p.nface - p.face), Math.cos(p.nface - p.face)) * k;
  }
  const b = m.ball;
  ease(b, 'x', 'tx', b.vx); ease(b, 'z', 'tz', b.vz); ease(b, 'y', 'ty', 0);
  m.clockReal += dt;
}

export function cleanEvent(e) {
  const out = { ...e };
  if (e.name) out.name = text(e.name);
  if (e.assist) out.assist = text(e.assist);
  if (e.card) out.card = e.card === 'red' ? 'red' : 'yellow';
  return out;
}
