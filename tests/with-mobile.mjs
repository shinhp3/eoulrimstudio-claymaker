// Add the actual files downloaded by tests/browser.mjs to a fresh test batch.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, copyFileSync, constants } from 'node:fs';
import { join } from 'node:path';
import { buildMesh } from '../studio/geometry.js';
import { checkProject } from '../studio/project.js';
import { exportSTL, shrinkScale } from '../studio/print.js';
import { measureWall } from '../studio/print-wall.js';

const [folder, browserOut] = process.argv.slice(2);
const path = join(folder, 'results.json');
const rows = JSON.parse(readFileSync(path, 'utf8'));
for (const id of ['chrome', 'webkit']) {
  if (rows.some((row) => row.id === id)) throw Error('Use a new test directory.');
  const file = join(browserOut, id + '-six-petals-master-15pct.stl');
  const model = checkProject(JSON.parse(readFileSync(join(browserOut, id + '-평접시.clay.json'), 'utf8')));
  const mesh = buildMesh(model, 'fine');
  const scale = shrinkScale(15);
  const { buffer, ...report } = exportSTL(mesh, scale);
  assert.ok(report.ok, report.errors[0]);
  // Math implementations can vary between engines. Validate the actual float32
  // coordinates against a fresh export and use the downloaded file for slicing.
  const stl = readFileSync(file),
    bytes = Buffer.from(buffer);
  assert.equal(stl.length, bytes.length);
  assert.equal(stl.readUInt32LE(80), report.triangles);
  for (let i = 84; i < stl.length; i += 50)
    for (let j = 12; j < 48; j += 4) {
      assert.ok(Math.abs(stl.readFloatLE(i + j) - bytes.readFloatLE(i + j)) < 0.0001);
    }
  const measured = measureWall({ ...mesh, positions: mesh.positions.map((x) => x * scale) }, Infinity);
  copyFileSync(file, join(folder, id + '.stl'), constants.COPYFILE_EXCL);
  rows.push({ id, scale, wall: model.wall * scale, floor: model.floor * scale, ...report, ...measured });
  if (id === 'chrome') {
    const { buffer: original, ...stats } = exportSTL(mesh);
    assert.ok(stats.ok, stats.errors[0]);
    writeFileSync(join(folder, 'actual.stl'), new Uint8Array(original), { flag: 'wx' });
    rows.push({
      id: 'actual',
      scale: 1,
      wall: model.wall,
      floor: model.floor,
      ...stats,
      ...measureWall(mesh, Infinity),
    });
  }
}
writeFileSync(path, JSON.stringify(rows, null, 2));
