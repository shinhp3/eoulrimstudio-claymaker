import test from 'node:test';
import assert from 'node:assert/strict';
import { createModel, presets } from '../studio/presets.js';
import { sectionAngle, radialPosition } from '../studio/geo-curves.js';
import { movePoint, moveRadial, copy, insertPoint, removePoint, bounds } from '../studio/project.js';
import { radiusAt, buildMesh } from '../studio/geometry.js';
import { edit, setPattern } from '../studio/edit.js';
import { CameraRig } from '../studio/view-camera.js';
import { Vector3 } from '../studio/vendor/three.module.js';
import { changesFor } from '../studio/changes.js';

const measure = (m) => bounds(buildMesh(m));
const report = (m) => changesFor(m, measure(m));
const keys = (m) =>
  report(m)
    .rows.map((x) => x.key)
    .sort();

test('All presets are clean regardless of the project name. Reverting a field removes its mark', () => {
  for (const recipe of presets) {
    const m = createModel(recipe.id);
    m.name = '작품';
    assert.deepEqual(report(m), { rows: [], linked: [] });
    m.wall += 0.5;
    assert.deepEqual(keys(m), ['wall']);
    m.wall -= 0.5;
    assert.deepEqual(keys(m), []);
  }
});
test('Dimension changes count once, with the resulting point values marked as linked', () => {
  const m = createModel('plate');
  edit(m, 'width', 195, {}, measure(m));
  edit(m, 'height', 26, {}, measure(m));
  assert.deepEqual(keys(m), ['height', 'width']);
  assert.ok(report(m).linked.some((r) => r.key === 'r' && r.index === 1));
  movePoint(m, 2, { r: 72, z: 8 });
  assert.deepEqual(keys(m), ['height', 'r', 'width', 'z']);
  const resized = report(m).rows.find((row) => row.key === 'r');
  assert.equal(resized.index, 2);
  assert.equal(resized.old, '80 mm');
  assert.equal(resized.now, '72 mm');
});
test('Insert/remove retain the identities of existing profile points', () => {
  const m = createModel('moon');
  const newIndex = insertPoint(m, 2, radiusAt);
  assert.deepEqual(keys(m), ['added']);
  removePoint(m, newIndex);
  assert.deepEqual(keys(m), []);
  removePoint(m, 3);
  assert.deepEqual(keys(m), ['removed']);
  const deleted = report(m).rows[0];
  assert.equal(deleted.label, '4번 점 삭제');
});
test('Pattern, percentage, twists and symmetric edits are compared by value, without changing the model', () => {
  const m = createModel('plate');
  setPattern(m, 'flower');
  edit(m, 'count', 8);
  edit(m, 'aspect', 87);
  edit(m, 'rotation', 32);
  edit(m, 'twist', -8);
  moveRadial(m.section, 1, 1.04);
  const before = copy(m);
  assert.deepEqual(keys(m), ['aspect', 'count', 'kind', 'radial', 'rotation', 'twist']);
  assert.deepEqual(report(m).rows.find((r) => r.key === 'aspect').now, '87%');
  assert.deepEqual(m, before);
  assert.ok(report(m).linked.some((row) => row.key === 'width'));
});
test('Dormant settings stay in the file but never produce a link to a hidden control', () => {
  const m = createModel('plate');
  setPattern(m, 'flower');
  edit(m, 'bulge', 22);
  edit(m, 'from', 20);
  m.profile[1].curve = 0.35;
  m.profile[1].type = 'corner';
  setPattern(m, 'circle');
  assert.deepEqual(keys(m), ['type']);
  setPattern(m, 'flower');
  m.section.mode = 'rise';
  m.profile[1].type = 'smooth';
  assert.deepEqual(keys(m), ['bulge', 'curve', 'from', 'kind', 'mode']);
});
test('Center clears the perspective rotation, zoom and pan independently of the model', () => {
  const m = createModel('curve-plate');
  Object.assign(m.section, { aspect: 0.63, rotation: 49, twist: -31, scaleY: 1.27 });
  const before = copy(m);
  const rig = new CameraRig();
  rig.view = 'perspective';
  const frame = () => rig.frame(m, { radius: 105, height: 22 }, 420, 650, false);
  frame();
  rig.move(45, 84, true);
  rig.zoom(2.6);
  rig.move(-27, 31);
  rig.center(m);
  const camera = frame();
  assert.deepEqual([rig.pose.yaw, rig.pose.pitch, rig.pose.x, rig.pose.y, rig.pose.zoom], [0, 0, 0, 0, 1]);
  assert.equal(camera.position.x, 0);
  assert.equal(camera.position.z, 11);
  assert.ok(camera.position.y < 0);
  assert.deepEqual(m, before);
});
test('Top camera aligns the zero ray of a rotated, stretched slice, retaining world coordinates', () => {
  const m = createModel('curve-plate');
  const rig = new CameraRig();
  rig.view = 'top';
  const slice = 0.43;
  for (const [rotation, twist, scaleY] of [
    [42, -10, 1.15],
    [-90, 75, 0.82],
    [170, 162, 1.7],
    [0, 0, 1],
  ]) {
    Object.assign(m.section, { rotation, twist, scaleY });
    const before = copy(m);
    rig.move(30, 18);
    rig.center(m, slice);
    const camera = rig.frame(m, { radius: 130, height: 22 }, 370, 413, false);
    const angle = (sectionAngle(m.section, 0, slice) * Math.PI) / 180;
    const r = radialPosition(m, 0, slice).value;
    const right = new Vector3(Math.cos(angle) * r, Math.sin(angle) * r, 0).project(camera);
    assert.ok(Math.abs((1 + right.x) * 185 - rig.x - r * rig.scale) < 1e-6);
    assert.ok(Math.abs((1 - right.y) * 206.5 - rig.y) < 1e-6);
    assert.deepEqual(m, before);
  }
});
