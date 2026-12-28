// Run separately from the quick unit suite. Exercise both front projections
// after every ordered pair of presets, then transfer the stored result back.
import assert from 'node:assert/strict';
import { createModel, presets } from '../studio/presets.js';
import { changePreset, setPattern } from '../studio/edit.js';
import { checkProject, movePoint, moveRadial, copy } from '../studio/project.js';
import { footLimit, buildMesh, sectionRadius } from '../studio/geometry.js';
import { frontOutline } from '../studio/front-profile.js';
import { exportSTL } from '../studio/print.js';

function apply(model) {
  const m = checkProject(model);
  if (m.footH) m.footD = Math.min(m.footD, footLimit(m));
  return m;
}

const exports = new Set(['cup-plate', 'plate-moon', 'moon-rice']);
let pairs = 0,
  handles = 0,
  printed = 0;
for (const { id: source } of presets) {
  const original = createModel(source);
  const i = Math.floor(original.profile.length / 2);
  const p = original.profile[i];
  movePoint(original, i, { r: p.r * 1.07, z: p.z + (original.profile[i + 1].z - p.z) * 0.12 });
  setPattern(original, 'flower');
  Object.assign(original.section, { rotation: 14, twist: 21, mode: 'rise', from: 0.2 });
  moveRadial(original.section, 0, 1.03);

  for (const { id: target } of presets) {
    if (source === target) continue;
    const id = source + '-' + target;
    const m = apply(changePreset(original, target));
    const mesh = buildMesh(m, 'preview');
    const cut = frontOutline(mesh, true);
    const outline = frontOutline(mesh, false);
    const height = m.profile.at(-1).z;
    for (const { r, z } of m.profile) {
      const level = z + m.footH;
      const index = mesh.levels.findIndex((h) => Math.abs(h - level) < 1e-5);
      assert.ok(index >= 0, id + ' missing height ' + level);
      const start = index * mesh.ringSize * 3;
      let right = -Infinity;
      for (let j = 0; j < mesh.ringSize; j++) right = Math.max(right, mesh.positions[start + 3 * j]);
      const x = r * sectionRadius(m.section, 0, z / height);
      assert.ok(Math.abs(cut.at(level) - x) < 0.001, id + ' cut at ' + level);
      assert.ok(Math.abs(outline.at(level) - right) < 0.001, id + ' outline at ' + level);
      handles += 2;
    }
    if (exports.has(id)) {
      const result = exportSTL(buildMesh(m, 'standard'));
      assert.ok(result.ok, id + ' ' + result.errors.join(', '));
      printed++;
    }
    assert.deepEqual(m.section, original.section, id);
    const back = apply(changePreset(copy(m), source));
    assert.deepEqual(back.profile, original.profile, id);
    assert.deepEqual(back.section, original.section, id);
    pairs++;
  }
}
assert.equal(pairs, presets.length * (presets.length - 1));
assert.equal(printed, exports.size);
console.log({ pairs, handles, printed });
