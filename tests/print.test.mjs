import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMesh } from '../studio/geometry.js';
import { createModel, presets } from '../studio/presets.js';
import { validateMesh, exportSTL, binarySTL, shrinkScale } from '../studio/print.js';
import { firstCollision } from '../studio/print-spatial.js';
import { measureWall } from '../studio/print-wall.js';
import { samples } from './print-samples.mjs';

function tetrahedron() {
  return {
    positions: [0, 0, 0, 100, 0, 0, 0, 100, 0, 0, 0, 100],
    indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3],
  };
}

function cube() {
  return {
    positions: [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0, 0, 0, 2, 2, 0, 2, 2, 2, 2, 0, 2, 2],
    indices: [
      0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3,
      4, 7,
    ],
  };
}

function near(a, b, tolerance = 1e-4) {
  assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);
}

test('Binary STL stores mm as little-endian Float32, scales once and never changes the source', () => {
  const model = tetrahedron();
  const original = structuredClone(model);
  const scale = shrinkScale(15);
  const corrected = exportSTL(model, scale);
  assert.equal(corrected.ok, true);
  near(corrected.bounds.width, 117.64705882);
  near(corrected.volume, (100 ** 3 / 6) * scale ** 3, 0.1);
  assert.deepEqual(binarySTL(model, scale), corrected.buffer);
  assert.deepEqual(model, original);
  const normal = exportSTL(model);
  assert.equal(normal.bounds.height, 100);
  assert.equal(new DataView(normal.buffer).getFloat32(84 + 12 + 24, true), 100);
  for (const percent of [-1, 100, NaN, Infinity]) assert.throws(() => shrinkScale(percent));
  for (const factor of [0, -1, NaN, Infinity, 1e99]) assert.throws(() => binarySTL(model, factor));
});

test('Closed, consistently oriented mesh required, with finite coordinates and valid indices', () => {
  const model = tetrahedron();
  for (const positions of [[], [0, 1], [...model.positions, NaN, 0, 0]]) {
    assert.equal(validateMesh({ ...model, positions }).ok, false);
  }
  const indices = model.indices;
  for (const invalid of [
    [20, ...indices.slice(1)],
    [-1, ...indices.slice(1)],
    [1.5, ...indices.slice(1)],
    [2, 0, ...indices.slice(2)],
    indices.slice(3),
    indices.toReversed(),
    [...indices, 0, 2, 3],
  ]) {
    const result = exportSTL({ ...model, indices: invalid });
    assert.equal(result.ok, false);
    assert.equal(result.buffer, null);
  }
  const opened = cube();
  opened.indices.splice(0, 3);
  assert.match(validateMesh(opened).errors[0], /닫히지/);
  const separate = tetrahedron();
  separate.positions.push(...model.positions.map((x) => x + 300));
  separate.indices.push(...indices.map((i) => i + 4));
  assert.match(validateMesh(separate).errors[0], /분리/);
  const pinched = tetrahedron();
  pinched.positions.push(...model.positions.slice(3).map((x) => -x));
  pinched.indices.push(...indices.toReversed().map((i) => (i === 0 ? 0 : i + 3)));
  assert.match(validateMesh(pinched).errors[0], /갈라/);
});

test('Only exact welds, zero-area and same-winding duplicate triangles can be cleaned', () => {
  const mesh = tetrahedron();
  mesh.positions.push(-0, 0, 0);
  mesh.indices.push(1, 4, 2, 0, 1, 4);
  assert.equal(validateMesh(mesh).ok, false);
  const result = exportSTL(mesh);
  assert.equal(result.weldedVertices, 1);
  assert.equal(result.removedFaces, 2);
  assert.deepEqual(result.buffer, binarySTL(tetrahedron()));
  mesh.indices.push(4, 1, 2);
  assert.equal(exportSTL(mesh).ok, false);
});

test('Reject a closed, positively wound shell with faces touching or piercing its floor', () => {
  const good = cube();
  assert.equal(validateMesh(good).volume, 8);
  for (const z of [0, -0.5]) {
    const folded = cube();
    folded.positions.splice(18, 3, 1.4, 1.1, z);
    assert.match(validateMesh(folded).errors[0], /교차/);
    assert.throws(() => binarySTL(folded), /교차/);
  }
});

test('Coplanar crossings with no contained vertices, and folds along a shared edge', () => {
  const points = [-3, -1, 0, 3, -1, 0, 0, 2, 0, -3, 1, 0, 3, 1, 0, 0, -2, 0];
  assert.ok(firstCollision(points, [0, 1, 2, 3, 4, 5], [0, 0, 1, 0, 0, -1]));
  assert.ok(firstCollision(points, [0, 1, 2, 1, 0, 3], [0, 0, 1, 0, 0, -1]));
  assert.equal(firstCollision(points, [0, 1, 2, 1, 0, 5], [0, 0, 1, 0, 0, 1]), null);
});

test('All 16 fine presets preserve the dimensions and validate without repair', () => {
  for (const { id } of presets) {
    const m = createModel(id);
    const fine = exportSTL(buildMesh(m, 'fine'));
    const ref = validateMesh(buildMesh(m, 'preview'));
    assert.ok(fine.ok, id + ' ' + fine.errors.join(' '));
    assert.equal(fine.removedFaces + fine.weldedVertices, 0);
    for (const k of ['width', 'depth', 'height']) near(fine.bounds[k], ref.bounds[k], 0.02);
  }
});
test('All 16 standard presets pass strict raw mesh validation with no repairs', () => {
  for (const p of presets) {
    const mesh = buildMesh(createModel(p.id), 'standard');
    const report = validateMesh(mesh);
    assert.ok(report.ok, p.id + ' ' + report.errors.join(', '));
    assert.equal(report.vertices, mesh.positions.length / 3);
    assert.equal(report.triangles, mesh.indices.length / 3);
    assert.equal(report.vertices - report.triangles / 2, 2);
  }
});

// Re-read every facet independently from the binary stream. Check the
// encoded triangle count, byte offsets, winding, normals and source vertices.
function verifySTL({ buffer, triangles }, mesh, scale) {
  assert.equal(buffer.byteLength, 84 + triangles * 50);
  const view = new DataView(buffer);
  assert.equal(view.getUint32(80, true), triangles);
  const f = new Float64Array(12);
  for (let j = 0; j < triangles; j++) {
    const offset = 84 + 50 * j;
    for (let i = 0; i < 12; i++) f[i] = view.getFloat32(offset + i * 4, true);
    for (let i = 0; i < 9; i++) {
      const source = mesh.positions[3 * mesh.indices[j * 3 + Math.floor(i / 3)] + (i % 3)];
      if (f[3 + i] !== Math.fround(source * scale)) assert.fail('vertex differs');
    }
    const ax = f[6] - f[3],
      ay = f[7] - f[4],
      az = f[8] - f[5];
    const bx = f[9] - f[3],
      by = f[10] - f[4],
      bz = f[11] - f[5];
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    const dot = (nx * f[0] + ny * f[1] + nz * f[2]) / Math.hypot(nx, ny, nz);
    if (!(Math.abs(dot - 1) < 1e-6 && Math.abs(Math.hypot(f[0], f[1], f[2]) - 1) < 1e-6)) {
      assert.fail('invalid normal');
    }
    if (view.getUint16(offset + 48, true) !== 0) assert.fail('nonzero byte count');
  }
}

for (const [id, model, scale = 1] of samples()) {
  test('Standard STL round-trip, floor and sampled wall thickness — ' + id, () => {
    const mesh = buildMesh(model, 'standard');
    const stats = exportSTL(mesh, scale);
    assert.ok(stats.ok, stats.errors.join(', '));
    assert.equal(stats.removedFaces, 0);
    assert.equal(stats.weldedVertices, 0);
    near(stats.bounds.height, (model.profile.at(-1).z + model.footH) * scale);
    near(mesh.positions[mesh.innerStart * 3 + 2] * scale, (model.floor + model.footH) * scale);
    const wall = measureWall({ ...mesh, positions: mesh.positions.map((v) => v * scale) }, Infinity);
    assert.ok(wall.samples > 10000);
    assert.ok(wall.minSampledWall >= model.wall * scale * 0.94, wall.minSampledWall);
    assert.ok(wall.maxSampledWall <= model.wall * scale * 1.08, wall.maxSampledWall);
    verifySTL(stats, mesh, scale);
  });
}
