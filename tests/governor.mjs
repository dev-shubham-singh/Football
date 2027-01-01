import assert from 'node:assert';
import { Governor, Limiter } from '../src/engine/governor.js';
const feed = (g, fps, secs, target = 60) => { for (let t = 0; t < secs; t += 1 / fps) g.sample(1 / fps, target); };

for (const hz of [60, 90, 120, 144]) {
  const l = new Limiter(); let drawn = 0;
  for (let i = 0; i < hz * 10; i++) if (l.ready(1000 + i * 1000 / hz + Math.sin(i) * 0.8, 60)) drawn++;
  assert.ok(Math.abs(drawn / 10 - Math.min(hz, 60)) < 2.5, `${hz} Hz screen drew ${drawn / 10} fps`);
}
// Steady frame rate: nothing changes.
let g = new Governor(5); feed(g, 60, 60); assert.equal(g.level, 0);
// A device that gets faster as quality drops settles, then recovers when the load goes.
g = new Governor(5);
for (let i = 0; i < 40; i++) feed(g, [40, 45, 52, 60, 60][g.level], 2.1);
assert.ok(g.level >= 2 && g.level <= 4, `level ${g.level}`);
feed(g, 60, 600); assert.equal(g.level, 0, 'quality never came back');
// A hard 30 fps cap: lowering does not help, so it is undone.
g = new Governor(5); let worst = 0;
for (let i = 0; i < 120; i++) { feed(g, 30, 1); worst = Math.max(worst, g.level); }
assert.ok(worst <= 1, `kept degrading on a capped device: ${worst}`);
console.log('governor OK');
