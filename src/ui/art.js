// Original artwork: crests drawn as SVG and player portraits rendered from the game's own 3D model.
import * as THREE from '../../vendor/three.module.min.js';
import { createFootballer, kitFor } from '../players/model.js';

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

/** A shield crest in the team's colours with its initials. */
export function crest(t) {
  const a = hex(t.primary), b = hex(t.secondary);
  return `<svg class="crest" viewBox="0 0 100 112" aria-hidden="true"><path d="M8 10 50 2 92 10V62C92 86 74 101 50 110 26 101 8 86 8 62Z" fill="${a}" stroke="#ffd86b" stroke-width="5"/>
    <path d="M50 2 92 10V62C92 86 74 101 50 110Z" fill="${b}" opacity=".85"/><circle cx="50" cy="52" r="29" fill="#0d1030" stroke="#fff" stroke-width="3"/>
    <text x="50" y="61" text-anchor="middle" font-size="24" font-weight="900" font-style="italic" fill="#fff" font-family="Arial">${t.short}</text></svg>`;
}

const ICONS = {
  ball: '<circle cx="12" cy="12" r="9.5"/><path d="m12 7.5 4 3-1.5 4.8h-5L8 10.5zM12 2.5v5M16 10.5l5-1.8M14.500 15.3l3 4.200M9.500 15.3l-3 4.200M8 10.5 3 8.700"/>',
  career: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H3.500c0 3 1.500 4.500 4 4.500M17 6h3.500c0 3-1.500 4.500-4 4.500M12 14v4M8 21h8M9.500 18h5v3"/>',
  cup: '<path d="M6 3h12v6a6 6 0 0 1-12 0zM6 5H3v2a4 4 0 0 0 4 4M18 5h3v2a4 4 0 0 1-4 4M12 15v3M7 21h10M9 18h6"/>',
  cone: '<path d="M10.500 3h3L18 19H6zM3 21h18M9 10h6M7.500 15h9"/>',
  goal: '<path d="M3 19V6h18v13M7 6v10h10V6M3 10h18M3 14h18M11 6v10M15 6v10"/>',
  gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100"/><circle cx="12" cy="12" r="6.500"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7z"/>',
};
export const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

let renderer;
const cache = new Map();
/** Chest-up portrait of a player in a team's kit, as an image URL. */
export function portrait(team, look, num, turn = 0.35) {
  const key = [team.id, team.primary, team.secondary, look.skin, look.hair, look.style, num, turn].join();
  if (cache.has(key)) return cache.get(key);
  let url = '';
  try {
    renderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(560, 700, false);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe8e6ff, 0x30205c, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(3, 3, 2); scene.add(sun);
    const rim = new THREE.DirectionalLight(0x9a5cff, 3); rim.position.set(-2, 2, -3); scene.add(rim);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    const f = createFootballer({ ...look, height: 1 }, kitFor(team, false, false), num, mat);
    const b = f.bones;
    b.armL.rotation.x = 0.1; b.armR.rotation.x = -0.1; b.foreL.rotation.z = 0.25; b.foreR.rotation.z = 0.25; b.neck.rotation.z = 0.08;
    // The model faces +x; turn it to face the camera with a slight angle.
    f.root.rotation.y = -Math.PI / 2 + turn;
    scene.add(f.root);
    const cam = new THREE.PerspectiveCamera(24, 0.8, 0.1, 20);
    cam.position.set(0, 1.42, 2.25); cam.lookAt(0, 1.46, 0);
    renderer.render(scene, cam);
    url = renderer.domElement.toDataURL('image/png');
    f.mesh.geometry.dispose(); f.mesh.skeleton.dispose(); mat.dispose();
  } catch { /* no spare graphics context: the menu works without the picture */ }
  cache.set(key, url);
  return url;
}
