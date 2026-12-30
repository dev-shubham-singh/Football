// Feet must stay put while they are on the ground.
import assert from 'node:assert';
globalThis.document = { createElement: () => ({ getContext: () => ({ fillText() {} }) }) };
const THREE = await import('../vendor/three.module.min.js');
const { createFootballer, kitFor } = await import('../src/players/model.js');
const { Animator } = await import('../src/animations/animator.js');
const { TEAMS } = await import('../src/teams/teams.js');

const look = { skin: 1, hair: 1, style: 0, height: 1 };
for (const speed of [1.5, 3, 5, 8]) {
  const model = createFootballer(look, kitFor(TEAMS[0], false, false), 9, new THREE.MeshBasicMaterial());
  const anim = new Animator(model, 0);
  const p = { id: 0, x: 0, z: 0, vx: speed, vz: 0, face: 0, state: 'run', t: 0, anim: 0, look, slot: { role: 'ST' } };
  const v = new THREE.Vector3(), last = {}, slips = [];
  let lowest = 9;
  for (let i = 0; i < 600; i++) {
    p.x += speed / 120; model.root.position.x = p.x;
    anim.update(p, 1 / 120); model.root.updateMatrixWorld(true);
    for (const side of ['footL', 'footR']) {
      model.bones[side].getWorldPosition(v);
      lowest = Math.min(lowest, v.y);
      const down = v.y < 0.11;
      if (i > 120 && down && last[side]?.down) slips.push(Math.abs(v.x - last[side].x) * 120);
      last[side] = { x: v.x, down };
    }
  }
  assert.ok(slips.length > 40, `too few planted samples (${slips.length}), lowest ankle ${lowest}`);
  slips.sort((a, b) => a - b);
  const median = slips[slips.length >> 1];
  console.log(`speed ${speed} m/s: planted foot drifts ${median.toFixed(2)} m/s, lowest ankle ${lowest.toFixed(3)}`);
  assert.ok(median < speed * 0.12, 'feet are sliding');
}
