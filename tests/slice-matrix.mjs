// Exercise localized pulls on shallow plates, cups, bowls and tall vases.
// Compare the settled preview with the STL actually accepted by the exporter.
import assert from 'node:assert/strict';
import { presets, createModel } from '../studio/presets.js';
import { buildMesh, footLimit, sectionRadius } from '../studio/geometry.js';
import { checkProject, bounds, moveRadial } from '../studio/project.js';
import { dragTopPoint, edit, setPattern } from '../studio/edit.js';
import { radialPosition } from '../studio/geo-curves.js';
import { exportSTL } from '../studio/print.js';

let total = 0,
  maxWidthError = 0,
  maxDepthError = 0,
  minWallRatio = 1;
const failures = [];
for (const { id } of presets) {
  for (const mode of ['narrow', 'normal', 'wide', 'overlap', 'four', 'turned']) {
    try {
      const m = createModel(id);
      const s = m.section;
      if (mode === 'narrow') {
        moveRadial(s, 0, 1.1, 0.5, 0.1);
      } else if (mode === 'normal') {
        setPattern(m, 'flower');
        Object.assign(s, { twist: 26, rotation: -13 });
        moveRadial(s, 0, 0.92, 0.8, 0.2);
      } else if (mode === 'wide') {
        Object.assign(s, { symmetry: false, aspect: 0.92, scaleY: 1.08, rotation: 32 });
        moveRadial(s, 2, 1.15, 0.65, 0.35);
        moveRadial(s, 5, 0.9, 0.42, 0.2);
      } else if (mode === 'four') {
        edit(m, 'points', 4);
        dragTopPoint(m, 0, { angle: 344, distance: radialPosition(m, 0, 0.5).value * 0.91 }, 0.5, 0.2);
      } else if (mode === 'turned') {
        setPattern(m, 'flower');
        Object.assign(s, { rotation: -16, twist: 32, symmetry: false });
        dragTopPoint(m, 0, { angle: 350, distance: radialPosition(m, 0, 0.5).value * 1.03 }, 0.5, 0.35);
        dragTopPoint(m, 2, { angle: 73, distance: radialPosition(m, 2, 0.77).value * 0.98 }, 0.77, 0.2);
      } else {
        setPattern(m, 'wave');
        Object.assign(s, { twist: 54, mode: 'rise', from: 0.33, to: 0.81 });
        moveRadial(s, 0, 0.94, 0.3, 0.2);
        moveRadial(s, 0, 1.07, 0.52, 0.35);
        moveRadial(s, 1, 1.05, 0.9, 0.1);
      }
      const original = { ...s, slices: undefined };
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        if (s.slices.some((l) => Math.abs(t - l.at) < l.reach + 1e-8)) continue;
        for (let a = 0; a < 360; a += 15)
          assert.equal(sectionRadius(s, a, t), sectionRadius(original, a, t));
      }
      if (m.footH) m.footD = Math.min(m.footD, footLimit(m));
      const preview = bounds(buildMesh(checkProject(m)));
      const mesh = buildMesh(m, 'standard');
      const actual = bounds(mesh);
      const result = exportSTL(mesh);
      assert.ok(result.ok, result.errors.join(', '));
      const dx = Math.abs(preview.width - actual.width);
      const dy = Math.abs(preview.depth - actual.depth);
      maxWidthError = Math.max(maxWidthError, dx);
      maxDepthError = Math.max(maxDepthError, dy);
      minWallRatio = Math.min(minWallRatio, result.minSampledWall / m.wall);
      assert.ok(dx < 0.03 && dy < 0.03, 'dimension differences: ' + [dx, dy]);
      total++;
    } catch (e) {
      failures.push({ id, mode, error: e.message.slice(0, 140) });
    }
  }
}
console.log({ total, maxWidthError, maxDepthError, minWallRatio, failures });
assert.deepEqual(failures, []);
assert.equal(total, presets.length * 6);
