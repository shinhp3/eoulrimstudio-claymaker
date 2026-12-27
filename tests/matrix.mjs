import { createModel, presets } from '../studio/presets.js';
import { buildMesh, footLimit } from '../studio/geometry.js';
import { bounds, checkProject } from '../studio/project.js';
import { edit, setPattern } from '../studio/edit.js';
import { exportSTL } from '../studio/print.js';
import assert from 'node:assert/strict';
let seed = 231997;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const tests = [];
for (const id of ['cup', 'plate', 'deep-bowl', 'moon', 'curve-plate', 'foot-cup']) {
  for (const kind of [
    'polygon3',
    'polygon4',
    'polygon5',
    'polygon6',
    'flower',
    'wave',
    'custom',
    'ellipse',
  ]) {
    for (let i = 0; i < 3; i++) {
      const m = createModel(id);
      setPattern(m, kind);
      const s = m.section;
      if (['flower', 'wave'].includes(kind)) {
        edit(m, 'count', [5, 8, 12][i]);
        s.bulge = [0.12, 0.19, 0.26][i];
        s.dip = [0.06, 0.11, 0.17][i];
        s.sharp = [0.32, 0.72, 0.92][i];
      }
      s.round = [0.03, 0.4, 0.16][i];
      s.aspect = [1, 1.15, 0.82][i];
      s.rotation = [0, 32, 67][i];
      s.twist = [0, 36, 105][i];
      s.mode = ['all', 'rise', 'band'][i];
      s.scaleY = [1, 0.87, 1.07][i];
      if (kind === 'custom') {
        s.symmetry = false;
        s.points.forEach((p) => (p.radius = 0.75 + random() * 0.5));
      }
      if (m.footH) m.footD = Math.min(m.footD, footLimit(m));
      tests.push([id + '-' + kind + '-' + i, m]);
    }
  }
}
console.log('cases', tests.length);
const results = [];
for (const [id, m] of tests) {
  const sample = { id };
  try {
    checkProject(m);
    const time = performance.now(),
      view = buildMesh(m),
      t = performance.now();
    const output = buildMesh(m, 'standard'),
      st = performance.now();
    const report = exportSTL(output);
    const dims = bounds(view),
      stl = bounds(output);
    Object.assign(sample, {
      valid: report.ok,
      vms: Math.round(t - time),
      sms: Math.round(st - t),
      duration: Math.round(performance.now() - st),
      dx: Math.abs(dims.width - stl.width),
      dy: Math.abs(dims.depth - stl.depth),
      ratio: report.minSampledWall / m.wall,
      message: report.errors[0],
    });
  } catch (e) {
    sample.error = e.message;
  }
  results.push(sample);
}

const failures = results.filter(
  (sample) => !sample.valid || sample.dx > 0.03 || sample.dy > 0.03 || !(sample.ratio >= 0.93)
);
console.log({
  cases: tests.length,
  failures,
  maxWidthError: Math.max(...results.map((a) => a.dx)),
  maxDepthError: Math.max(...results.map((a) => a.dy)),
  minSampledRatio: Math.min(...results.map((a) => a.ratio)),
});
assert.equal(tests.length, 144);
assert.deepEqual(failures, []);
