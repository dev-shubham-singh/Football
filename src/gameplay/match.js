import { clamp, len, dist, damp, angleDiff } from '../core/math.js';
import { PITCH, DIFFICULTIES } from '../core/config.js';
import { makeBall, stepBall, R } from '../physics/ball.js';
import { createPlayer, movePlayer, integrate, separate, setState } from '../players/player.js';
import { FORMATIONS } from '../teams/formations.js';
import { lineup } from '../teams/teams.js';
import { doPass, doShot, doTackle, resolveTackle, nearestOpp } from './actions.js';
import { dribble, firstTouch, PLAY_RADIUS } from './control.js';
import { setupRestart, offsideCheck, callFoul, checkBounds } from './rules.js';
import { teamPlan, aiMove, aiCarrier } from '../ai/teamai.js';
import { keeperThink, keeperSave } from '../ai/keeper.js';

const newStats = () => ({ shots: 0, onTarget: 0, passes: 0, tackles: 0, fouls: 0, corners: 0, offsides: 0, yellows: 0, reds: 0, saves: 0, possession: 0 });
const KICK_REACH = 1.6;   // a leg can stretch to strike a ball this far off
const EMPTY = { x: 0, z: 0, sprint: false, shield: false, press: false, actions: [] };
const newSeat = () => ({ controlled: null, input: null, pressing: false, buffer: null, queued: null, passLatch: null, keeperGuess: 0 });

export class Match {
  constructor(opts) {
    const { home, away, formations = [home.formation, away.formation], duration = 240, difficulty = 'professional', userSide = 0, mode = 'match' } = opts;
    this.teams = [home, away];
    this.formations = formations;
    this.duration = duration;
    this.diff = DIFFICULTIES[difficulty];
    this.userSide = userSide;
    this.mode = mode;
    this.rules = { offside: mode === 'match', fouls: mode === 'match' || mode === 'practice', drill: mode === 'training' || mode === 'shootout', timed: mode === 'match' };
    this.players = [];
    this.benches = [];
    this.subsUsed = [0, 0];
    for (let t = 0; t < 2; t++) {
      const { starters, subs } = lineup(this.teams[t], formations[t]);
      starters.forEach((data, i) => this.players.push(createPlayer(data, t, i, FORMATIONS[formations[t]][i])));
      this.benches.push(subs);
    }
    this.ball = makeBall();
    this.dir = [1, -1];
    this.score = [0, 0];
    this.scorers = [];
    this.stats = [newStats(), newStats()];
    this.events = [];
    this.half = 1;
    this.clock = 0;      // match seconds (0..5400)
    this.clockReal = 0;
    this.phase = 'restart';
    this.owner = null; this.lastTouch = null; this.prevTouch = null;
    this.locked = null;
    // One seat per side that a person is playing: userSide is player one, versus adds the other side.
    this.seats = [null, null];
    if (userSide !== null) this.seats[userSide] = newSeat();
    if (userSide !== null && opts.versus) this.seats[1 - userSide] = newSeat();
    this.local = userSide ?? 0;   // the side this screen follows (an online guest sets 1)
    this.planT = 0;
    this.touchLog = [];
    this.locked = opts.locked ? this.addCareerPlayer(opts.locked) : null;
    this.seats.forEach((s, t) => { if (s) s.controlled = this.locked || this.players[t * 11 + 9]; });
    if (!this.rules.drill) setupRestart(this, 'kickoff', 0);
  }

  /** Career mode: put the user's player into the eleven and lock control to him. */
  addCareerPlayer(data) {
    const t = this.userSide;
    const squad = this.players.filter((p) => p.team === t);
    const slot = squad.find((p) => p.slot.role === data.role) || squad[9];
    Object.assign(slot, { name: data.name, num: data.num, attrs: { ...data.attrs }, look: data.look, career: true });
    for (const p of squad) if (p !== slot && p.num === data.num) p.num = 99 - p.index;
    return slot;
  }

  get controlled() { return this.seats[this.userSide]?.controlled ?? null; }
  set controlled(p) { const s = this.seats[this.userSide]; if (s) s.controlled = p; }
  isHuman(team) { return !!this.seats[team]; }
  controlledBy(team) { return this.seats[team]?.controlled ?? null; }
  /** The seat currently steering this player, if any. */
  seatOf(p) { const s = this.seats[p.team]; return s && s.controlled === p ? s : null; }

  emit(type, data = {}) { this.events.push({ type, ...data }); }
  drain() { const e = this.events; this.events = []; return e; }
  inBox(team, x, z) { const own = -this.dir[team] * PITCH.HL; return Math.abs(x - own) < PITCH.BOX_D && Math.abs(z) < PITCH.BOX_HW; }
  offsideCheck(p) { offsideCheck(this, p); }
  foul(a, b, r) { callFoul(this, a, b, r); }
  setControlled(p) { const s = p && this.seats[p.team]; if (!this.locked && s && !p.off) s.controlled = p; }

  touch(p) {
    if (this.lastTouch !== p) { this.prevTouch = this.lastTouch; this.lastTouch = p; }
    if (this.shot && p.team !== this.shot.team) this.shot = null;
    this.noOffside = false;
  }

  give(p) {
    const f = this.offsideFlag;
    if (f && f.team === p.team && f.ids.has(p.id)) {
      this.offsideFlag = null;
      this.stats[p.team].offsides++;
      this.emit('offside', { team: p.team });
      return this.deadBall('freekick', 1 - p.team, p.x, p.z);
    }
    this.offsideFlag = null;
    this.owner = p; this.intended = null;
    if (p.slot.role === 'GK') this.ball.vx = this.ball.vy = this.ball.vz = this.ball.spin = 0;
    else firstTouch(this, p, nearestOpp(this, p) < 1.8);
    this.touch(p);
    p.think = this.isHuman(p.team) ? 0.25 : this.diff.reaction;
    if (p.slot.role === 'GK') p.hold = 1.4;
    this.setControlled(p);
  }

  goal(team) {
    let scorer = this.lastTouch;
    const own = scorer && scorer.team !== team;
    if (own && this.shot && this.shot.team === team) scorer = this.shot.by;
    const ownGoal = !scorer || scorer.team !== team;
    const assist = !ownGoal && this.prevTouch && this.prevTouch.team === team && this.prevTouch !== scorer ? this.prevTouch : null;
    this.score[team]++;
    if (this.shot && !this.shot.onTargetCounted) this.stats[this.shot.team].onTarget++;
    if (!ownGoal) { scorer.stat.goals++; if (assist) assist.stat.assists++; }
    const minute = Math.min(90, Math.floor(this.clock / 60) + 1);
    this.scorers.push({ team, name: scorer ? scorer.name : '?', ownGoal, minute });
    this.emit('goal', { team, name: scorer?.name, ownGoal, assist: assist?.name, minute });
    this.shot = null; this.owner = null;
    this.phase = 'goal'; this.goalT = 0;
    this.pending = { type: 'kickoff', team: 1 - team, t: 4.5 };
    const star = ownGoal ? this.players[team * 11 + 9] : scorer;
    for (const p of this.players) {
      if (p.team === team && p.slot.role !== 'GK' && (p === star || dist(p, star) < 25)) {
        setState(p, 'celebrate', 4.5);
        const tx = this.dir[team] * (PITCH.HL - 6), tz = (star.z >= 0 ? 1 : -1) * (PITCH.HW - 6);
        const d = len(tx - p.x, tz - p.z) || 1;
        p.vx = (tx - p.x) / d * 4; p.vz = (tz - p.z) / d * 4;
        p.face = Math.atan2(p.vz, p.vx);
      }
    }
  }

  deadBall(type, team, x, z) {
    this.emit('whistle', { kind: 'stop' });
    this.phase = 'dead';
    this.owner = null;
    this.pending = { type, team, x, z, t: 0.9 };
  }

  drillOut() { this.emit('drillOut'); this.phase = 'dead'; this.pending = null; this.owner = null; }

  /** input drives player one; other drives the second person in a versus match. */
  update(dt, input = EMPTY, other = EMPTY) {
    const inputs = [EMPTY, EMPTY];
    if (this.userSide !== null) { inputs[this.userSide] = input; inputs[1 - this.userSide] = other; }
    this.clockReal += dt;
    const b = this.ball;
    if (this.phase === 'full' || this.phase === 'half') return;
    if (this.rules.timed && this.phase !== 'goal') this.tickClock(dt);
    if (this.phase === 'full' || this.phase === 'half') return;

    if (this.phase === 'dead' || this.phase === 'goal') {
      if (this.phase === 'goal') this.goalT = (this.goalT || 0) + dt;
      if (stepBall(b, dt) === 'net') this.emit('net');
      for (const p of this.players) {
        if (p.off) continue;
        if (p.state === 'run') movePlayer(p, 0, 0, false, dt);
        integrate(p, dt);
      }
      if (this.pending && (this.pending.t -= dt) <= 0) {
        const q = this.pending; this.pending = null;
        if (q.sendOff) this.sendOff(q.sendOff);
        setupRestart(this, q.type, q.team, q.x, q.z);
      }
      return;
    }
    if (this.phase === 'restart') { this.updateRestart(dt, inputs); return; }

    // ---- open play ----
    if ((this.planT -= dt) <= 0) { this.planT = 0.1; teamPlan(this); }
    const ctls = [null, null];
    this.seats.forEach((s, t) => {
      if (!s) return;
      s.pressing = inputs[t].press; ctls[t] = s.controlled;
      if (ctls[t]) this.userControl(ctls[t], inputs[t], dt, s);
    });
    for (const p of this.players) {
      if (p.off) continue;
      const user = p === ctls[p.team];
      p.shielding = user ? inputs[p.team].shield && this.owner === p : p.state === 'run' && this.owner === p && len(p.vx, p.vz) < 1.5;
      if (!user) {
        if (p.slot.role === 'GK' && this.owner !== p) keeperThink(this, p, dt);
        else if (this.owner === p) {
          if (p.slot.role === 'GK') this.keeperDistribute(p, dt);
          else if (!this.rules.passive || p.team === this.userSide) aiCarrier(this, p, dt);
        } else if (!this.rules.passive) aiMove(this, p, dt);
      } else if (p.slot.role === 'GK' && this.owner === p) {
        if ((p.hold -= dt) < -5) doPass(this, p, 'pass', this.dir[p.team], 0, 0.4);
      }
      integrate(p, dt);
      if (p.state === 'tackle' || p.state === 'slide') resolveTackle(this, p);
      if (this.phase !== 'play') return;
    }
    separate(this.players);
    this.updateBall(dt);
    if (this.owner) this.stats[this.owner.team].possession += dt;
    if (this.phase === 'play') checkBounds(this);
    if (!this.locked) ctls.forEach((c, t) => { if (c && (c.off || c.slot.role === 'GK' && this.owner !== c)) this.switchPlayer(inputs[t], t); });
  }

  updateBall(dt) {
    const b = this.ball;
    for (const k of [this.players[0], this.players[11]]) if (keeperSave(this, k)) break;
    if (this.phase !== 'play') return;
    const o = this.owner;
    if (o) {
      if (o.slot.role === 'GK' && this.inBox(o.team, o.x, o.z)) {
        // Held in the hands.
        const k = damp(14, dt);
        b.x += (o.x + Math.cos(o.face) * 0.35 - b.x) * k; b.z += (o.z + Math.sin(o.face) * 0.35 - b.z) * k;
        b.y += (1.15 - b.y) * k; b.vx = o.vx; b.vz = o.vz; b.vy = 0;
      } else dribble(this, o, dt);
      return;
    }
    const n = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy, b.vz) * dt / 0.15));
    for (let i = 0; i < n; i++) {
      const ev = stepBall(b, dt / n);
      if (ev) this.emit(ev);
      if (ev === 'post' && this.shot && !this.shot.woodwork) { this.shot.woodwork = true; this.emit('woodwork', { team: this.shot.team }); }
      if (this.contact()) return;
      if (Math.abs(b.x) > PITCH.HL + 0.11 || Math.abs(b.z) > PITCH.HW + 0.11) return;
    }
  }

  /** Loose ball meeting outfield players: control, deflection or header. */
  contact() {
    const b = this.ball;
    let best = null, bd = 1e9;
    for (const p of this.players) {
      if (p.off || p.cool > 0 || p.state === 'down' || p.state === 'stumble' || p.state === 'celebrate' || p.slot.role === 'GK' && this.inBox(p.team, p.x, p.z)) continue;
      const d = len(b.x - p.x, b.z - p.z);
      // Defenders must be right in the path to cut out a pass; the receiver has a longer reach.
      const passing = this.intended && this.passer && p !== this.intended;
      const reach = passing && p.team !== this.intended.team ? (this.clockReal - this.kickAt < 0.45 ? 0.38 : 0.55) : 0.85;
      if (d < reach && d < bd || p === this.intended && d < 1.15) { bd = p === this.intended ? Math.min(d, 0.5) : d; best = p; }
    }
    if (!best) return false;
    const p = best, h = 1.85 * p.look.height;
    if (bd < 0.85 && b.y < 0.9) {
      const rel = len(b.vx - p.vx, b.vz - p.vz);
      const skill = p === this.intended ? 30 : 17 + p.attrs.dribbling * 0.06;
      if (rel > skill && Math.random() < 0.7) {
        if (bd > 0.55) return false;
        b.vx = b.vx * -0.25 + (Math.random() - 0.5) * 5; b.vz = b.vz * -0.25 + (Math.random() - 0.5) * 5; b.vy = 1.5;
        p.cool = 0.25; this.touch(p); this.emit('block');
      } else {
        this.give(p);
      }
      return true;
    }
    if (bd < 0.75 && b.y >= 0.9 && b.y < h + 0.45) {
      // An unmarked receiver away from goal brings the ball down instead of heading it on.
      const takeDown = p === this.intended && nearestOpp(this, p) > 1.3 && Math.abs(this.dir[p.team] * PITCH.HL - p.x) > 16;
      if (b.y > 1.35 && !takeDown) {
        const d = this.dir[p.team];
        this.offsideHeader(p);
        if (this.phase !== 'play') return true;
        const goalNear = Math.abs(d * PITCH.HL - p.x) < 15 && Math.abs(p.z) < 14;
        if (goalNear) doShot(this, p, -p.z / 20 + (Math.random() - 0.5), 0.35, false, 1.2);
        else if (this.seatOf(p)) { const i = this.seatOf(p).input; doPass(this, p, 'pass', i?.x || d, i?.z || 0); }
        else doPass(this, p, 'pass', d, -p.z * 0.02);
      } else {
        // Chest control or body block.
        // Cushion it down to the feet (never upward, or the ball hovers on the chest).
        if (len(b.vx, b.vz) < 17) { b.vx = p.vx; b.vz = p.vz; b.vy = -2; b.y = 0.88; } else { b.vx *= -0.3; b.vz *= -0.3; }
        b.grip = 0;
        p.cool = 0.15; this.touch(p); this.emit('block');
      }
      return true;
    }
    return false;
  }

  offsideHeader(p) {
    const f = this.offsideFlag;
    if (f && f.team === p.team && f.ids.has(p.id)) this.give(p);
  }

  keeperDistribute(k, dt) {
    movePlayer(k, 0, 0, false, dt);
    k.face = Math.atan2(0, this.dir[k.team]);
    if ((k.hold -= dt) > 0) return;
    const d = this.dir[k.team];
    let best = null, bs = -1e9;
    for (const q of this.players) {
      if (q.team !== k.team || q === k || q.off || dist(q, k) > 45) continue;
      const s = Math.min(12, nearestOpp(this, q)) * 3 - dist(q, k) * 0.3 + Math.random() * 8;
      if (s > bs) { bs = s; best = q; }
    }
    doPass(this, k, best && dist(best, k) > 22 ? 'lob' : 'pass', d, 0, 0.5, best);
  }

  userControl(p, input, dt, seat) {
    seat.input = input;
    let { x, z } = input;
    const mine = this.owner === p;
    // A stick still pushed the way the pass was played must not steer the receiver away:
    // he meets the ball himself until the stick is released or deliberately moved.
    const L = seat.passLatch;
    if (L) {
      const held = len(x, z) > 0.15 && Math.abs(angleDiff(Math.atan2(z, x), L.a)) < 0.9;
      if (!held || mine || (this.owner && this.owner !== p) || (L.t -= dt) <= 0) seat.passLatch = null;
      else if (this.intended === p) x = z = 0;
    }
    if (p.state === 'run') {
      // Assist: run onto an incoming pass when the stick is idle.
      if (len(x, z) < 0.15 && !this.owner && this.intended === p) {
        // Go to where the ball can be met, not to where it is now.
        const near = dist(p, this.ball) < 1.8 && this.ball.y < 1.5;
        const dx = (near ? this.ball.x : p.tx) - p.x, dz = (near ? this.ball.z : p.tz) - p.z, d = len(dx, dz) || 1;
        const due = (p.due ?? 0) - this.clockReal;
        const pace = due > d / 6 + 0.4 ? clamp(d / 4, 0.3, 0.8) : clamp(d / 1.5, 0.35, 1);
        if (d > 0.3) { x = dx / d * pace; z = dz / d * pace; }
      }
      const b = this.ball, o = this.owner;
      const opts = { ball: mine };
      if (len(x, z) > 0.08) opts.intent = Math.atan2(z, x); // where the user is steering
      if (input.shield && mine) opts.cap = 2;
      if (mine && p.slot.role !== 'GK') {
        // Adjust the stride so the carrier keeps meeting the ball.
        const rx = b.x - p.x, rz = b.z - p.z, d = len(rx, rz), m = len(x, z);
        if (d > 0.75 && m > 0.08) {
          // Never let the two directions cancel: if the ball is behind, turn and get it.
          const behind = x * rx + z * rz < 0 || seat.queued;
          const k = behind && d > PLAY_RADIUS * 0.9 ? 1 : clamp((d - 1.1) / 0.9, 0, 0.85);
          x = x * (1 - k) + (rx / d) * m * k; z = z * (1 - k) + (rz / d) * m * k;
        } else if (d > PLAY_RADIUS * 0.9 && m <= 0.08) { const pace = seat.queued ? 1 : 0.3; x = rx / d * pace; z = rz / d * pace; }
      } else if (o && o.team !== p.team && !input.sprint && dist(p, o) < 7) opts.faceAt = Math.atan2(b.z - p.z, b.x - p.x);
      else if (!o && this.intended === p && dist(p, b) < 6) opts.faceAt = Math.atan2(b.z - p.z, b.x - p.x);
      movePlayer(p, x, z, input.sprint, dt, 1, opts);
    }
    for (const a of input.actions) {
      if (a.type === 'switch') { this.switchPlayer(input, p.team); return; }
      if (a.type === 'tackle' || a.type === 'slide') { if (!mine) doTackle(this, p, a.type === 'slide'); continue; }
      const loose = !this.owner && dist(p, this.ball) < 1.5 && this.ball.y < 2.4;
      if (mine || loose) this.userKick(p, a, input, seat);
      else if (this.locked && this.owner?.team === p.team) {
        // Career: call for the ball.
        const o = this.owner;
        if (a.type !== 'shoot') doPass(this, o, a.type === 'through' ? 'through' : a.type === 'lob' ? 'lob' : 'pass', p.x - o.x, p.z - o.z, 0.2, p);
      } else seat.buffer = { a, t: 0.45 };
    }
    // A kick waits until the carrier's stride brings the ball within reach.
    if (seat.queued) {
      seat.queued.t -= dt;
      if (this.owner !== p || seat.queued.p !== p || seat.queued.t <= 0) seat.queued = null;
      else if (dist(p, this.ball) < KICK_REACH) { const q = seat.queued; seat.queued = null; this.userKick(p, q.a, q.input, seat); }
    }
    // First-time kicks: buttons pressed just before the ball arrives.
    if (seat.buffer) {
      seat.buffer.t -= dt;
      if (this.owner === p && dist(p, this.ball) < KICK_REACH || !this.owner && dist(p, this.ball) < 1.1 && this.ball.y < 2.2) { this.userKick(p, seat.buffer.a, input, seat, true); seat.buffer = null; }
      else if (seat.buffer.t <= 0) seat.buffer = null;
    }
  }

  userKick(p, a, input, seat, firstTime = false) {
    const x = input.x, z = input.z;
    if (this.owner === p && dist(p, this.ball) >= KICK_REACH) {
      seat.queued = { p, a, input: { x, z }, t: 1.2 };
      return;
    }
    const err = firstTime ? 1.4 : 1;
    if (a.type === 'shoot') doShot(this, p, z, a.power, false, err);
    else if (a.type === 'finesse') doShot(this, p, z, a.power, true, err);
    else {
      const t = doPass(this, p, a.type, x, z, a.power, null, err);
      if (t && len(x, z) > 0.15) seat.passLatch = { a: Math.atan2(z, x), t: 3.5 };
    }
  }

  switchPlayer(input, team = this.userSide) {
    const seat = this.seats[team];
    if (this.locked || !seat) return;
    const b = this.ball, cur = seat.controlled;
    const fx = b.x + b.vx * 0.35, fz = b.z + b.vz * 0.35;
    const list = this.players.filter((p) => p.team === team && !p.off && p !== cur && p.slot.role !== 'GK');
    list.sort((p, q) => {
      const score = (r) => {
        let s = len(r.x - fx, r.z - fz);
        if (len(input.x, input.z) > 0.4) s -= ((r.x - cur.x) * input.x + (r.z - cur.z) * input.z) / (dist(r, cur) + 1) * 10;
        return s;
      };
      return score(p) - score(q);
    });
    if (list[0]) { seat.controlled = list[0]; this.emit('switch'); }
  }

  updateRestart(dt, inputs) {
    const r = this.restart, p = r.taker, b = this.ball;
    r.t += dt;
    const input = inputs[r.team];
    const user = this.controlledBy(r.team) === p;
    // Let a person dive as goalkeeper against a penalty.
    const keeping = this.seats[1 - r.team];
    if (r.type === 'penalty' && keeping) {
      const k = inputs[1 - r.team];
      if (len(k.x, k.z) > 0.3) keeping.keeperGuess = Math.abs(k.z) > Math.abs(k.x) ? Math.sign(k.z) : 0;
    }
    b.y = r.type === 'throwin' ? 1.9 : R;
    b.x = r.x; b.z = r.z;
    for (const q of this.players) if (!q.off) integrate(q, dt);
    if (user) {
      // Penalties and free kicks keep the taker lined up: there the stick aims the shot.
      if (len(input.x, input.z) > 0.25 && r.type !== 'penalty' && r.type !== 'freekick') {
        // Aim by rotating the taker around the ball.
        const a = Math.atan2(input.z, input.x);
        p.face = a;
        if (r.type !== 'throwin') { p.x = r.x - Math.cos(a) * 0.7; p.z = r.z - Math.sin(a) * 0.7; }
      }
      let act = input.actions.find((a) => ['pass', 'through', 'shoot', 'lob', 'finesse'].includes(a.type));
      if (!act && r.t > 15) act = { type: r.type === 'penalty' ? 'shoot' : 'pass', power: 0.4 };
      if (act && r.t > 0.35) this.takeRestart(act, input);
    } else {
      if (r.t > (r.type === 'kickoff' ? 1.6 : r.type === 'penalty' || r.type === 'freekick' ? 2.6 : 1.5)) this.aiRestart();
    }
  }

  aiRestart() {
    const r = this.restart, p = r.taker, d = this.dir[r.team];
    const gd = len(d * PITCH.HL - r.x, r.z);
    if (r.type === 'penalty') this.takeRestart({ type: 'shoot', power: 0.35 + Math.random() * 0.4 }, { x: 0, z: (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.35) });
    else if (r.type === 'freekick' && gd < 28 && Math.abs(r.z) < 18) this.takeRestart({ type: 'finesse', power: 0.55 + Math.random() * 0.3 }, { x: d, z: Math.random() < 0.5 ? -0.6 : 0.6 });
    else if (r.type === 'corner') this.takeRestart({ type: 'lob', power: 0.4 }, { x: d * (PITCH.HL - 8) - r.x, z: -r.z });
    else {
      let mates = this.players.filter((q) => q.team === r.team && q !== p && !q.off && q.slot.role !== 'GK');
      const close = r.type === 'throwin' ? mates.filter((q) => dist(q, p) < 25) : mates;
      if (close.length) mates = close;
      mates.sort((a, c) => (nearestOpp(this, c) - dist(c, p) * 0.2) - (nearestOpp(this, a) - dist(a, p) * 0.2));
      const t = mates[(Math.random() * Math.min(3, mates.length)) | 0];
      this.takeRestart({ type: r.type === 'goalkick' && dist(t, p) > 25 ? 'lob' : 'pass', power: 0.3 }, { x: t.x - p.x, z: t.z - p.z }, t);
    }
  }

  takeRestart(act, input, target = null) {
    const r = this.restart, p = r.taker;
    this.phase = 'play';
    this.restart = null; this.wall = null;
    this.planT = 0;
    this.emit('whistle', { kind: r.type === 'kickoff' ? 'start' : 'go' });
    const keeper = this.players[(1 - r.team) * 11];
    this.owner = p; p.cool = 0;
    this.lastTouch = p; this.prevTouch = null;
    const err = this.isHuman(r.team) ? 1 : this.diff.error;
    const shot = act.type === 'shoot' || act.type === 'finesse';
    const noOff = r.type === 'throwin' || r.type === 'corner' || r.type === 'goalkick';
    if (noOff) this.noOffside = true;
    if (r.type === 'throwin') {
      this.ball.y = 1.9;
      doPass(this, p, 'pass', input.x, input.z, act.power * 0.3, target, err);
      const h = len(this.ball.vx, this.ball.vz), k = Math.min(1, 15 / (h || 1));
      this.ball.vx *= k; this.ball.vz *= k; this.ball.vy = 2.5;
      setState(p, 'throw', 0.4);
    } else if (shot && r.type !== 'kickoff') {
      doShot(this, p, input.z, act.power, act.type === 'finesse', err * (r.type === 'penalty' ? 0.7 : 1), r.type === 'freekick');
      // A wall hides the kick: the keeper reads a free kick late.
      if (r.type === 'freekick') keeper.react = 0.4 / this.diff.keeper;
      if (r.type === 'penalty') {
        // The keeper commits to a side as the ball is struck.
        const seat = this.seats[keeper.team], human = !!seat;
        const read = Math.random() < 0.3 * this.diff.keeper;
        const side = human ? (seat.keeperGuess ?? 0) : read ? Math.sign(this.ball.vz) : [-1, 0, 1][(Math.random() * 3) | 0];
        keeper.react = 9;
        if (side) {
          keeper.vz = side * 5.2; keeper.diveZ = side; keeper.diveY = clamp(human ? 0.8 : 0.3 + Math.random() * 1.4, 0.2, 2);
          setState(keeper, 'dive', 0.8);
        }
        if (seat) seat.keeperGuess = 0;
      }
    } else {
      doPass(this, p, shot ? 'pass' : act.type, input.x, input.z, act.power, target, err);
    }
    if (noOff) this.offsideFlag = null;
  }

  tickClock(dt) {
    this.clock += dt * (5400 / this.duration);
    const end = this.half * 2700;
    if (this.clock < end || this.phase !== 'play') return;
    // Let a promising attack finish before blowing.
    const danger = Math.abs(this.ball.x) > 25 && this.clock < end + 270;
    if (danger) return;
    this.clock = end;
    this.owner = null; this.pending = null;
    this.phase = this.half === 1 ? 'half' : 'full';
    this.emit('whistle', { kind: this.phase });
    this.emit(this.phase === 'half' ? 'halfTime' : 'fullTime');
  }

  secondHalf() {
    this.half = 2; this.clock = 2700;
    this.dir = [-1, 1];
    for (const p of this.players) p.stamina = Math.min(1, p.stamina + 0.3);
    setupRestart(this, 'kickoff', 1);
  }

  sendOff(p) {
    p.off = true; p.x = 0; p.z = -PITCH.HW - 6; p.vx = p.vz = 0;
    const seat = this.seatOf(p);
    if (seat) seat.controlled = this.players.find((q) => q.team === p.team && !q.off && q.slot.role !== 'GK');
  }

  substitute(playerId, benchIndex) {
    const p = this.players[playerId], t = p.team;
    if (p.off || p.career || this.subsUsed[t] >= 5 || !this.benches[t][benchIndex]) return false;
    const inc = this.benches[t].splice(benchIndex, 1)[0];
    Object.assign(p, { name: inc.name, num: inc.num, attrs: { ...inc.attrs }, look: inc.look, stamina: 1, yellow: 0, stat: { goals: 0, assists: 0, shots: 0, passes: 0, tackles: 0, saves: 0 } });
    this.subsUsed[t]++;
    this.emit('sub', { id: p.id });
    return true;
  }
}
