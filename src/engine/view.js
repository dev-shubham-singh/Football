import * as THREE from '../../vendor/three.module.min.js';
import { PITCH } from '../core/config.js';
import { damp, mulberry32 } from '../core/math.js';
import { createPitch, createGoals } from '../stadium/pitch.js';
import { createStadium, skyTexture, STADIUMS, TIMES } from '../stadium/stadium.js';
import { createFootballer, kitFor, colourClash } from '../players/model.js';
import { Animator } from '../animations/animator.js';
import { CameraRig } from '../camera/camera.js';
import { Governor } from './governor.js';

export function detectQuality() {
  const touch = navigator.maxTouchPoints > 1;
  const cores = navigator.hardwareConcurrency || 4;
  if (cores <= 3) return 'low';
  if (touch) return 'medium';
  return 'high';
}
const RATIO = { low: 1, medium: 1.6, high: 2 };

function ballTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#15151c';
  for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
    g.beginPath(); g.arc(i * 43 + (row % 2) * 21 + 8, row * 46 + 18, 11, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class View {
  constructor(canvas, quality) {
    this.canvas = canvas;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.shadowMap.enabled = quality === 'high';
    this.ratio = Math.min(window.devicePixelRatio || 1, RATIO[quality]);
    this.renderer.setPixelRatio(this.ratio);
    this.camera = new THREE.PerspectiveCamera(30, 2, 0.5, 600);
    this.rig = new CameraRig(this.camera);
    this.scene = null; this.time = 0; this.excite = 0.08;
    // Adaptive steps, cheapest to lose first: resolution, then shadows and confetti, then resolution again.
    const r = this.ratio;
    this.steps = [
      { ratio: r, shadows: true, confetti: 1 },
      { ratio: r * 0.85, shadows: true, confetti: 1 },
      { ratio: r * 0.85, shadows: false, confetti: 0.5 },
      { ratio: r * 0.72, shadows: false, confetti: 0.3 },
      { ratio: r * 0.62, shadows: false, confetti: 0 },
    ].map((s) => ({ ...s, ratio: Math.max(Math.min(r, 0.8), s.ratio) }));
    this.governor = new Governor(this.steps.length);
    this.resize();
  }
  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  dispose() {
    if (!this.scene) return;
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) {
        if (m === this.playerMat || m.shared) continue;
        // Disposing a material does not release its texture.
        if (m.map && !m.map.shared) m.map.dispose();
        m.dispose();
      }
      o.skeleton?.dispose();
    });
    this.playerMat?.dispose();
    this.sun?.dispose?.();
    this.scene.background?.dispose?.();
    this.scene = null; this.match = null;
  }

  build(match, { stadium = 'meridian', time = 'evening' } = {}) {
    this.dispose();
    const q = this.quality, T = TIMES[time];
    const scene = this.scene = new THREE.Scene();
    this.match = match;
    scene.background = skyTexture(time);
    scene.add(new THREE.HemisphereLight(T.hemi[0], T.hemi[1], T.hemi[2]));
    const sun = new THREE.DirectionalLight(T.sun[0], T.sun[1]);
    sun.position.set(...T.sun[2]);
    scene.add(sun, sun.target);
    this.sun = sun; this.sunOffset = new THREE.Vector3(...T.sun[2]).setLength(60);
    if (q === 'high') {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 10, far: 140 });
      sun.shadow.bias = -0.0008;
    }
    scene.add(createPitch(q));
    this.goals = createGoals(); scene.add(this.goals.group);
    const def = STADIUMS.find((s) => s.id === stadium) || STADIUMS[0];
    const [home, away] = match.teams;
    const clash = colourClash(home.primary, away.primary);
    this.stadium = createStadium(def, time, q, [home.primary, clash ? away.secondary : away.primary]);
    scene.add(this.stadium.group);

    this.playerMat = q === 'low' ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
    this.clash = clash;
    this.figures = match.players.map((p) => this.makeFigure(p));
    // A referee who follows play. He is scenery and never touches the ball.
    const ref = createFootballer({ skin: 2, hair: 1, style: 1, height: 1 }, { shirt: 0xf5e11c, shorts: 0x16161c, socks: 0x16161c, trim: 0x16161c, boots: 0x101014 }, 0, this.playerMat);
    ref.bones.chest.children.filter((c) => c.isMesh).forEach((c) => (c.visible = false));
    scene.add(ref.root);
    this.ref = { model: ref, anim: new Animator(ref, 0.4), p: { id: 30, x: -8, z: -9, vx: 0, vz: 0, face: 0, state: 'run', t: 0, anim: 0, look: { height: 1 }, slot: { role: 'CM' } } };

    // Blob shadows for all players and the ball share one draw call.
    const sc = document.createElement('canvas'); sc.width = sc.height = 64;
    const g = sc.getContext('2d'), r = g.createRadialGradient(32, 32, 4, 32, 32, 30);
    r.addColorStop(0, 'rgba(0,0,0,.6)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }), 23);
    this.blobs.frustumCulled = false;
    scene.add(this.blobs);

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.4, emissive: 0x222222 }));
    this.ball.castShadow = true;
    scene.add(this.ball);

    const ring = (color, inner, outer) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
      m.position.y = 0.03; scene.add(m); return m;
    };
    this.ring = ring(0x4dff6a, 0.55, 0.68);
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.34, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0x37f0ff }));
    this.targetRing = ring(0xffd23f, 0.9, 1.25);
    // The other person's player in a two-player match.
    this.ring2 = ring(0xff9b2f, 0.55, 0.68);
    this.arrow2 = new THREE.Mesh(this.arrow.geometry, new THREE.MeshBasicMaterial({ color: 0xff9b2f }));
    scene.add(this.arrow2);
    this.aim = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 0.18).rotateX(-Math.PI / 2).translate(2.4, 0, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    scene.add(this.arrow, this.aim);
    this.cones = [];

    // Confetti pool, reused for every goal.
    const n = q === 'low' ? 150 : 500;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const col = new Float32Array(n * 3), c = new THREE.Color();
    for (let i = 0; i < n; i++) { c.setHex([0xffd23f, 0x37f0ff, 0xff4d7d, 0xffffff][i % 4]); c.toArray(col, i * 3); }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.confetti = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.28, vertexColors: true }));
    this.confetti.visible = false; this.confetti.frustumCulled = false;
    this.confettiVel = new Float32Array(n * 3); this.confettiT = 0;
    scene.add(this.confetti);
    this.rig.snap = true;
    this.excite = 0.08;
    this.applyLevel();
    this.renderer.compile(scene, this.camera);
  }

  makeFigure(p) {
    const team = this.match.teams[p.team];
    const kit = kitFor(team, p.slot.role === 'GK', p.team === 1 && this.clash);
    const model = createFootballer(p.look, kit, p.num, this.playerMat);
    this.scene.add(model.root);
    return { model, anim: new Animator(model, p.id * 1.37), look: p.look };
  }

  setCones(list) {
    for (const c of this.cones) this.scene.remove(c);
    const geo = new THREE.ConeGeometry(0.28, 0.6, 10), mat = new THREE.MeshLambertMaterial({ color: 0xff7a1a });
    this.cones = [];
    for (const g of list) for (const s of [-1.6, 1.6]) {
      const m = new THREE.Mesh(geo, mat); m.position.set(g.x, 0.3, g.z + s); this.scene.add(m); this.cones.push(m);
    }
  }

  showTrophy() {
    const pts = [[0, 0], [0.55, 0], [0.55, 0.18], [0.18, 0.3], [0.12, 0.75], [0.28, 0.95], [0.62, 1.35], [0.66, 1.9], [0.58, 1.9], [0.52, 1.45], [0, 1.1]].map(([x, y]) => new THREE.Vector2(x, y));
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 0.75, roughness: 0.25, emissive: 0x4a3200, side: THREE.DoubleSide });
    const cup = new THREE.Group();
    cup.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 32), gold));
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 8, 24, Math.PI), gold);
      h.position.set(s * 0.64, 1.55, 0); h.rotation.z = -s * Math.PI / 2; cup.add(h);
    }
    cup.position.set(0, 0.4, 0);
    this.scene.add(cup);
    this.trophy = cup;
    this.burst(0, 0);
  }

  burst(x, z) {
    const a = this.confetti.geometry.attributes.position, v = this.confettiVel;
    for (let i = 0; i < a.count; i++) {
      a.setXYZ(i, x + (Math.random() - 0.5) * 10, 4 + Math.random() * 8, z + (Math.random() - 0.5) * 10);
      v[i * 3] = (Math.random() - 0.5) * 4; v[i * 3 + 1] = Math.random() * 4; v[i * 3 + 2] = (Math.random() - 0.5) * 4;
    }
    a.needsUpdate = true; this.confetti.visible = true; this.confettiT = 5;
  }

  onEvent(e) {
    if (e.type === 'goal') { this.excite = 1; const gx = this.match.dir[e.team] * PITCH.HL; this.burst(gx * 0.8, 0); }
    else if (['shot', 'save', 'woodwork', 'miss'].includes(e.type)) this.excite = Math.max(this.excite, 0.55);
    else if (e.type === 'net') for (const n of this.goals.nets) if (Math.sign(this.match.ball.x) === n.d) n.shake = 1;
    else if (e.type === 'sub') {
      const f = this.figures[e.id]; this.scene.remove(f.model.root);
      this.figures[e.id] = this.makeFigure(this.match.players[e.id]);
    }
  }

  render(dt, { paused = false, orbit = false } = {}) {
    const m = this.match;
    if (!m) return;
    this.time += dt;
    const step = paused ? 0 : dt;
    const mat = this._m ??= new THREE.Matrix4(), v = this._v ??= new THREE.Vector3(), q = this._q ??= new THREE.Quaternion(), s = this._s ??= new THREE.Vector3();
    const closeUp = m.phase === 'goal' && m.goalT > 1.1 && !orbit && (m.mode === 'match' || m.mode === 'practice');
    const scorer = closeUp ? m.players.indexOf(m.lastTouch) : -1;
    m.players.forEach((p, i) => {
      const f = this.figures[i];
      if (f.look !== p.look) { this.scene.remove(f.model.root); this.figures[i] = this.makeFigure(p); return; }
      f.model.root.visible = !p.off;
      if (!p.off) {
        f.model.root.position.set(p.x, 0, p.z);
        f.model.root.rotation.y = -p.face;
        if (i !== scorer) f.anim.update(p, step);   // the close-up scorer is posed below
      }
      const d = p.off ? 0 : p.state === 'dive' || p.state === 'slide' ? 1.7 : 1.05;
      this.blobs.setMatrixAt(i, mat.compose(v.set(p.x, 0.015, p.z), q, s.set(d, 1, d)));
    });
    if (scorer >= 0) {
      // The scorer turns to the camera with arms spread; nobody blocks the shot.
      m.players.forEach((p, i) => {
        const f = this.figures[i];
        if (i !== scorer && Math.abs(p.x - m.lastTouch.x) < 2.5 && p.z > m.lastTouch.z - 1 && p.z < m.lastTouch.z + 7) f.model.root.visible = false;
      });
      const p = m.players[scorer], f = this.figures[scorer];
      f.model.root.rotation.y = -Math.PI / 2 - 0.15;
      f.anim.update({ ...p, state: 'celebrate', id: 0, anim: -2, t: 4, vx: 0, vz: 0 }, step);
          }
    const r = this.ref, rp = r.p;
    r.model.root.visible = !closeUp && (m.mode === 'match' || m.mode === 'practice');
    if (r.model.root.visible && step) {
      const dx = m.ball.x - 7 * m.dir[0] - rp.x, dz = m.ball.z * 0.6 - 7 - rp.z, d = Math.hypot(dx, dz);
      const v2 = d > 1.5 ? Math.min(4.5, d * 0.8) : 0, ease = damp(4, step);
      rp.vx += ((d ? dx / d * v2 : 0) - rp.vx) * ease; rp.vz += ((d ? dz / d * v2 : 0) - rp.vz) * ease;
      rp.x += rp.vx * step; rp.z += rp.vz * step;
      rp.face = v2 > 0.5 ? Math.atan2(rp.vz, rp.vx) : Math.atan2(m.ball.z - rp.z, m.ball.x - rp.x);
      r.model.root.position.set(rp.x, 0, rp.z); r.model.root.rotation.y = -rp.face;
      r.anim.update(rp, step);
    }
    const b = m.ball, bs = Math.max(0.15, 0.55 - b.y * 0.08);
    this.blobs.setMatrixAt(22, mat.compose(v.set(b.x, 0.02, b.z), q, s.set(bs, 1, bs)));
    this.blobs.instanceMatrix.needsUpdate = true;
    this.ball.position.set(b.x, b.y + 0.02, b.z);
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 0.1 && step) this.ball.rotateOnWorldAxis(v.set(b.vz / sp, 0, -b.vx / sp), sp * step / R_BALL);

    const c = m.controlledBy(m.local), c2 = m.controlledBy(1 - m.local);
    const show = !!c && !c.off && m.phase !== 'goal' && !orbit;
    const set = m.mode === 'shootout' || (m.phase === 'restart' && ['penalty', 'freekick'].includes(m.restart.type));
    this.ring.visible = show;
    this.arrow.visible = show && !set;
    if (show) {
      this.ring.position.set(c.x, 0.035, c.z);
      this.arrow.position.set(c.x, 2.35 + Math.sin(this.time * 5) * 0.06, c.z);
    }
    const show2 = !!c2 && !c2.off && m.phase !== 'goal' && !orbit;
    this.ring2.visible = show2;
    this.arrow2.visible = show2 && !set;
    if (show2) {
      this.ring2.position.set(c2.x, 0.035, c2.z);
      this.arrow2.position.set(c2.x, 2.35 + Math.sin(this.time * 5) * 0.06, c2.z);
    }
    const taker = m.phase === 'restart' ? m.restart.taker : null;
    const aiming = taker && (taker === c || taker === c2) ? taker : null;
    this.aim.visible = !!aiming && !orbit;
    if (this.aim.visible) { this.aim.position.set(b.x, 0.05, b.z); this.aim.rotation.y = -aiming.face; }
    this.targetRing.visible = !!this.target;
    if (this.target) { this.targetRing.position.set(this.target.x, 0.04, this.target.z); this.targetRing.scale.setScalar(1 + Math.sin(this.time * 6) * 0.1); }

    this.excite += (0.3 - this.excite) * damp(0.35, dt);
    if (m.phase === 'goal') this.excite = 1;
    for (const n of this.goals.nets) { n.shake *= Math.exp(-3 * dt); n.back.position.x = 2.2 + Math.sin(this.time * 30) * n.shake * 0.22; }
    if (this.confettiT > 0) {
      this.confettiT -= dt;
      const a = this.confetti.geometry.attributes.position, vel = this.confettiVel;
      for (let i = 0; i < a.count; i++) {
        vel[i * 3 + 1] -= 3 * dt; if (vel[i * 3 + 1] < -1.6) vel[i * 3 + 1] = -1.6;
        a.setXYZ(i, a.getX(i) + vel[i * 3] * dt, Math.max(0.05, a.getY(i) + vel[i * 3 + 1] * dt), a.getZ(i) + vel[i * 3 + 2] * dt);
      }
      a.needsUpdate = true;
      if (this.confettiT <= 0) this.confetti.visible = false;
    }
    if (orbit) {
      const t = this.time * 0.07;
      this.camera.position.set(Math.sin(t) * 30, 9, 26 + Math.cos(t) * 8);
      this.camera.lookAt(0, 1, 0);
      if (this.camera.fov !== 38) { this.camera.fov = 38; this.camera.updateProjectionMatrix(); }
      this.rig.snap = true;
    } else if (!paused) this.rig.update(m, dt, this.camera.aspect);
    if (this.trophy) {
      this.trophy.rotation.y += dt;
      this.ring.visible = this.arrow.visible = this.ring2.visible = this.arrow2.visible = this.aim.visible = this.ball.visible = false;
      this.camera.position.set(0, 2.6, 6.5); this.camera.lookAt(0, 1.4, 0);
      if (this.confettiT <= 0) this.burst(0, 0);
    }
    if (this.sun.castShadow) {
      this.sun.target.position.set(this.rig.t.x, 0, this.rig.t.z);
      this.sun.position.copy(this.sun.target.position).add(this.sunOffset);
    }
    this.stadium.update(this.time, this.excite, this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  /** Feed one frame interval to the governor and apply whatever it decides. */
  adapt(dt, target) {
    if (this.governor.sample(dt, target)) this.applyLevel();
  }
  applyLevel() {
    const s = this.steps[this.governor.level];
    this.renderer.setPixelRatio(s.ratio); this.resize();
    if (this.sun && this.quality === 'high') this.sun.castShadow = s.shadows;
    if (this.confetti) this.confetti.geometry.setDrawRange(0, Math.floor(this.confetti.geometry.attributes.position.count * s.confetti));
  }
}
const R_BALL = 0.13;
