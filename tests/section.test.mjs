import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel } from '../studio/presets.js';
import { buildMesh } from '../studio/geometry.js';
import { verticalSection, horizontalSection } from '../studio/sections.js';
import { bounds } from '../studio/project.js';
import { exportSTL } from '../studio/print.js';
import { previewBudget } from '../studio/view-stage.js';

test('Limit live WebGL pixels on constrained devices and tolerate absent hardware hints', () => {
  const regular = previewBudget({});
  assert.equal(regular.ratio, 2);
  assert.deepEqual(regular, previewBudget({ hardwareConcurrency: 8, deviceMemory: 8 }));
  const low = previewBudget({ hardwareConcurrency: 8, deviceMemory: 2 });
  assert.ok(low.ratio < regular.ratio && low.pixels < regular.pixels && low.webkit < regular.webkit);
  assert.deepEqual(low, previewBudget({ hardwareConcurrency: 4 }));
});

const near = (a, b, t = 0.001) => assert.ok(Math.abs(a - b) < t, a + ' != ' + b);
test('Cross sections expose the real wall, cavity floor, rim and underside of the foot', () => {
  const m = createModel('foot-cup');
  const g = buildMesh(m);
  const slice = verticalSection(g);
  near(Math.max(...slice.map((p) => p[1])), 65);
  const under = slice.filter((p) => p[1] === 0).map((p) => p[0]);
  assert.deepEqual(under, [-19, -16, 16, 19]);
  assert.equal(horizontalSection(g, 14).length, 1);
  assert.equal(horizontalSection(g, 14.1).length, 2);
  assert.equal(horizontalSection(g, 1).length, 0);
  const [lip, cavity] = horizontalSection(g, 65);
  near(lip[0][0], 45);
  assert.ok(cavity[0][0] < lip[0][0] - 2.99);
  assert.equal(lip.length, g.ringSize);
  const j = g.floorIndex + 1;
  const z = (g.levels[j] + g.levels[j + 1]) / 2;
  const [outer, inner] = horizontalSection(g, z);
  assert.equal(outer.length, g.ringSize * 2);
  assert.equal(inner.length, g.ringSize * 2);
  const i = j * g.ringSize * 3;
  near(outer[1][0], (g.positions[i] + g.positions[i + 3 * (g.ringSize + 1)]) / 2);
});
test('Steep underside check excludes the bed and scales with the master', () => {
  const m = createModel('cup');
  m.profile.forEach((p) => (p.r = 38));
  const upright = exportSTL(buildMesh(m, 'draft'));
  assert.ok(upright.ok);
  assert.equal(upright.overhang, null);
  const foot = buildMesh(createModel('foot-cup'), 'preview');
  const a = exportSTL(foot).overhang,
    b = exportSTL(foot, 1.2).overhang;
  near(a.from, 9);
  near(b.from, 10.8);
  near(b.to, a.to * 1.2);
  near(b.projectedArea / a.projectedArea, 1.44);
});
test('Peak alignment keeps width/depth consistent for a strongly twisted 12-petal bowl', () => {
  const m = createModel('deep-bowl');
  Object.assign(m.section, {
    kind: 'flower',
    count: 12,
    round: 0.16,
    sharp: 0.92,
    bulge: 0.26,
    dip: 0.17,
    rotation: 67,
    twist: 105,
    mode: 'band',
    scaleY: 1.07,
    aspect: 0.82,
  });
  const preview = bounds(buildMesh(m));
  for (const q of ['standard', 'fine']) {
    const final = bounds(buildMesh(m, q));
    near(preview.width, final.width, 0.02);
    near(preview.depth, final.depth, 0.02);
  }
});
