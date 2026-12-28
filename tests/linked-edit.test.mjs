import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel, presets } from '../studio/presets.js';
import {
  checkProject,
  copy,
  movePoint,
  insertPoint,
  moveRadial,
  History,
  bounds,
} from '../studio/project.js';
import { buildMesh, sectionRadius, radiusAt } from '../studio/geometry.js';
import { frontOutline, moveFrontPoint } from '../studio/front-profile.js';
import { changePreset, edit, setPattern } from '../studio/edit.js';
import { changesFor } from '../studio/changes.js';
import { drawEditor } from '../studio/view-editor.js';
import { CameraRig } from '../studio/view-camera.js';
import { panel, sliceLabel } from '../studio/panels.js';

const near = (value, expected, tolerance = 0.001) =>
  assert.ok(Math.abs(value - expected) < tolerance, value + ' vs ' + expected);
const ctx = new Proxy(
  { measureText: () => ({ width: 12 }) },
  { get: (target, key) => target[key] ?? (() => {}) }
);

function rendered(m, mesh, cut) {
  const rig = new CameraRig();
  rig.view = 'front';
  const edge = frontOutline(mesh, cut);
  const { width, height } = bounds(mesh);
  rig.frame(m, { height, radius: width / 2 }, 412, 495, false, false, false, null, edge);
  const points = drawEditor(ctx, rig, m, { view: 'front', cut, selected: 1 }, false, mesh);
  return { rig, edge, points };
}

test('Moving a top point tracks the cut, its asymmetric opposite side and the displayed input', () => {
  const m = createModel('cup');
  const original = copy(m.profile);
  m.section.symmetry = false;
  for (const k of [1, 1.24, 0.83]) {
    moveRadial(m.section, 0, k);
    const mesh = buildMesh(m);
    const { rig, edge, points } = rendered(m, mesh, true);
    near((points[3].x - rig.x) / rig.scale, 38 * k);
    near(edge.minX, -38);
    near(edge.maxX, 38 * k);
    const html = panel(m, bounds(mesh), { tool: 'profile', front: 3 }, edge);
    assert.match(html, new RegExp('id="num-r"[^>]*value="' + 38 * k + '"'));
    const report = changesFor(m, bounds(mesh), edge);
    assert.ok(report.rows.every((item) => item.tool === 'section'));
    if (k !== 1) assert.ok(report.linked.some((item) => item.key === 'r' && item.index === 3));
  }
  assert.deepEqual(m.profile, original);
});

test('The rim close-up, the normal handles and both edges follow every twisted mesh ring', () => {
  const m = createModel('plate');
  setPattern(m, 'flower');
  Object.assign(m.section, {
    rotation: 33,
    twist: 62,
    aspect: 0.88,
    scaleY: 1.19,
    symmetry: false,
    mode: 'rise',
  });
  moveRadial(m.section, 1, 1.12);
  const mesh = buildMesh(m),
    n = mesh.ringSize;
  for (const cut of [true, false]) {
    const { rig, edge, points } = rendered(m, mesh, cut);
    assert.ok(rig.detail);
    assert.equal(points.length, 2 * m.profile.length);
    for (const [i, p] of m.profile.entries()) {
      const z = p.z + m.footH;
      const row = mesh.levels.findIndex((v) => Math.abs(v - z) < 1e-6);
      assert.ok(row >= 0);
      const ring = Array.from({ length: n }, (_, j) => mesh.positions[(row * n + j) * 3]);
      const x = cut ? p.r * sectionRadius(m.section, 0, p.z / m.profile.at(-1).z) : Math.max(...ring);
      const left = cut ? -p.r * sectionRadius(m.section, 180, p.z / m.profile.at(-1).z) : Math.min(...ring);
      near(edge.left[row][0], left);
      near((points[i].x - rig.x) / rig.scale, x);
      near((points[i + m.profile.length].x - rig.detail.x) / rig.detail.scale, x);
      near((rig.y - points[i].y) / rig.scale, z);
    }
  }
});

test('Diagonal front drags invert the new height even with a foot, twist, locks and a clamped height', () => {
  for (const cut of [true, false]) {
    const m = createModel('foot-cup');
    Object.assign(m.section, { aspect: 0.83, twist: 45, rotation: 12, mode: 'rise' });
    const initial = copy(m.section);
    let mesh = buildMesh(m);
    moveFrontPoint(m, 2, { r: 36.7, z: 22 }, cut, mesh);
    mesh = buildMesh(m);
    near(frontOutline(mesh, cut).at(31), 36.7, 0.04);
    moveFrontPoint(m, 2, { r: 36.8, z: 55 }, cut, mesh);
    near(m.profile[2].z, 35.8);
    mesh = buildMesh(m);
    near(frontOutline(mesh, cut).at(m.footH + 35.8), 36.8, 0.04);
    m.profile[2].lock = 'z';
    moveFrontPoint(m, 2, { r: 37.4, z: 14 }, cut, mesh);
    near(m.profile[2].z, 35.8);
    edit(m, 'r', 37.2, { front: 2, cut }, null, mesh);
    near(frontOutline(buildMesh(m), cut).at(m.footH + 35.8), 37.2, 0.04);
    m.profile[2].lock = 'both';
    const locked = copy(m);
    moveFrontPoint(m, 2, { r: 31, z: 21 }, cut, mesh);
    assert.deepEqual(m, locked);
    assert.deepEqual(m.section, initial);
  }
});

test('Selecting any stock shape keeps the new recipe intact when there is no horizontal edit', () => {
  for (const source of presets)
    for (const target of presets) {
      assert.deepEqual(changePreset(createModel(source.id), target.id), createModel(target.id));
    }
});

test('Dimension-only changes do not replace the next recipe with a differently sized stock pattern', () => {
  const plate = createModel('curve-plate');
  for (const [key, value] of [
    ['width', 190.3],
    ['depth', 147.6],
    ['height', 21.6],
  ]) {
    edit(plate, key, value, {}, bounds(buildMesh(plate)));
  }
  assert.deepEqual(changePreset(plate, 'foot-cup'), createModel('foot-cup'));
  plate.section.symmetry = false;
  const next = changePreset(plate, 'cup');
  assert.equal(next.section.symmetry, false);
  assert.equal(next.section.kind, 'circle');
  moveRadial(plate.section, 4, 1.06);
  assert.deepEqual(changePreset(plate, 'cup').section, plate.section);
});

test('Carry asymmetric points and height rules across shapes without sharing data or compounding deformation', () => {
  const m = createModel('cup');
  m.name = '여름';
  setPattern(m, 'flower');
  Object.assign(m.section, {
    symmetry: false,
    rotation: 38,
    mode: 'band',
    twist: 21,
    from: 0.14,
    to: 0.96,
    aspect: 0.85,
  });
  moveRadial(m.section, 2, 1.08);
  m.section.points[2].angle += 2;
  const before = copy(m),
    h = new History();
  const plate = changePreset(checkProject(m), 'plate');
  assert.deepEqual(plate.profile, createModel('plate').profile);
  assert.equal(plate.name, '여름');
  assert.deepEqual(plate.section, m.section);
  assert.equal(plate.floor, 4);
  assert.equal(plate.wall, 3);
  assert.ok(buildMesh(checkProject(plate)).positions.length > 0);
  h.record(m, plate);
  assert.deepEqual(h.step(plate), m);
  assert.deepEqual(h.step(m, true), plate);
  const vase = changePreset(plate, 'vase');
  assert.deepEqual(vase.section, m.section);
  vase.section.points[2].radius = 1;
  assert.deepEqual(plate.section, m.section);
  assert.deepEqual(m, before);
});

test('Slice positions include a raised foot, while editing height remains relative to the body', () => {
  const m = createModel('foot-cup');
  assert.equal(sliceLabel(m, 0), '0% · 9 mm');
  assert.equal(sliceLabel(m, 0.5), '50% · 37 mm');
  assert.equal(sliceLabel(m, 1), '100% · 65 mm');
});

test('Linking symmetry uses the selected point as the reference and preserves the other group', () => {
  const m = createModel('cup');
  const ui = { top: 7 };
  edit(m, 'symmetry', false, ui);
  moveRadial(m.section, ui.top, 1.19);
  edit(m, 'symmetry', true, ui);
  assert.equal(ui.top, 7);
  assert.ok(checkProject(m).section.points.every((p, i) => p.radius === (i % 2 ? 1.19 : 1)));
  edit(m, 'symmetry', false, ui);
  edit(m, 'points', 17, ui);
  ui.top = 16;
  moveRadial(m.section, ui.top, 0.89);
  edit(m, 'symmetry', true, ui);
  assert.equal(checkProject(m).section.points[ui.top].radius, 0.89);
});

test('Map both axes to a new recipe and retain the same deformation through repeated switches and JSON', () => {
  const m = createModel('cup');
  movePoint(m, 3, { r: 41.8, z: 45 });
  setPattern(m, 'flower');
  moveRadial(m.section, 0, 1.04);
  const original = copy(m);
  const plate = createModel('plate');
  const edited = checkProject(changePreset(m, 'plate'));
  const mapped = edited.profile.find((p) => Math.abs(p.z - (16 * 45) / 95) < 1e-6);
  assert.ok(mapped);
  near(mapped.r, 1.1 * radiusAt(plate.profile, (16 * 40) / 95));
  assert.equal(edited.profile.at(-1).z, 16);
  assert.equal(edited.floor, plate.floor);
  assert.deepEqual(edited.section, m.section);
  assert.deepEqual(m, original);
  let next = edited;
  for (const id of ['neck', 'foot-cup', 'moon', 'deep-plate', 'cup', 'plate']) {
    next = checkProject(changePreset(checkProject(copy(next)), id));
    assert.deepEqual(next.section, m.section);
    if (id === 'cup') assert.deepEqual(next.profile, m.profile);
  }
  assert.deepEqual(next, edited);
});

test('Whole-model resize is factored out even when a point was previously edited', () => {
  const m = createModel('cup');
  movePoint(m, 3, { r: 34.2, z: 42 });
  const first = changePreset(m, 'plate');
  edit(m, 'width', 110, {}, bounds(buildMesh(m)));
  edit(m, 'height', 130);
  const next = checkProject(changePreset(m, 'plate'));
  assert.deepEqual(first.profile, next.profile);
  edit(next, 'height', 32);
  const cup = changePreset(next, 'cup');
  near(cup.profile[3].r, 34.2);
  near(cup.profile[3].z, 42);
  assert.equal(cup.profile.at(-1).z, 95);
});

test('Transfer added points and fresh adjustments made after changing the preset', () => {
  const cup = createModel('cup');
  const i = insertPoint(cup, 3, radiusAt);
  movePoint(cup, i, { r: 45, z: 62 });
  const plate = checkProject(changePreset(cup, 'plate'));
  assert.ok(plate.profile.some((p) => Math.abs(p.z - (62 * 16) / 95) < 1e-5));
  movePoint(plate, 0, { r: 55 });
  const vase = checkProject(changePreset(checkProject(copy(plate)), 'moon'));
  near(vase.profile[0].r, (36 * 55) / 62);
  const other = checkProject(changePreset(vase, 'cup'));
  near(other.profile[0].r, (34 * 55) / 62);
  assert.ok(other.profile.some((p) => Math.abs(p.z - 62) < 1e-5 && Math.abs(p.r - 45) < 1e-4));
});

test('Reject malformed transfer anchors before use and keep an ordinary project free of metadata', () => {
  const cup = createModel('cup');
  assert.ok(!('profileWarp' in checkProject(changePreset(cup, 'plate'))));
  movePoint(cup, 3, { r: 44 });
  const p = changePreset(cup, 'plate');
  for (const change of [
    (a) => (a[2].gain = Infinity),
    (a) => (a[1].to = 0),
    (a) => (a[3].at = 1),
    (a) => (a[0].to = 0.1),
    (a) => (a[2] = null),
    (a) => a.push(...Array(45).fill(a[0])),
  ]) {
    const broken = copy(p);
    change(broken.profileWarp);
    assert.throws(() => checkProject(broken));
  }
});
