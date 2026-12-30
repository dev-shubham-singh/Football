import * as THREE from '../../vendor/three.module.min.js';
import { PITCH } from '../core/config.js';
import { mulberry32 } from '../core/math.js';

const MX = 7, MZ = 6;

function canvasTexture(c, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return t;
}

export function createPitch(quality) {
  const group = new THREE.Group();
  const W = PITCH.L + MX * 2, H = PITCH.W + MZ * 2;
  const s = quality === 'low' ? 9 : quality === 'medium' ? 16 : 19; // pixels per metre
  const c = document.createElement('canvas'); c.width = Math.round(W * s); c.height = Math.round(H * s);
  const g = c.getContext('2d'), rnd = mulberry32(7);
  g.fillStyle = '#4ea838'; g.fillRect(0, 0, c.width, c.height);
  const stripe = PITCH.L / 18;
  for (let i = -3; i < 22; i++) {
    g.fillStyle = i % 2 ? '#59b63f' : '#479d33';
    g.fillRect((MX + i * stripe) * s, 0, stripe * s + 1, c.height);
  }
  // Grass grain and worn patches.
  const blades = quality === 'low' ? 9000 : 60000;
  for (let i = 0; i < blades; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(40,120,20,0.12)' : 'rgba(225,255,150,0.16)';
    g.fillRect(rnd() * c.width, rnd() * c.height, 1.5, 2 + rnd() * 4);
  }
  for (const gx of [-1, 1]) {
    const px = (W / 2 + gx * (PITCH.HL - 4)) * s, py = (H / 2) * s;
    const grad = g.createRadialGradient(px, py, 0, px, py, 7 * s);
    grad.addColorStop(0, 'rgba(190,170,80,0.18)'); grad.addColorStop(1, 'rgba(190,170,80,0)');
    g.fillStyle = grad; g.fillRect(px - 8 * s, py - 8 * s, 16 * s, 16 * s);
  }
  // Markings.
  const X = (x) => (W / 2 + x) * s, Y = (z) => (H / 2 + z) * s;
  g.strokeStyle = 'rgba(255,255,255,0.92)'; g.fillStyle = g.strokeStyle; g.lineWidth = Math.max(2, 0.13 * s);
  const rect = (x, z, w, h) => g.strokeRect(X(x), Y(z), w * s, h * s);
  const arc = (x, z, r, a, b) => { g.beginPath(); g.arc(X(x), Y(z), r * s, a, b); g.stroke(); };
  const dot = (x, z) => { g.beginPath(); g.arc(X(x), Y(z), 0.22 * s, 0, 7); g.fill(); };
  rect(-PITCH.HL, -PITCH.HW, PITCH.L, PITCH.W);
  g.beginPath(); g.moveTo(X(0), Y(-PITCH.HW)); g.lineTo(X(0), Y(PITCH.HW)); g.stroke();
  arc(0, 0, PITCH.CIRCLE, 0, Math.PI * 2); dot(0, 0);
  const da = Math.acos((PITCH.BOX_D - PITCH.SPOT) / PITCH.CIRCLE);
  for (const d of [-1, 1]) {
    const gx = d * PITCH.HL;
    rect(d < 0 ? gx : gx - PITCH.BOX_D, -PITCH.BOX_HW, PITCH.BOX_D, PITCH.BOX_HW * 2);
    rect(d < 0 ? gx : gx - PITCH.SIX_D, -PITCH.SIX_HW, PITCH.SIX_D, PITCH.SIX_HW * 2);
    dot(gx - d * PITCH.SPOT, 0);
    const mid = d < 0 ? 0 : Math.PI;
    arc(gx - d * PITCH.SPOT, 0, PITCH.CIRCLE, mid - da, mid + da);
    for (const e of [-1, 1]) {
      const start = d < 0 ? (e < 0 ? 0 : -Math.PI / 2) : (e < 0 ? Math.PI / 2 : Math.PI);
      arc(gx, e * PITCH.HW, 1, start, start + Math.PI / 2);
    }
  }
  const mat = new THREE.MeshLambertMaterial({ map: canvasTexture(c, quality === 'low' ? 2 : 8) });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  group.add(ground);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(300, 220), new THREE.MeshLambertMaterial({ color: 0x4a9a44 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.05;
  group.add(apron);
  // Corner flags.
  const pole = new THREE.CylinderGeometry(0.025, 0.025, 1.5, 6), flag = new THREE.PlaneGeometry(0.45, 0.3);
  const white = new THREE.MeshLambertMaterial({ color: 0xffffff }), red = new THREE.MeshLambertMaterial({ color: 0xffd400, side: THREE.DoubleSide });
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const p = new THREE.Mesh(pole, white); p.position.set(x * PITCH.HL, 0.75, z * PITCH.HW);
    const f = new THREE.Mesh(flag, red); f.position.set(x * PITCH.HL - x * 0.23, 1.33, z * PITCH.HW);
    group.add(p, f);
  }
  return group;
}

export function createGoals() {
  const group = new THREE.Group();
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 3; g.strokeRect(0, 0, 64, 64);
  const tex = canvasTexture(c, 4); tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, emissive: 0x333333 });
  const hw = PITCH.GOAL_HW, h = PITCH.GOAL_H, D = PITCH.NET;
  const netPlane = (w, ht) => {
    const geo = new THREE.PlaneGeometry(w, ht);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 0.22, uv.getY(i) * ht / 0.22);
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.6 }));
  };
  const bar = (len, r, x, y, z, axis) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), white);
    m.position.set(x, y, z);
    if (axis === 'x') m.rotation.z = Math.PI / 2; if (axis === 'z') m.rotation.x = Math.PI / 2;
    m.castShadow = true;
    return m;
  };
  const nets = [];
  for (const d of [-1, 1]) {
    const goal = new THREE.Group();
    for (const s of [-1, 1]) {
      goal.add(bar(h, 0.065, 0, h / 2, s * hw), bar(D, 0.025, D / 2, h, s * hw, 'x'), bar(D, 0.025, D / 2, 0.03, s * hw, 'x'), bar(h, 0.025, D, h / 2, s * hw));
      const side = netPlane(D, h); side.position.set(D / 2, h / 2, s * hw); goal.add(side);
    }
    goal.add(bar(hw * 2 + 0.13, 0.065, 0, h, 0, 'z'), bar(hw * 2, 0.025, D, h, 0, 'z'), bar(hw * 2, 0.025, D, 0.03, 0, 'z'));
    const back = netPlane(hw * 2, h); back.position.set(D, h / 2, 0); back.rotation.y = Math.PI / 2;
    const top = netPlane(D, hw * 2); top.position.set(D / 2, h, 0); top.rotation.x = -Math.PI / 2;
    goal.add(back, top);
    goal.position.x = d * PITCH.HL; goal.scale.x = d;
    nets.push({ back, d, shake: 0 });
    group.add(goal);
  }
  return { group, nets };
}
