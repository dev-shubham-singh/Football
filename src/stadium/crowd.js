// Thousands of spectators drawn with one instanced draw call per stand, animated on the GPU.
import * as THREE from '../../vendor/three.module.min.js';

function personGeometry() {
  const pos = [], part = [], idx = [];
  const box = (cx, cy, cz, w, h, d, p) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(cx, cy, cz);
    const base = pos.length / 3;
    pos.push(...g.attributes.position.array);
    for (let i = 0; i < g.attributes.position.count; i++) part.push(p);
    for (const i of g.index.array) idx.push(base + i);
  };
  box(0, 0.33, 0, 0.44, 0.66, 0.24, 0);   // torso
  box(0, 0.82, 0, 0.22, 0.25, 0.2, 1);    // head
  box(-0.29, 0.4, 0, 0.1, 0.42, 0.1, 2);  // arms
  box(0.29, 0.4, 0, 0.1, 0.42, 0.1, 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  return g;
}

export function crowdMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uExcite: { value: 0.1 }, uLight: { value: 1 }, uFog: { value: new THREE.Color(0x000000) } },
    vertexShader: `
      attribute float part; uniform float uTime, uExcite; varying vec3 vColor; varying float vDepth;
      void main() {
        vec3 p = position;
        float phase = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3 + instanceMatrix[3].y * 3.1;
        float keen = fract(sin(phase * 91.7) * 4375.5);
        float jump = max(0.0, sin(uTime * (5.0 + keen * 4.0) + phase)) * uExcite * step(1.0 - uExcite, keen);
        float wave = smoothstep(0.93, 1.0, sin(uTime * 1.3 - instanceMatrix[3].x * 0.07 - instanceMatrix[3].z * 0.07)) * uExcite;
        if (part > 1.5) p.y += (jump * 1.2 + wave) * 0.55;
        p.y += (jump + wave) * 0.32 + sin(uTime * 1.5 + phase) * 0.012;
        vec3 shirt = instanceColor;
        vec3 skin = mix(vec3(0.62, 0.38, 0.24), vec3(0.22, 0.11, 0.06), step(0.65, keen));
        vColor = (part > 0.5 && part < 1.5) ? skin : shirt * (part > 1.5 ? 0.75 : 1.0);
        vColor *= 0.75 + 0.35 * smoothstep(0.0, 0.9, position.y);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uLight; uniform vec3 uFog; varying vec3 vColor; varying float vDepth;
      void main() {
        vec3 c = mix(vColor * uLight, uFog, smoothstep(90.0, 260.0, vDepth));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** seats: [{x, y, z, ry, end}] for one stand. */
export function createCrowdBlock(seats, colours, material, rnd) {
  const mesh = new THREE.InstancedMesh(personGeometry(), material, seats.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const neutral = [0xffd23f, 0xff6fa5, 0x3ee6c4, 0xffffff, 0xff8a3d, 0x6cc4ff];
  seats.forEach((s, i) => {
    q.setFromAxisAngle(up, s.ry + (rnd() - 0.5) * 0.3);
    const k = 0.9 + rnd() * 0.22;
    m.compose(v.set(s.x + (rnd() - 0.5) * 0.12, s.y, s.z + (rnd() - 0.5) * 0.12), q, sc.set(k, k, k));
    mesh.setMatrixAt(i, m);
    const r = rnd();
    c.setHex(r < 0.55 ? colours[s.end > 0 ? 1 : 0] : r < 0.63 ? 0xf5f5f5 : neutral[(rnd() * neutral.length) | 0]);
    mesh.setColorAt(i, c);
  });
  mesh.computeBoundingSphere();
  return mesh;
}
