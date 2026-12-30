// Procedurally built, skinned humanoid footballer (original geometry, no external assets).
import * as THREE from '../../vendor/three.module.min.js';
import { SKIN, HAIR } from '../teams/teams.js';

export const BONES = ['hips', 'spine', 'chest', 'neck', 'armL', 'foreL', 'armR', 'foreR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
// name: [parent, x, y, z] in the bind pose. The player faces +x; +z is his right.
const REST = {
  hips: [null, 0, 0.96, 0], spine: ['hips', 0, 1.08, 0], chest: ['spine', 0, 1.27, 0], neck: ['chest', 0, 1.53, 0],
  armL: ['chest', 0, 1.45, -0.215], foreL: ['armL', 0, 1.15, -0.245], armR: ['chest', 0, 1.45, 0.215], foreR: ['armR', 0, 1.15, 0.245],
  thighL: ['hips', 0, 0.93, -0.105], shinL: ['thighL', 0, 0.51, -0.11], footL: ['shinL', 0, 0.09, -0.11],
  thighR: ['hips', 0, 0.93, 0.105], shinR: ['thighR', 0, 0.51, 0.11], footR: ['shinR', 0, 0.09, 0.11],
};

class Builder {
  constructor() { this.pos = []; this.col = []; this.si = []; this.sw = []; this.idx = []; this.c = new THREE.Color(); }
  vert(x, y, z, color, a, b = a, w = 0) {
    this.c.setHex(color);
    this.pos.push(x, y, z); this.col.push(this.c.r, this.c.g, this.c.b);
    this.si.push(B[a], B[b], 0, 0); this.sw.push(1 - w, w, 0, 0);
    return this.pos.length / 3 - 1;
  }
  /** Loft elliptical rings, listed top to bottom. ring: [y, x, z, rx, rz, color, boneA, boneB, weightB] */
  tube(rings, seg = 10) {
    let prev = null;
    for (const [y, x, z, rx, rz, color, a, b, w] of rings) {
      const ring = [];
      for (let i = 0; i < seg; i++) {
        const t = (i / seg) * Math.PI * 2;
        ring.push(this.vert(x + Math.cos(t) * rx, y, z + Math.sin(t) * rz, color, a, b, w));
      }
      if (prev) for (let i = 0; i < seg; i++) {
        const j = (i + 1) % seg;
        this.idx.push(prev[i], prev[j], ring[i], prev[j], ring[j], ring[i]);
      }
      prev = ring;
    }
  }
  /** Ellipsoid (optionally only the part accepted by keep(nx, ny, nz)). */
  blob(cx, cy, cz, rx, ry, rz, color, bone, wseg = 12, hseg = 9, keep) {
    const g = [];
    for (let v = 0; v <= hseg; v++) {
      const phi = (v / hseg) * Math.PI, row = [];
      for (let u = 0; u < wseg; u++) {
        const th = (u / wseg) * Math.PI * 2;
        const n = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
        row.push({ i: this.vert(cx + n[0] * rx, cy + n[1] * ry, cz + n[2] * rz, color, bone), n });
      }
      g.push(row);
    }
    for (let v = 0; v < hseg; v++) for (let u = 0; u < wseg; u++) {
      const a = g[v][u], b = g[v][(u + 1) % wseg], c = g[v + 1][u], d = g[v + 1][(u + 1) % wseg];
      if (keep && ![a, b, c, d].some((q) => keep(...q.n))) continue;
      this.idx.push(a.i, b.i, c.i, b.i, d.i, c.i);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

function buildGeometry(look, kit) {
  const g = new Builder();
  const skin = SKIN[look.skin], hair = HAIR[look.hair];
  const { shirt, shorts, socks, trim, boots, gloves, sleeves } = kit;
  // Torso, waist to collar.
  g.tube([
    [1.535, 0, 0, 0.055, 0.06, trim, 'chest'], [1.505, 0, 0, 0.085, 0.13, shirt, 'chest'], [1.45, 0, 0, 0.11, 0.215, shirt, 'chest'],
    [1.36, 0.008, 0, 0.128, 0.205, shirt, 'chest'], [1.25, 0.004, 0, 0.11, 0.172, shirt, 'chest', 'spine', 0.6],
    [1.14, 0, 0, 0.092, 0.148, shirt, 'spine'], [1.04, 0, 0, 0.096, 0.155, shirt, 'spine', 'hips', 0.7],
    [1.035, 0, 0, 0.1, 0.159, trim, 'hips'], [1.01, 0, 0, 0.101, 0.161, trim, 'hips'], [1.009, 0, 0, 0.101, 0.161, shorts, 'hips'],
    [0.93, -0.005, 0, 0.112, 0.175, shorts, 'hips'], [0.86, 0, 0, 0.08, 0.12, shorts, 'hips'],
  ], 14);
  g.tube([[1.61, 0.004, 0, 0.052, 0.052, skin, 'neck'], [1.52, 0, 0, 0.058, 0.062, skin, 'neck', 'chest', 0.5]], 9);
  for (const [s, side] of [[-1, 'L'], [1, 'R']]) {
    const th = 'thigh' + side, sh = 'shin' + side, ft = 'foot' + side, z = s * 0.107;
    g.tube([
      [0.97, 0, z * 0.85, 0.09, 0.085, shorts, 'hips', th, 0.5], [0.86, 0, z, 0.095, 0.092, shorts, th], [0.64, 0, z * 1.05, 0.074, 0.072, shorts, th],
      [0.638, 0, z * 1.05, 0.063, 0.062, skin, th], [0.555, 0, z * 1.04, 0.052, 0.05, skin, th], [0.51, 0.006, z * 1.04, 0.054, 0.05, skin, th, sh, 0.5],
      [0.465, 0, z * 1.04, 0.05, 0.048, skin, sh], [0.463, 0, z * 1.04, 0.054, 0.052, trim, sh], [0.43, -0.004, z * 1.04, 0.058, 0.056, trim, sh],
      [0.428, -0.004, z * 1.04, 0.058, 0.056, socks, sh], [0.34, -0.012, z * 1.03, 0.062, 0.056, socks, sh],
      [0.2, 0, z * 1.03, 0.043, 0.042, socks, sh], [0.1, 0, z * 1.03, 0.038, 0.038, socks, sh, ft, 0.5], [0.06, 0, z * 1.03, 0.04, 0.042, boots, ft],
    ], 10);
    g.blob(0.055, 0.047, z * 1.04, 0.135, 0.048, 0.056, boots, ft, 12, 7);
    g.blob(0.06, 0.018, z * 1.04, 0.138, 0.018, 0.058, trim, ft, 10, 4);
    const ar = 'arm' + side, fo = 'fore' + side, a = s * 0.218;
    const lower = sleeves || skin;
    g.blob(0, 1.445, s * 0.2, 0.07, 0.068, 0.072, shirt, ar, 10, 7);
    g.tube([
      [1.46, 0, a, 0.058, 0.056, shirt, 'chest', ar, 0.6], [1.35, 0, a * 1.07, 0.051, 0.05, shirt, ar], [1.275, 0, a * 1.1, 0.047, 0.047, shirt, ar],
      [1.272, 0, a * 1.1, 0.041, 0.041, lower, ar], [1.17, 0, a * 1.13, 0.035, 0.035, lower, ar, fo, 0.35],
      [1.13, 0, a * 1.14, 0.037, 0.037, lower, ar, fo, 0.7], [1.04, 0.004, a * 1.16, 0.038, 0.035, lower, fo], [0.9, 0.004, a * 1.18, 0.024, 0.027, lower, fo],
    ], 9);
    const big = gloves ? 1.45 : 1;
    g.blob(0.006, 0.85, a * 1.19, 0.028 * big, 0.062 * big, 0.038 * big, gloves || skin, fo, 8, 6);
    g.blob(0.028, 0.875, a * 1.13, 0.014, 0.032, 0.014, gloves || skin, fo, 6, 4);
  }
  // Head and face.
  const hy = 1.69;
  g.blob(0.008, hy, 0, 0.1, 0.122, 0.09, skin, 'neck', 16, 12);
  g.blob(0.032, hy - 0.052, 0, 0.068, 0.058, 0.065, skin, 'neck', 10, 8);
  g.blob(0.108, hy - 0.012, 0, 0.02, 0.028, 0.016, skin, 'neck', 7, 5);
  for (const s of [-1, 1]) {
    g.blob(-0.005, hy - 0.005, s * 0.09, 0.022, 0.032, 0.012, skin, 'neck', 7, 5);
    g.blob(0.097, hy + 0.018, s * 0.033, 0.008, 0.009, 0.013, 0x22160f, 'neck', 6, 4);
    g.blob(0.097, hy + 0.038, s * 0.034, 0.008, 0.005, 0.024, hair, 'neck', 6, 4);
  }
  g.blob(0.095, hy - 0.052, 0, 0.012, 0.007, 0.028, 0x8a4a42, 'neck', 7, 4);
  const styles = [
    { r: 1.05, line: 0.25 }, // short crop
    { r: 1.015, line: 0.3 }, // buzz
    { r: 1.14, line: -0.15 }, // long
    { r: 1.07, line: 0.45, tuft: true },
  ];
  const st = styles[look.style];
  g.blob(0.002, hy + 0.006, 0, 0.102 * st.r, 0.124 * st.r, 0.093 * st.r, hair, 'neck', 16, 12,
    (nx, ny) => ny > st.line + Math.max(0, nx) * 0.55 || (nx < -0.35 && ny > -0.35));
  if (st.tuft) g.blob(0.02, hy + 0.118, 0, 0.075, 0.04, 0.05, hair, 'neck', 10, 6);
  return g.geometry();
}

let numberAtlas = null;
function numberTexture(ink) {
  numberAtlas ??= {};
  if (numberAtlas[ink]) return numberAtlas[ink];
  const c = document.createElement('canvas'); c.width = c.height = 640;
  const x = c.getContext('2d');
  x.fillStyle = ink; x.font = '900 52px Arial Black, Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let n = 0; n < 100; n++) x.fillText(String(n), (n % 10) * 64 + 32, Math.floor(n / 10) * 64 + 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (numberAtlas[ink] = new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.3 }));
}

export function kitFor(team, keeper, awayClash) {
  if (keeper) return { shirt: team.keeper, shorts: team.keeper, socks: team.keeper, trim: 0x111111, boots: 0x222222, gloves: 0xf5f5f5, sleeves: team.keeper };
  const a = awayClash ? team.secondary : team.primary, b = awayClash ? team.primary : team.secondary;
  return { shirt: a, shorts: b, socks: a, trim: b, boots: 0x15151a };
}
export function colourClash(a, b) {
  const x = new THREE.Color(a), y = new THREE.Color(b);
  return Math.hypot(x.r - y.r, x.g - y.g, x.b - y.b) < 0.35;
}

/** Returns { root, body, bones, mesh } for one footballer. */
export function createFootballer(look, kit, num, material) {
  const geo = buildGeometry(look, kit);
  const bones = {};
  for (const [name, [parent, x, y, z]] of Object.entries(REST)) {
    const bone = new THREE.Bone(); bone.name = name;
    const p = parent ? REST[parent] : [null, 0, 0, 0];
    bone.position.set(x - p[1], y - p[2], z - p[3]);
    bones[name] = bone;
    if (parent) bones[parent].add(bone);
  }
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.add(bones.hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(BONES.map((n) => bones[n])));
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.2);
  mesh.castShadow = true;

  // Shirt number from the shared atlas.
  const plane = new THREE.PlaneGeometry(0.22, 0.22);
  const uv = plane.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + (num % 10)) / 10, (uv.getY(i) + 9 - Math.floor(num / 10)) / 10);
  const c = new THREE.Color(kit.shirt);
  const tag = new THREE.Mesh(plane, numberTexture(c.r * 0.3 + c.g * 0.6 + c.b * 0.1 > 0.35 ? '#101018' : '#ffffff'));
  tag.position.set(-0.137, 0.08, 0); tag.rotation.y = -Math.PI / 2;
  bones.chest.add(tag);

  const body = new THREE.Group(); body.add(mesh);
  const root = new THREE.Group(); root.add(body);
  root.scale.setScalar(look.height);
  return { root, body, bones, mesh };
}
