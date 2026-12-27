// Optional reproducible STL fixtures for an independent slicer.
// node tests/print-samples.mjs path/to/new-output-directory
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createModel } from '../studio/presets.js';
import { buildMesh } from '../studio/geometry.js';
import { exportSTL, shrinkScale } from '../studio/print.js';
import { measureWall } from '../studio/print-wall.js';

export function samples() {
  const polygon = createModel('cup');
  Object.assign(polygon.section, { kind: 'polygon', count: 6, round: 0.15 });
  const round = createModel('plate');
  Object.assign(round.section, {
    kind: 'flower',
    count: 6,
    bulge: 0.1,
    dip: 0.07,
    round: 0.65,
    sharp: 0.1,
  });
  const sharp = createModel('plate');
  Object.assign(sharp.section, {
    kind: 'flower',
    count: 6,
    bulge: 0.14,
    dip: 0.09,
    round: 0.25,
    sharp: 0.9,
  });
  const vase = createModel('vase');
  Object.assign(vase.section, { kind: 'polygon', mode: 'rise', count: 4, twist: 40, round: 0.28 });
  const free = createModel('curve-cup');
  Object.assign(free.section, { kind: 'custom', symmetry: false });
  free.section.points[0].radius = 1.28;
  free.section.points[1].radius = 1.1;
  free.section.points[5].radius = 0.76;

  const master = createModel('plate');
  Object.assign(master.profile[2], { r: 78, z: 6.2 });
  for (const point of master.profile) point.r *= 0.84;
  master.wall = 3.2;
  Object.assign(master.section, {
    kind: 'flower',
    count: 6,
    bulge: 0.14,
    dip: 0.09,
    round: 0.4,
    sharp: 0.62,
  });
  return [
    ['cup', createModel('cup')],
    ['plate', createModel('plate')],
    ['deep-bowl', createModel('deep-bowl')],
    ['polygon', polygon],
    ['round', round],
    ['sharp', sharp],
    ['vase', vase],
    ['asymmetric', free],
    ['master-15', master, shrinkScale(15)],
    ['foot', createModel('foot-cup')],
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2]) {
  const dir = resolve(process.argv[2]);
  mkdirSync(dir, { recursive: true });
  const results = [];
  for (const [id, model, scale = 1] of samples()) {
    const mesh = buildMesh(model, 'standard');
    const { buffer, ...stats } = exportSTL(mesh, scale);
    if (!stats.ok) throw new Error(id + ' ' + stats.errors[0]);
    const measured = measureWall({ ...mesh, positions: mesh.positions.map((v) => v * scale) }, Infinity);
    const row = { id, scale, wall: model.wall * scale, floor: model.floor * scale, ...stats, ...measured };
    results.push(row);
    console.log(
      id,
      row.triangles,
      row.minSampledWall.toFixed(3),
      row.maxSampledWall.toFixed(3),
      row.bounds
    );
    writeFileSync(join(dir, id + '.stl'), new Uint8Array(buffer), { flag: 'wx' });
  }
  writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2), { flag: 'wx' });
}
