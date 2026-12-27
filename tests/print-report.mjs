// Consolidate only a completed batch. Never copy absolute paths or G-code into the report.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
if (!process.argv[2]) throw Error('Usage: node tests/print-report.mjs batchPath');
const root = resolve(process.argv[2]);
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const load = (...parts) => JSON.parse(read(...parts));
const fixtures = load('results.json');
const tools = ['bambu', 'orca', 'prusa'];
const runs = Object.fromEntries(tools.map((key) => [key, load(key, 'summary.json')]));
const ids = fixtures.map((model) => model.id);
assert.ok(ids.length > 0);
assert.equal(new Set(ids).size, ids.length);
const versions = {};
for (const name of tools) {
  const rows = runs[name];
  assert.deepEqual(
    rows.map((row) => row.id),
    ids
  );
  versions[name] = rows[0].version;
  assert.ok(versions[name] && rows.every((row) => row.version === versions[name]));
}
let maxError = 0,
  samples = 0;
const records = fixtures.map((model, index) => {
  const { id, bounds, triangles } = model;
  assert.match(id, /^[a-z0-9-]+$/);
  assert.ok(model.ok && model.volume > 0 && model.samples > 0);
  samples += model.samples;
  const bytes = readFileSync(join(root, id + '.stl'));
  assert.equal(bytes.length, 84 + triangles * 50);
  assert.equal(bytes.readUInt32LE(80), triangles);
  const slicers = {};
  for (const name of tools) {
    const result = runs[name][index];
    const info = read(name, id, 'console.txt');
    assert.match(info, /^manifold\s*=\s*yes\s*$/m);
    assert.match(info, /^number_of_parts\s*=\s*1\s*$/m);
    assert.equal(result.triangles, triangles);
    assert.ok(result.layers > 0);
    const file = join(root, name, id, name === 'prusa' ? 'preview.gcode' : 'plate_1.gcode');
    assert.equal(statSync(file).size, result.bytes);
    assert.ok(/^G1 .*E[.\d]+/m.test(readFileSync(file, 'utf8')));
    for (const [i, axis] of ['width', 'depth', 'height'].entries()) {
      const diff = Math.abs(bounds[axis] - result.xyz[i]);
      assert.ok(diff < 0.001);
      maxError = Math.max(maxError, diff);
    }
    const warnings = Array.isArray(result.warning)
      ? result.warning
      : result.warning
        ? [result.warning]
        : [];
    slicers[name] = { xyzMm: result.xyz, layers: result.layers, gcodeBytes: result.bytes, warnings };
  }
  return {
    id,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    resolution: ['actual', 'chrome', 'webkit'].includes(id) ? 'fine' : 'standard',
    scale: model.scale,
    boundsMm: bounds,
    triangles,
    vertices: model.vertices,
    volumeMm3: model.volume,
    targetWallMm: model.wall,
    floorMm: model.floor,
    wallSampleMm: { min: model.minSampledWall, max: model.maxSampledWall, count: model.samples },
    slicers,
  };
});
const report = {
  versions,
  units: 'mm',
  layerHeight: 0.2,
  printSent: false,
  files: records.length,
  successfulSlices: tools.length * records.length,
  manifoldSinglePart: true,
  maxAxisErrorMm: maxError,
  samples,
  records,
};
if (existsSync(join(root, 'prusa-supports', 'summary.json'))) {
  const rows = load('prusa-supports', 'summary.json');
  const idsWithWarning = records.filter((r) => r.slicers.prusa.warnings.length).map((r) => r.id);
  assert.deepEqual(
    rows.map((row) => row.id),
    idsWithWarning
  );
  report.prusaSupportFollowUp = rows.map(({ id, version, layers, supportPaths, bytes, warning }) => {
    assert.equal(version, versions.prusa);
    assert.ok(layers > 0 && supportPaths > 0);
    const moves = read('prusa-supports', id, 'preview.gcode');
    assert.ok(
      moves
        .split(/^;TYPE:/gm)
        .some((section) => section.startsWith('Support material') && /^G1 [^\r\n]*E[.\d]+/m.test(section))
    );
    return { id, layers, supportSections: supportPaths, gcodeBytes: bytes, warnings: warning };
  });
}
const output = join(root, report.prusaSupportFollowUp ? 'verification-supports.json' : 'verification.json');
writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log({
  files: report.files,
  slices: report.successfulSlices,
  withSupports: report.prusaSupportFollowUp?.length,
  samples,
  maxError,
});
