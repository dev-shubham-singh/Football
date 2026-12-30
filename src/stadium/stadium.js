import * as THREE from '../../vendor/three.module.min.js';
import { PITCH } from '../core/config.js';
import { mulberry32 } from '../core/math.js';
import { createCrowdBlock, crowdMaterial } from './crowd.js';

export const STADIUMS = [
  { id: 'meridian', name: 'Meridian Arena', info: 'Three tiers · 62,000', tiers: 3, seat: 0x34406a, frame: 0xaab2c8, roof: true, accent: '#35e0c2' },
  { id: 'harbour', name: 'Harbour Ground', info: 'Two tiers · 38,000', tiers: 2, seat: 0xe0485a, frame: 0xf2ead8, roof: true, accent: '#ffcf33' },
  { id: 'highfield', name: 'Highfield Park', info: 'Open bowl · 24,000', tiers: 2, seat: 0x23a873, frame: 0xdbe6e2, roof: false, accent: '#ff5d8f' },
];
export const TIMES = {
  day:     { sky: ['#3fa9ff', '#d9f3ff'], hemi: [0xffffff, 0x8fbf6a, 2.05], sun: [0xfff6dc, 2.3, [40, 70, 35]], crowd: 1.25, glow: 0 },
  evening: { sky: ['#6a7fe0', '#ffc28a'], hemi: [0xfff0e6, 0x7fa060, 2.1], sun: [0xffcf94, 2.3, [-60, 40, 40]], crowd: 1.12, glow: 0.35 },
  night:   { sky: ['#101d55', '#3d5bb0'], hemi: [0xe8f0ff, 0x6c9a58, 2.2], sun: [0xffffff, 2.3, [20, 60, 30]], crowd: 1.05, glow: 1 },
};
export function skyTexture(time) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, TIMES[time].sky[0]); grad.addColorStop(0.75, TIMES[time].sky[1]);
  g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
  if (time !== 'night') {
    g.fillStyle = 'rgba(255,255,255,0.32)';
    for (const [x, y, r] of [[60, 50, 22], [88, 44, 30], [120, 54, 20], [270, 90, 18], [296, 82, 26], [324, 92, 17], [430, 40, 24], [456, 48, 18]]) { g.beginPath(); g.ellipse(x, y, r, r * 0.45, 0, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function adTexture(accent) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#0a0d24'; g.fillRect(0, 0, 1024, 64);
  g.fillStyle = accent; g.fillRect(0, 60, 1024, 4);
  g.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    const x = i * 256 + 36;
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(x + 18, 31, 15, 0, 7); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x + 18, 31, 6, 0, 7); g.fill();
    g.font = 'italic 900 34px Arial'; g.fillText('APEX XI', x + 44, 33, 160);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(220,235,255,.45)'); r.addColorStop(1, 'rgba(200,220,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createStadium(def, time, quality, colours) {
  const group = new THREE.Group(), T = TIMES[time], rnd = mulberry32(99);
  const crowdMat = crowdMaterial();
  crowdMat.uniforms.uLight.value = T.crowd;
  crowdMat.uniforms.uFog.value.set(T.sky[1]).multiplyScalar(0.85);
  const spacing = quality === 'low' ? 1.45 : quality === 'medium' ? 0.95 : 0.68;
  const rowSkip = quality === 'low' ? 2 : 1;
  const concrete = new THREE.MeshLambertMaterial({ color: def.seat });
  const frame = new THREE.MeshLambertMaterial({ color: def.frame });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xf4f6fb, side: THREE.DoubleSide });
  const stands = [];
  // Each stand is built facing -z (seats rise toward +z) then rotated into place.
  const layout = [
    { key: 'far', ry: Math.PI, off: PITCH.HW + 7, len: 116 },
    { key: 'near', ry: 0, off: PITCH.HW + 7, len: 116 },
    { key: 'right', ry: Math.PI / 2, off: PITCH.HL + 8, len: 82 },
    { key: 'left', ry: -Math.PI / 2, off: PITCH.HL + 8, len: 82 },
  ];
  for (const L of layout) {
    const stand = new THREE.Group(), seats = [], steps = [];
    let y = 1.0, d = 0;
    for (let tier = 0; tier < def.tiers; tier++) {
      const rows = tier === 0 ? 10 : 8, rise = 0.48 + tier * 0.12;
      for (let r = 0; r < rows; r++) {
        steps.push({ y, d });
        if (r % rowSkip === 0) for (let x = -L.len / 2 + 0.6; x < L.len / 2 - 0.5; x += spacing) {
          if (Math.abs(((x + 200) % 14) - 7) < 0.65) continue; // stairways
          if (rnd() < 0.08) continue;
          seats.push({ x, y, z: d + 0.45, ry: Math.PI, end: L.key === 'left' ? -1 : L.key === 'right' ? 1 : Math.sign(x) * (L.key === 'far' ? -1 : 1) });
        }
        y += rise; d += 0.9;
      }
      // Fascia between tiers.
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(L.len, 1.5, 0.3), frame);
      fascia.position.set(0, y + 0.55, d + 0.2);
      if (tier < def.tiers - 1) stand.add(fascia);
      y += 1.9; d += 0.7;
    }
    const step = new THREE.BoxGeometry(L.len, 0.5, 0.9);
    const inst = new THREE.InstancedMesh(step, concrete, steps.length);
    const m = new THREE.Matrix4();
    steps.forEach((s, i) => inst.setMatrixAt(i, m.makeTranslation(0, s.y - 0.25, s.d + 0.45)));
    inst.computeBoundingSphere();
    const base = new THREE.Mesh(new THREE.BoxGeometry(L.len, 1.3, 0.4), frame); base.position.set(0, 0.6, -0.1);
    const back = new THREE.Mesh(new THREE.BoxGeometry(L.len, y + 1, 0.6), frame); back.position.set(0, (y + 1) / 2, d + 0.6);
    stand.add(inst, base, back, createCrowdBlock(seats, colours, crowdMat, rnd));
    if (def.roof) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(L.len, 0.35, d * 0.6), roofMat);
      roof.position.set(0, y + 3.2, d * 0.72); roof.rotation.x = -0.06;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(L.len, 0.18, 0.18), new THREE.MeshBasicMaterial({ color: T.glow ? 0xdfeaff : 0x9aa4b5 }));
      strip.position.set(0, y + 2.95, d * 0.43);
      stand.add(roof, strip);
      for (let x = -L.len / 2; x <= L.len / 2; x += L.len / 6) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.35, 4, 0.35), frame); p.position.set(x, y + 1.6, d + 0.4); stand.add(p);
      }
    }
    const holder = new THREE.Group(); holder.add(stand);
    stand.position.z = L.off; holder.rotation.y = L.ry;
    holder.userData.key = L.key;
    stands.push(holder); group.add(holder);
  }
  // Advertising boards.
  const adTex = adTexture(def.accent);
  const boards = [];
  const board = (len, x, z, ry, key) => {
    const t = adTex.clone(); t.repeat.set(len / 40, 1); t.needsUpdate = true;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.95), new THREE.MeshBasicMaterial({ map: t }));
    mesh.position.set(x, 0.55, z); mesh.rotation.y = ry; mesh.userData.key = key;
    boards.push(mesh); group.add(mesh);
  };
  board(108, 0, -PITCH.HW - 4, 0, 'far'); board(108, 0, PITCH.HW + 4.5, Math.PI, 'near');
  for (const s of [-1, 1]) board(58, s * (PITCH.HL + 5), 0, -s * Math.PI / 2, s > 0 ? 'right' : 'left');
  // Floodlight towers.
  const glow = glowTexture();
  const lamp = new THREE.MeshBasicMaterial({ color: T.glow ? 0xffffff : 0x8d96a8 });
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const tower = new THREE.Group();
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 34, 8), frame); mast.position.y = 17;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.6, 0.6), lamp); panel.position.y = 35;
    panel.lookAt(-x * 66, -10, -z * 48);
    tower.add(mast, panel);
    if (T.glow) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, opacity: T.glow }));
      sp.scale.set(18, 18, 1); sp.position.set(-x * 0.6, 35, -z * 0.6); tower.add(sp);
    }
    tower.position.set(x * 74, 0, z * 58);
    tower.userData.key = z > 0 ? 'near' : 'far';
    group.add(tower);
  }
  return {
    group, stands, boards, crowdMat,
    update(time_, excite, camPos) {
      crowdMat.uniforms.uTime.value = time_;
      crowdMat.uniforms.uExcite.value = excite;
      for (const b of boards) b.material.map.offset.x = (time_ * 0.012) % 1;
      // Hide whatever sits between the camera and the pitch.
      const hide = { near: camPos.z > PITCH.HW + 2, far: camPos.z < -PITCH.HW - 2, right: camPos.x > PITCH.HL + 2, left: camPos.x < -PITCH.HL - 2 };
      for (const o of group.children) if (o.userData.key) o.visible = !hide[o.userData.key];
    },
  };
}
