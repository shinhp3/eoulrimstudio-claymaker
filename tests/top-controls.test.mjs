import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel } from '../studio/presets.js';
import { edit, dragTopPoint, setPattern } from '../studio/edit.js';
import { checkProject, copy, moveRadial, bounds } from '../studio/project.js';
import { sectionAngle, sectionRadius, radialPosition } from '../studio/geo-curves.js';
import { groupSize } from '../studio/radial-controls.js';
import { slicePoints } from '../studio/slice-edit.js';
import { buildMesh } from '../studio/geometry.js';
import { panel } from '../studio/panels.js';
import { changesFor } from '../studio/changes.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b);

test('Plain rings support every handle count, including four opposing points, with symmetry enabled', () => {
  for (const kind of ['circle', 'ellipse']) {
    const m = createModel('cup');
    setPattern(m, kind);
    for (let n = 3; n <= 64; n++) {
      edit(m, 'points', n);
      assert.equal(checkProject(m).section.points.length, n);
      const group = groupSize(m.section);
      assert.ok(Number.isInteger(group));
      moveRadial(m.section, n - 1, 1.05);
      checkProject(m);
    }
    edit(m, 'points', 4);
    moveRadial(m.section, 1, 1.2);
    moveRadial(m.section, 0, 0.87);
    assert.deepEqual(
      m.section.points.map((p) => p.radius),
      [0.87, 1.2, 0.87, 1.2]
    );
  }
});

test('The top panel has one polygon choice and the point controls precede aspect', () => {
  const m = createModel('cup');
  setPattern(m, 'polygon');
  assert.equal(m.section.count, 4);
  for (const sides of [3, 4, 5, 6, 8, 12, 16]) {
    edit(m, 'count', sides);
    const html = panel(checkProject(m), null, { tool: 'section', top: 0, slice: 1 });
    assert.equal((html.match(/data-act="kind:polygon/g) || []).length, 1);
    assert.match(html, /data-act="kind:polygon"[^>]*aria-pressed="true"/);
    assert.doesNotMatch(html, /삼각형|사각형|오각형|육각형/);
    assert.ok(html.indexOf('num-points') < html.indexOf('num-aspect'));
    assert.ok(html.indexOf('점 설정') < html.indexOf('num-aspect'));
    assert.ok(html.includes('변 개수'));
    assert.match(html, /aria-label="변 개수 늘리기"/);
    const countChange = changesFor(m, bounds(buildMesh(m))).rows.find((r) => r.key === 'count');
    assert.equal(countChange?.old, sides === 4 ? undefined : '4개');
    assert.equal(m.section.count, sides);
  }
});

test('Dragging the first ray across zero keeps indices, the opposite pair and a continuous contour', () => {
  const m = createModel('cup');
  edit(m, 'points', 4);
  dragTopPoint(m, 0, { angle: 337, distance: 42 }, 1, 0);
  const s = checkProject(m).section;
  near(s.points[0].angle, -23);
  near(s.points[2].angle, 157);
  near(sectionRadius(s, -23, 1) * 38, 42);
  near(sectionRadius(s, 337, 1) * 38, 42);
  near(sectionRadius(s, 157, 1) * 38, 42);
  near(sectionRadius(s, 90, 1) * 38, 38);
  near(sectionRadius(s, -1e-6, 1), sectionRadius(s, 360 + 1e-6, 1));
  const report = changesFor(m, bounds(buildMesh(m)));
  assert.equal(report.rows.filter((row) => row.key === 'angle').length, 1);
  edit(m, 'symmetry', false);
  const saved = copy(m.section.points);
  dragTopPoint(m, 2, { angle: 194, distance: 36 }, 1, 0);
  assert.deepEqual(
    m.section.points.filter((p, i) => i !== 2),
    saved.filter((p, i) => i !== 2)
  );
  edit(m, 'symmetry', true, { top: 2 });
  near(checkProject(m).section.points[0].angle, 14);
  near(radialPosition(m, 2, 1).value, 36);
});

test('Re-linking preserves the angle of the other axis and accepts an unturned selection', () => {
  const m = createModel('cup');
  edit(m, 'points', 4);
  dragTopPoint(m, 0, { angle: -18, distance: 42 }, 1, 0);
  dragTopPoint(m, 1, { angle: 100, distance: 35 }, 1, 0);
  const before = copy(m.section.points);
  edit(m, 'symmetry', false);
  edit(m, 'symmetry', true, { top: 3 });
  assert.deepEqual(checkProject(m).section.points, before);
  edit(m, 'symmetry', false);
  dragTopPoint(m, 3, { angle: 270, distance: 37 }, 1, 0);
  edit(m, 'symmetry', true, { top: 3 });
  assert.deepEqual(
    checkProject(m).section.points.map((p) => p.angle),
    [-18, 90, 162, 270]
  );
});

test('A diagonal move respects the physical pointer with rotation, depth, twist and partial influence', () => {
  for (const reach of [0, 0.2]) {
    const m = createModel('cup');
    setPattern(m, 'flower');
    const s = m.section;
    Object.assign(s, {
      rotation: 39,
      scaleY: 1.37,
      twist: -78,
      aspect: 0.89,
      mode: 'rise',
      to: 0.8,
      from: 0.2,
    });
    const before = copy(m);
    const t = 0.58;
    const ray = sectionAngle(s, -8, t);
    const radius = 38 * sectionRadius(s, ray, t) * 1.07;
    dragTopPoint(m, 0, { angle: ray, distance: radius }, t, reach);
    const controls = reach ? slicePoints(s, t) : s.points;
    near(controls[0].angle, -8);
    near(controls[2].angle, 52);
    near(radialPosition(m, 0, t, !!reach).value, radius);
    near(sectionRadius(s, ray, t) * 38, radius);
    assert.deepEqual(checkProject(copy(m)), m);
    if (reach) {
      assert.deepEqual(s.points, before.section.points);
      for (const h of [0, 0.25, 0.37, 0.79, 1])
        for (let i = 0; i < 360; i += 5) near(sectionRadius(s, i, h), sectionRadius(before.section, i, h));
      edit(m, 'radialMM', radius - 1, { top: 0, slice: t, reach });
      near(slicePoints(s, t)[0].angle, -8);
      near(radialPosition(m, 0, t, true).value, radius - 1);
      edit(m, 'angle', -4, { top: 0, slice: t, reach });
      near(slicePoints(s, t)[0].angle, -4);
    }
    buildMesh(checkProject(m));
  }
});

test('Neighbour limits prevent crossings during whole and overlapping local edits', () => {
  const m = createModel('cup');
  edit(m, 'symmetry', false);
  dragTopPoint(m, 0, { angle: 70, distance: 39 }, 1, 0);
  near(m.section.points[0].angle, 29);
  dragTopPoint(m, 0, { angle: 0, distance: 38 }, 1, 0);
  dragTopPoint(m, 0, { angle: 60, distance: 44 }, 0.5, 0.2);
  dragTopPoint(m, 1, { angle: 345, distance: 36 }, 0.53, 0.2);
  for (let k = 0; k < 100; k++) {
    const row = slicePoints(m.section, k / 100) ?? m.section.points;
    assert.ok(row[1].angle - row[0].angle >= 0.99999);
    assert.ok(row[0].angle + 360 - row.at(-1).angle >= 0.99999);
  }
  for (const n of [4, 5, 8, 36, 3, 12]) {
    edit(m, 'points', n);
    checkProject(m);
  }
});

test('Reject ambiguous repeated angles and damaged local shift arrays', () => {
  const m = createModel('cup');
  dragTopPoint(m, 0, { angle: 355, distance: 39 }, 0.5, 0.2);
  for (const corrupt of [
    (s) => (s.points[0].angle = -45),
    (s) => s.slices[0].offsets.pop(),
    (s) => (s.slices[0].offsets[0] = Infinity),
    (s) => (s.slices[0].offsets[1] = 3),
  ]) {
    const bad = copy(m);
    corrupt(bad.section);
    assert.throws(() => checkProject(bad));
  }
});
