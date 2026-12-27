import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel, presets, radialPoints } from '../studio/presets.js';
import {
  radiusAt,
  sectionAngle,
  sectionInfluence,
  sectionRadius,
  buildMesh,
  footLimit,
} from '../studio/geometry.js';
import { bounds } from '../studio/project.js';
import { validateMesh } from '../studio/print.js';

const near = (actual, expected, tolerance = 1e-5) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} vs ${expected}`);

test('The profile interpolates every control and never overshoots adjacent radii', () => {
  for (const { id } of presets) {
    const { profile } = createModel(id);
    for (const type of ['smooth', 'sharp', 'corner']) {
      profile.forEach((p, i) => Object.assign(p, { type, curve: i % 2 }));
      for (let j = 1; j < profile.length; ++j) {
        const a = profile[j - 1],
          b = profile[j];
        near(radiusAt(profile, a.z), a.r);
        near(radiusAt(profile, b.z), b.r);
        let previous = a.r;
        for (let i = 1; i <= 80; ++i) {
          const r = radiusAt(profile, a.z + ((b.z - a.z) * i) / 80);
          assert.ok(r >= Math.min(a.r, b.r) - 1e-8 && r <= Math.max(a.r, b.r) + 1e-8);
          assert.ok((r - previous) * (b.r - a.r) >= -1e-8);
          previous = r;
        }
      }
    }
  }
});

test('Handles change curvature at a local maximum without displacing that maximum', () => {
  const { profile } = createModel('moon');
  const point = profile.find((p) => p.r === Math.max(...profile.map((v) => v.r)));
  const value = (type, curve) => {
    Object.assign(point, { type, curve });
    near(radiusAt(profile, point.z), point.r);
    return radiusAt(profile, point.z - 4);
  };
  assert.ok(value('smooth', 1) > value('smooth', 0));
  assert.ok(value('smooth', 1) > value('corner', 1));
  assert.ok(value('corner', 1) > value('sharp', 1));
});

test('Height modes are normalized to the selected range', () => {
  const s = { from: 0.25, to: 0.75 };
  const at = (mode) => [0, 0.25, 0.5, 0.75, 1].map((t) => sectionInfluence({ ...s, mode }, t));
  assert.deepEqual(at('all'), [1, 1, 1, 1, 1]);
  assert.deepEqual(at('rise'), [0, 0, 0.5, 1, 1]);
  assert.deepEqual(at('fall'), [1, 1, 0.5, 0, 0]);
  assert.deepEqual(at('band'), [0, 0, 1, 0, 0]);
});

test('Six petals can have 17 independently positioned controls, rotated and twisted', () => {
  const { section: s } = createModel('plate');
  Object.assign(s, {
    kind: 'flower',
    points: radialPoints(17),
    symmetry: false,
    rotation: 33,
    twist: -120,
    mode: 'rise',
    count: 6,
  });
  for (let k = 0; k < 6; ++k) {
    const tip = sectionAngle(s, 60 * k, 1),
      trough = sectionAngle(s, 60 * k + 30, 1);
    near(sectionRadius(s, tip, 1), 1 + s.bulge);
    near(sectionRadius(s, trough, 1), 1 - s.dip);
    near(sectionRadius(s, tip, 0), 1);
  }
  s.scaleY = 1.8;
  s.points[0].angle = 3;
  for (const point of s.points) {
    const a = sectionAngle(s, point.angle, 0.67);
    const r = (radius) => {
      point.radius = radius;
      return sectionRadius(s, a, 0.67);
    };
    const low = r(0.55),
      high = r(1.45);
    assert.ok(low < high);
    near(r(1), (low + high) / 2);
    near(sectionRadius(s, a, 0.67), sectionRadius(s, a + 360, 0.67));
  }
});

test('Rotation and aspect do not truncate sharp tips when switching print resolutions', () => {
  const m = createModel('plate');
  Object.assign(m.section, { kind: 'flower', count: 12, sharp: 1, bulge: 0.35, rotation: 4, scaleY: 2.7 });
  const before = structuredClone(m);
  const diameter = 2 * m.profile.at(-1).r * 1.35 * Math.cos((4 * Math.PI) / 180);
  for (const q of ['draft', 'preview', 'standard', 'fine']) {
    const size = bounds(buildMesh(m, q));
    near(size.width, diameter, 0.001);
    near(size.depth, diameter * 2.7, 0.001);
  }
  assert.deepEqual(m, before);
});

test('Wall thickness is normal to a sloping cone, not a horizontal radial difference', () => {
  const m = createModel('plate');
  const slope = 1.8;
  for (const p of m.profile) p.r = 35 + slope * p.z;
  const { ringSize: n, positions: p, innerStart, levels, floorIndex } = buildMesh(m);
  const expected = m.wall * Math.hypot(slope, 1 / Math.cos(Math.PI / n));
  for (let j = floorIndex; j < levels.length; ++j) {
    const outside = p[j * n * 3],
      inside = p[(innerStart + (j - floorIndex) * n) * 3];
    near(outside - inside, expected);
  }
});

test('A sharp square loses sqrt(2) times the wall thickness at a corner', () => {
  const m = createModel('cup');
  for (const p of m.profile) p.r = 40;
  Object.assign(m.section, { kind: 'polygon', count: 4, round: 0, rotation: 13 });
  const { ringSize: n, positions: p, innerStart } = buildMesh(m);
  let max = 0;
  for (let j = innerStart; j < innerStart + n; ++j) max = Math.max(max, Math.hypot(p[j * 3], p[j * 3 + 1]));
  near(max, 40 - Math.SQRT2 * m.wall);
});

test('Foot, base, cavity and mouth occupy distinct heights in one solid', () => {
  const m = createModel('foot-cup');
  const mesh = buildMesh(m);
  const { positions: p, levels, floorIndex } = mesh;
  near(Math.min(...p.filter((_, i) => i % 3 === 2)), 0);
  near(levels[0], m.footH);
  near(levels[floorIndex], m.footH + m.floor);
  near(levels.at(-1), m.footH + m.profile.at(-1).z);
  assert.ok(validateMesh(mesh).ok);
  m.footD = footLimit(m) + 1;
  assert.throws(() => buildMesh(m), /굽/);
});

test('Crossed controls, blocked cavities and non-finite dimensions stop generation', () => {
  const m = createModel('cup');
  assert.throws(() => buildMesh({ ...m, wall: NaN }), /벽/);
  assert.throws(() => buildMesh({ ...m, wall: 38 }), /막힙니다/);
  assert.throws(() => buildMesh({ ...m, floor: 120 }), /바닥/);
  m.section.points[1].angle = 0;
  assert.throws(() => buildMesh(m), /수평/);
  m.profile[2].z = 0;
  assert.throws(() => buildMesh(m), /수직/);
});

test('200 deterministic drafts remain closed through twists, lobes and asymmetric edits', () => {
  let seed = 412;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 200; ++i) {
    const m = createModel(presets[i % presets.length].id);
    m.footH = 0;
    Object.assign(m.section, {
      kind: ['ellipse', 'polygon', 'flower', 'wave'][i % 4],
      mode: ['all', 'rise', 'fall', 'band'][Math.floor(i / 4) % 4],
      rotation: random() * 360 - 180,
      twist: random() * 360 - 180,
      round: random(),
      sharp: random(),
      bulge: 0.03 + random() * 0.3,
      dip: random() * 0.3,
      scaleY: 0.5 + random() * 3,
      count: Math.floor(random() * 13 + 3),
      symmetry: false,
    });
    const points = m.section.points;
    points[Math.floor(random() * points.length)].radius = 0.6 + random() * 0.8;
    const report = validateMesh(buildMesh(m, 'draft'));
    assert.ok(report.ok, `sample ${i}: ${report.errors.join(', ')}`);
  }
});
