import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMesh, radiusAt } from '../studio/geometry.js';
import { createModel, presets } from '../studio/presets.js';
import {
  bounds,
  copy,
  checkProject,
  movePoint,
  insertPoint,
  removePoint,
  moveRadial,
  History,
} from '../studio/project.js';
import { edit, setPattern } from '../studio/edit.js';
import { radialPosition } from '../studio/geo-curves.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);
test('Actual radial input in mm inverts rotation, Y scale, falloff and twist', () => {
  const m = createModel('rice');
  Object.assign(m.section, {
    mode: 'rise',
    rotation: 17,
    twist: 40,
    scaleY: 0.87,
    aspect: 1.16,
    kind: 'flower',
  });
  const pos = () => radialPosition(m, 3, 0.55);
  const target = pos().value + 3.4;
  edit(m, 'radialMM', target, { slice: 0.55, top: 3 });
  close(pos().value, target);
  assert.throws(() => edit(m, 'radialMM', target, { slice: 0, top: 3 }));
});
test('All 16 recipes survive checked JSON round trips and have independent state', () => {
  for (const { id } of presets) {
    const a = createModel(id),
      b = checkProject(copy(a));
    assert.deepEqual(a, b);
    b.section.points[0].radius = 1.4;
    b.profile[0].r = 12.5;
    assert.deepEqual(createModel(id), a);
  }
});
test('Vertical edits, locks and topology changes respect adjacent knots', () => {
  const m = createModel('plate');
  const p = m.profile[2],
    s = copy(m.section);
  movePoint(m, 2, { r: 75, z: 6 });
  assert.deepEqual([p.r, p.z], [75, 6]);
  for (const [lock, r, z] of [
    ['r', 75, 7],
    ['z', 77, 7],
    ['both', 77, 7],
  ]) {
    p.lock = lock;
    movePoint(m, 2, { r: 77, z: lock === 'r' ? 7 : 8 });
    assert.deepEqual([p.r, p.z], [r, z]);
  }
  assert.throws(() => removePoint(m, 2));
  p.lock = 'none';
  movePoint(m, 2, { z: 500 });
  close(p.z, 9.8);
  const before = copy(m);
  const i = insertPoint(m, 0, radiusAt);
  close(m.profile[i].r, radiusAt(before.profile, m.profile[i].z));
  checkProject(m);
  removePoint(m, i);
  assert.deepEqual(m, before);
  assert.deepEqual(m.section, s);
});
test('Lower and upper handles can be shortened independently', () => {
  const m = createModel('moon'),
    a = m.profile[4],
    r = (z) => radiusAt(m.profile, z);
  const left = r(a.z - 10),
    right = r(a.z + 10);
  edit(m, 'below', 20, { front: 4 });
  assert.notEqual(r(a.z - 10), left);
  assert.equal(r(a.z + 10), right);
  edit(m, 'above', 30, { front: 4 });
  assert.notEqual(r(a.z + 10), right);
  assert.equal(r(a.z), a.r);
});
test('Five petals, independent radial sample counts and asymmetry survive height edits', () => {
  const m = createModel('cup'),
    s = m.section;
  setPattern(m, 'flower');
  edit(m, 'count', 5);
  edit(m, 'points', 20);
  assert.equal(s.points.length, 20);
  moveRadial(s, 3, 1.12);
  assert.equal(s.points.filter((p) => p.radius === 1.12).length, 5);
  edit(m, 'symmetry', false);
  edit(m, 'points', 17);
  moveRadial(s, 1, 1.43);
  assert.equal(s.points.filter((p) => p.radius === 1.43).length, 1);
  s.mode = 'rise';
  edit(m, 'from', 25);
  edit(m, 'twist', 40);
  const saved = copy(s);
  edit(m, 'height', 110);
  movePoint(m, 2, { z: 9, r: 37 });
  assert.deepEqual(s, saved);
  const stats = bounds(buildMesh(checkProject(m)));
  close(stats.height, 110);
  edit(m, 'symmetry', true);
  checkProject(m);
  assert.equal(s.points.length % s.count, 0);
});
test('Nominal diameters, world dimensions, foot and cavity are synchronized', () => {
  const m = createModel('foot-cup');
  edit(m, 'height', 110);
  edit(m, 'inside', 94);
  edit(m, 'base', 51);
  edit(m, 'mouth', 82);
  close(m.floor, 7);
  close(m.profile[0].r, 25.5);
  close(m.profile.at(-1).r, 41);
  setPattern(m, 'flower');
  const size = () => bounds(buildMesh(m));
  edit(m, 'width', 120, {}, size());
  edit(m, 'depth', 102, {}, size());
  const d = size();
  close(d.width, 120);
  close(d.depth, 102);
  close(d.height, 110);
});
test('Single history item per gesture, redo invalidation and 80-state cap', () => {
  const h = new History(),
    a = createModel(),
    b = copy(a);
  for (let i = 0; i < 20; i++) movePoint(b, 2, { r: 62 + i / 10 });
  h.record(a, b);
  assert.equal(h.past.length, 1);
  assert.deepEqual(h.step(b), a);
  assert.deepEqual(h.step(a, true), b);
  h.step(b);
  h.record(a, createModel('cup'));
  assert.equal(h.future.length, 0);
  for (let i = 0; i < 100; i++) h.record(a, b);
  assert.equal(h.past.length, 80);
});
test('Reject malformed, non-finite or dangerously large projects before tessellation', () => {
  for (const change of [
    (m) => {
      delete m.preset;
    },
    (m) => {
      m.section.points[7].radius = 1.3;
    },
    (m) => {
      m.section.points[7].angle += 2;
    },
    (m) => {
      m.section.points = [];
    },
    (m) => {
      m.profile[3].z = NaN;
    },
    (m) => {
      m.wall = -1;
    },
    (m) => {
      m.floor = 300;
    },
    (m) => {
      m.section.twist = Infinity;
    },
    (m) => {
      m.section.from = 1;
    },
    (m) => {
      m.version = 3;
    },
    (m) => {
      m.profile[1].above = 2000;
    },
    (m) => {
      m.profile.length = 10000;
    },
    (m) => {
      m.color = 'red" onclick="alert()';
    },
    (m) => {
      m.section.count = 99;
    },
  ]) {
    const m = createModel();
    change(m);
    assert.throws(() => checkProject(m));
  }
});
