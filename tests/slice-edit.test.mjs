import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel } from '../studio/presets.js';
import { sectionAngle, sectionRadius, radialMetric, radialPosition } from '../studio/geo-curves.js';
import { buildMesh } from '../studio/geometry.js';
import { frontOutline } from '../studio/front-profile.js';
import { moveRadial, checkProject, copy, History, bounds } from '../studio/project.js';
import { changePreset, edit, setPattern } from '../studio/edit.js';
import { removeSlice, sliceAt, slicePoints } from '../studio/slice-edit.js';
import { changesFor } from '../studio/changes.js';
import { rangeLabel } from '../studio/panels.js';

const near = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' vs ' + expected);

test('The selected ring receives the full pull and fades smoothly to an unchanged body', () => {
  const cup = createModel('cup');
  const old = copy(cup);
  moveRadial(cup.section, 0, 1.2, 0.5, 0.2);
  const r = (t) => sectionRadius(cup.section, 0, t);
  for (const [t, rad] of [
    [0, 1],
    [0.3, 1],
    [0.4, 1.1],
    [0.5, 1.2],
    [0.6, 1.1],
    [0.7, 1],
    [1, 1],
  ])
    near(r(t), rad);
  for (const t of [0.3, 0.5, 0.7]) near((r(t + 1e-6) - r(t)) / 1e-6, 0, 0.0001);
  assert.deepEqual(cup.profile, old.profile);
  assert.deepEqual(cup.section.points, old.section.points);
  assert.equal(rangeLabel(0.5, 0.2), '30% ~ 70%');
  for (const quality of ['draft', 'preview', 'standard', 'fine']) {
    const mesh = buildMesh(cup, quality);
    const edge = frontOutline(mesh, true);
    for (const [t, x] of [
      [0, 34],
      [0.3, 38],
      [0.5, 45.6],
      [0.7, 38],
      [1, 38],
    ])
      near(edge.at(t * 95), x, 0.001);
    assert.ok(Math.abs(bounds(mesh).width - 91.2) < 0.001);
  }
});

test('Overlapping edits interpolate each touched height exactly and remain bounded and local', () => {
  const { section: s } = createModel('cup');
  s.symmetry = false;
  moveRadial(s, 0, 1.25, 0.5, 0.35);
  const old = copy(s);
  moveRadial(s, 0, 0.87, 0.55, 0.1);
  moveRadial(s, 4, 1.18, 0.54, 0.2);
  near(sectionRadius(s, 0, 0.5), 1.25);
  near(sectionRadius(s, 0, 0.55), 0.87);
  near(sectionRadius(s, 120, 0.54), 1.18);
  for (let i = 0; i <= 1000; i++) {
    const t = i / 1000;
    const x = sectionRadius(s, 0, t);
    assert.ok(x >= 0.87 - 1e-8 && x <= 1.25 + 1e-8);
    if (t <= 0.45 || t >= 0.65) near(x, sectionRadius(old, 0, t));
    near(sectionRadius(s, 180, t), 1);
  }
  removeSlice(s, 0.54);
  removeSlice(s, 0.55);
  assert.deepEqual(s, old);
  moveRadial(s, 0, 1, 0.5, 0.35);
  assert.ok(!s.slices);
});

test('Numeric entry and dragging share the radius after twist, pattern masking and depth scaling', () => {
  const m = createModel('foot-cup');
  setPattern(m, 'flower');
  Object.assign(m.section, {
    symmetry: false,
    rotation: -31,
    twist: 79,
    aspect: 0.76,
    scaleY: 1.13,
    mode: 'rise',
    from: 0.3,
    to: 0.84,
  });
  const point = m.section.points[2];
  point.angle += 4;
  point.radius = 1.08;
  for (const t of [0.15, 0.58, 0.95]) {
    const angle = sectionAngle(m.section, point.angle, t);
    const target = radialPosition(m, 2, t, true).value + 2;
    edit(m, 'radialMM', target, { slice: t, reach: 0.2, top: 2 });
    near(radialPosition(m, 2, t, true).value, target);
    near(radialPosition(m, 2, t).value, target);
    const gain = radialMetric(m, angle, t, true).gain;
    near(gain * slicePoints(m.section, t)[2].radius, target);
  }
  assert.equal(point.radius, 1.08);
  const g = buildMesh(checkProject(m));
  for (const t of [0.15, 0.58, 0.95]) assert.ok(g.levels.some((z) => Math.abs(z - (9 + 56 * t)) < 0.0001));
});

test('Rim and bottom pulls are one-sided without shifting the chosen centre', () => {
  const { section: s } = createModel('cup');
  moveRadial(s, 0, 1.15, 1, 0.1);
  moveRadial(s, 0, 0.9, 0, 0.2);
  near(sectionRadius(s, 0, 0), 0.9);
  near(sectionRadius(s, 0, 0.2), 1);
  near(sectionRadius(s, 0, 0.9), 1);
  near(sectionRadius(s, 0, 1), 1.15);
  assert.equal(rangeLabel(1, 0.1), '90% ~ 100%');
  assert.equal(rangeLabel(0, 0.2), '0% ~ 20%');
  assert.equal(rangeLabel(0.35, 0), '전체 높이');
});

test('Whole-body pulls preserve the separate local layer and its exact physical measurement', () => {
  const m = createModel('cup');
  moveRadial(m.section, 0, 1.15, 0.5, 0.2);
  const saved = copy(m.section.slices);
  edit(m, 'radialMM', 38 * 1.15 * 0.8, { slice: 0.5, top: 0, reach: 0 });
  near(sectionRadius(m.section, 0, 0.5), 1.15 * 0.8);
  near(sectionRadius(m.section, 0, 0), 0.8);
  near(sectionRadius(m.section, 0, 1), 0.8);
  assert.deepEqual(m.section.slices, saved);
});

test('Ordered height edits survive preset changes, history and a project file without shared arrays', () => {
  const m = createModel('cup');
  moveRadial(m.section, 2, 1.13, 0.72, 0.1);
  moveRadial(m.section, 3, 0.92, 0.32, 0.2);
  const saved = checkProject(copy(m));
  assert.deepEqual(saved, m);
  const plate = changePreset(saved, 'plate');
  assert.deepEqual(plate.section, m.section);
  const h = new History();
  h.record(m, plate);
  assert.deepEqual(h.step(plate), m);
  assert.deepEqual(h.step(m, true), plate);
  const rows = changesFor(plate, bounds(buildMesh(plate))).rows;
  assert.deepEqual(
    rows.filter((row) => row.key === 'local').map((row) => row.at),
    [0.32, 0.72]
  );
  moveRadial(plate.section, 3, 0.88, 0.32, 0.2);
  assert.deepEqual(saved, m);
  assert.equal(sliceAt(plate.section, 0.32).radii[3], 0.88);
});

test('Symmetry follows the current slice and survives a change in petal or handle count', () => {
  const m = createModel('cup');
  const s = m.section;
  s.symmetry = false;
  moveRadial(s, 3, 0.95, 0.2, 0.1);
  moveRadial(s, 7, 1.16, 0.7, 0.2);
  const previous = copy(sliceAt(s, 0.2));
  edit(m, 'symmetry', true, { slice: 0.7, reach: 0.2, top: 7 });
  assert.deepEqual(sliceAt(s, 0.2), previous);
  assert.ok(sliceAt(s, 0.7).radii.every((v, i) => v === (i % 2 ? 1.16 : null)));
  setPattern(m, 'flower');
  edit(m, 'count', 8);
  assert.equal(s.points.length, 16);
  assert.ok(sliceAt(s, 0.7).radii.every((v, i) => v === (i % 2 ? 1.16 : null)));
  edit(m, 'points', 8);
  assert.ok(sliceAt(s, 0.7).radii.every((v) => v === 1.16));
  assert.ok(checkProject(m).section.slices.length === 2);
});

test('Validate slice files and omit transient fields without changing projects that have no slices', () => {
  const m = createModel('cup');
  assert.deepEqual(checkProject(m), m);
  moveRadial(m.section, 0, 1.12, 0.48, 0.2);
  for (const invalidate of [
    (a) => (a[0].at = Infinity),
    (a) => (a[0].at = -1),
    (a) => (a[0].reach = 0),
    (a) => a[0].radii.pop(),
    (a) => (a[0].radii[1] = NaN),
    (a) => (a[0].radii[2] = 2),
    (a) => a[0].radii.fill(null),
    (a) => a.push(a[0]),
    (a) => a.push(...Array(25).fill(a[0])),
  ]) {
    const b = copy(m);
    invalidate(b.section.slices);
    assert.throws(() => checkProject(b));
    assert.throws(() => buildMesh(b));
  }
  const source = copy(m);
  source.section.slices[0].unknown = true;
  assert.deepEqual(checkProject(source), m);
});
