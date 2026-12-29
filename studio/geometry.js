import { radiusAt, sectionRadius, footLimit } from './geo-curves.js?v=2.0.6';
import { offsetWall } from './geo-offset.js';
import { supportSamples } from './geo-extents.js?v=2.0.6';
import { validateSlices, slicePoints } from './slice-edit.js?v=2.0.6';

export {
  radiusAt,
  sectionRadius,
  sectionAngle,
  sectionInfluence,
  footLimit,
} from './geo-curves.js?v=2.0.6';

const qualitySettings = {
  draft: [60, 14, 2],
  preview: [120, 38, 3],
  standard: [192, 72, 4],
  fine: [320, 124, 6],
};

function checkInput({ profile, section, wall, floor, footH, footD }) {
  if (
    !Array.isArray(profile) ||
    profile.length < 2 ||
    profile.length > 128 ||
    profile[0].z !== 0 ||
    profile.some(
      (p, i) =>
        !Number.isFinite(p.z) ||
        !Number.isFinite(p.r) ||
        p.r <= 0 ||
        (i && p.z - profile[i - 1].z < 0.001) ||
        !['smooth', 'sharp', 'corner'].includes(p.type) ||
        !(p.curve >= 0 && p.curve <= 1)
    )
  ) {
    throw new Error('수직 제어점의 반지름과 높이를 확인하세요. 이웃한 점의 높이는 달라야 합니다.');
  }
  if (
    ![wall, floor, footH, footD].every(Number.isFinite) ||
    wall <= 0 ||
    floor <= 0 ||
    footH < 0 ||
    (footH > 0 && footD < 2)
  ) {
    throw new Error('벽과 바닥은 0 mm보다 두껍게, 굽 지름은 2 mm 이상으로 설정해 주세요.');
  }
  if (floor >= profile.at(-1).z - 0.01) {
    throw new Error('바닥이 입구에 닿습니다. 바닥 두께를 줄이거나 높이를 늘려 주세요.');
  }
  const s = section;
  if (
    !['circle', 'ellipse', 'polygon', 'flower', 'wave', 'custom'].includes(s.kind) ||
    !['all', 'rise', 'fall', 'band'].includes(s.mode) ||
    !Number.isInteger(s.count) ||
    s.count < 2 ||
    s.count > 64 ||
    !((s.scaleY ?? 1) >= 0.25 && (s.scaleY ?? 1) <= 4) ||
    !(s.aspect > 0 && s.from >= 0 && s.to > s.from && s.to <= 1) ||
    ![s.aspect, s.rotation, s.twist, s.round, s.sharp, s.bulge, s.dip].every(Number.isFinite) ||
    !Array.isArray(s.points) ||
    s.points.length > 128 ||
    s.points.some(
      (p, i) =>
        !(p.angle >= -180 && p.angle <= 540 && p.radius > 0) ||
        !Number.isFinite(p.radius) ||
        (i && p.angle <= s.points[i - 1].angle)
    )
  ) {
    throw new Error(
      '수평 단면의 각도, 반지름, 적용 범위를 확인하세요. 제어점 각도는 순서대로 배치해 주세요.'
    );
  }
  if (s.points.length > 1 && s.points.at(-1).angle - s.points[0].angle >= 360)
    throw Error('윗면의 첫 점과 끝 점 사이에 간격을 남겨 주세요.');
  validateSlices(s);
  if (footH > 0) {
    const limit = footLimit({ profile, section });
    if (footD > limit)
      throw new Error(`굽이 밑면을 벗어납니다. 굽을 없애거나 지름을 ${limit} mm 이하로 줄여 주세요.`);
  }
}

// Sample at every knot, floor, and height effect boundary. Extra rows are
// distributed by normalized profile length so shallow plates keep detail.
function elevations({ profile, section, floor, footH }, rows, minSteps, supports) {
  const height = profile.at(-1).z;
  const radius = Math.max(...profile.map((p) => p.r));
  const { from, to, mode } = section;
  const anchors = [floor];
  const add = (z) => {
    if (!anchors.some((v) => Math.abs(v - z) < 0.001)) anchors.push(z);
  };
  for (const p of profile) add(p.z);
  // The edited ring and both ends of its blend must exist in draft, preview
  // and STL, including when the control is very near the lip or the bottom.
  for (const { at, reach } of section.slices ?? []) {
    add(at * height);
    if (at > reach) add((at - reach) * height);
    if (at + reach < 1) add((at + reach) * height);
  }
  if (mode !== 'all') {
    add(from * height);
    add(to * height);
    if (mode === 'band') add((from + to) * 0.5 * height);
  }
  for (const sample of supports) add(sample.z);
  anchors.sort((a, b) => a - b);
  const lengths = anchors
    .slice(1)
    .map((z, i) =>
      Math.hypot((z - anchors[i]) / height, (radiusAt(profile, z) - radiusAt(profile, anchors[i])) / radius)
    );
  const total = lengths.reduce((a, b) => a + b);
  const zs = [];
  for (let i = 0; i < lengths.length; ++i) {
    const a = anchors[i],
      b = anchors[i + 1];
    const minimum = section.slices
      ? Math.min(minSteps, Math.ceil((2 * rows * (b - a)) / height))
      : minSteps;
    const count = Math.max(lengths[i] < 0.01 ? 1 : minimum, Math.ceil((rows * lengths[i]) / total));
    for (let k = 0; k < count; ++k) zs.push(a + ((b - a) * k) / count);
  }
  zs.push(height);
  return { levels: Float64Array.from(zs, (z) => z + footH), floorIndex: zs.indexOf(floor) };
}

// Align samples to pattern peaks at the mouth before the world Y stretch.
// Uniform *world* angles can miss a pointed, rotated petal by several mm.
function angularGrid(section, count, circular, supports) {
  const step = 360 / count,
    turn = Math.PI * 2;
  const phase = circular ? 0 : section.rotation + section.twist;
  const start = ((phase % step) + step) % step;
  const angles = Array.from({ length: count }, (_, i) => i * step + start);
  if (!circular) {
    // Include off-grid radial edits and the world axes. Avoid sliver triangles
    // when a control is numerically indistinguishable from a sample.
    const include = (a) => {
      if (!angles.some((b) => Math.abs(a - b) < 0.01 || Math.abs(a - b) > 359.99)) angles.push(a);
    };
    for (let i = 0; i < 360; i += 90) include(i);
    for (const sample of supports) include(sample.angle);
    for (const p of section.points) {
      if (p.radius !== 1) include((((p.angle + phase) % 360) + 360) % 360);
    }
    // A turned slice may lie between columns aligned to the rim. Include
    // the edited rays, bounding extra columns on densely sculpted models.
    const limit = angles.length + 96;
    for (const { at, radii } of section.slices ?? []) {
      const turn = section.rotation + at * section.twist;
      const controls = slicePoints(section, at);
      for (let i = 0; i < radii.length && angles.length < limit; i++)
        if (radii[i] !== null) include((controls[i].angle + turn + 720) % 360);
    }
    angles.sort((a, b) => a - b);
  }
  return Float64Array.from(angles, (angle) => {
    const a = angle * (Math.PI / 180);
    if ((section.scaleY ?? 1) === 1) return a;
    const v = Math.atan2(Math.sin(a) * section.scaleY, Math.cos(a));
    return v < 0 ? v + turn : v;
  });
}

function makeRings(model, quality) {
  const { profile, section, footH, wall } = model;
  let [cols, rows, minSteps] = qualitySettings[quality];
  const circular =
    !section.slices &&
    (section.scaleY ?? 1) === 1 &&
    section.aspect === 1 &&
    ['circle', 'ellipse', 'custom'].includes(section.kind) &&
    section.points.every((p) => p.radius === 1);
  const period = circular ? 4 : section.count * (section.count % 2 ? 4 : 2);
  const supports = circular || quality === 'draft' ? [] : supportSamples(model);
  if (section.slices) rows = Math.max(rows, { draft: 28, preview: 56, standard: 96, fine: 144 }[quality]);
  if ((quality === 'standard' || quality === 'fine') && !circular) {
    const qualityScale = quality === 'fine' ? 1.55 : 1;
    const frequency = ['flower', 'wave', 'polygon'].includes(section.kind) ? section.count : 2;
    const detail = section.kind === 'flower' ? 24 + section.sharp * 12 : 24;
    cols = Math.max(cols, Math.min(432, Math.ceil(frequency * detail)) * qualityScale);
    // Keep adjacent rings close when a sharp lobe moves through a band.
    // Bound the per-worker allocation on phones, even at 16 petals / 180°.
    rows = Math.max(
      rows,
      Math.min(
        quality === 'fine' ? 204 : 156,
        Math.ceil(((Math.abs(section.twist) * frequency) / 360) * 38 * qualityScale)
      )
    );
  }
  const angles = angularGrid(section, Math.ceil(cols / period) * period, circular, supports);
  const n = angles.length;
  const { levels, floorIndex } = elevations(model, rows, minSteps, supports);
  const height = profile.at(-1).z;
  const outer = new Float64Array(n * levels.length);
  const minima = new Float64Array(levels.length);
  for (let j = 0; j < levels.length; ++j) {
    const z = levels[j] - footH;
    const r = radiusAt(profile, z);
    const slice = slicePoints(section, z / height);
    let min = Infinity;
    for (let i = 0; i < n; ++i) {
      const v = circular ? r : r * sectionRadius(section, angles[i] * (180 / Math.PI), z / height, slice);
      outer[j * n + i] = v;
      min = Math.min(min, v);
    }
    minima[j] = min;
  }
  if (footH > 0 && minima[0] <= model.footD / 2)
    throw new Error('굽 지름을 줄여 바닥 안쪽에 배치해 주세요.');
  const inner = offsetWall(outer, angles, levels, minima, floorIndex, wall, circular);
  return { outer, inner, angles, n, levels, floorIndex };
}

// The mesh follows the material boundary from the underside to the lip and
// back down the cavity. All seams share indices, including the optional foot.
export function buildMesh(model, quality = 'preview') {
  checkInput(model);
  const { outer, inner, angles, n, levels, floorIndex } = makeRings(model, quality);
  const { footH, footD, wall } = model;
  const last = levels.length - 1;
  const innerStart = outer.length;
  const rings = 2 * levels.length - floorIndex + (footH > 0 ? 4 : 0);
  const positions = new Float32Array(3 * (n * rings + 2));
  const indices = new Uint32Array(6 * n * rings);
  const x = new Float64Array(n),
    y = new Float64Array(n);
  for (let i = 0; i < n; ++i) {
    x[i] = Math.cos(angles[i]);
    y[i] = Math.sin(angles[i]);
  }
  let vertex = 0,
    cursor = 0;
  function ring(z, radii, offset = 0) {
    const start = vertex;
    for (let i = 0; i < n; ++i) {
      const r = typeof radii === 'number' ? radii : radii[offset + i];
      if (!Number.isFinite(r) || r <= 0) {
        throw new Error(
          `높이 ${z.toFixed(1)} mm에서 내벽을 만들 수 없습니다. 벽 두께 또는 단면 변화를 줄이세요.`
        );
      }
      positions[3 * vertex] = x[i] * r;
      positions[3 * vertex + 1] = y[i] * r;
      positions[3 * vertex + 2] = z;
      ++vertex;
    }
    return start;
  }
  function triangle(a, b, c) {
    indices[cursor++] = a;
    indices[cursor++] = b;
    indices[cursor++] = c;
  }
  function join(a, b, reverse = false) {
    for (let i = 0; i < n; ++i) {
      const k = (i + 1) % n;
      // Match the outside diagonal on the inner wall, even for sharp twists.
      if (reverse) {
        triangle(a + i, b + k, a + k);
        triangle(a + i, b + i, b + k);
      } else {
        triangle(a + i, a + k, b + k);
        triangle(a + i, b + k, b + i);
      }
    }
  }
  function cap(first, z, up) {
    positions[3 * vertex + 2] = z;
    for (let i = 0; i < n; ++i) {
      const k = (i + 1) % n;
      triangle(vertex, first + (up ? i : k), first + (up ? k : i));
    }
    ++vertex;
  }
  for (let j = 0; j <= last; ++j) {
    const start = ring(levels[j], outer, j * n);
    if (j) join(start - n, start);
  }
  for (let j = floorIndex; j <= last; ++j) {
    const start = ring(levels[j], inner, j * n);
    if (j > floorIndex) join(start - n, start, true);
  }
  join(last * n, vertex - n);
  let bottom = 0;
  if (footH > 0) {
    const ro = footD / 2,
      ri = Math.max(ro * 0.48, ro - wall);
    bottom = ring(footH, ri);
    const inBase = ring(0, ri),
      outBase = ring(0, ro),
      shoulder = ring(footH, ro);
    join(bottom, inBase);
    join(inBase, outBase);
    join(outBase, shoulder);
    join(shoulder, 0);
  }
  cap(bottom, footH, false);
  cap(innerStart, levels[floorIndex], true);
  return { positions, indices, ringSize: n, levels, floorIndex, innerStart };
}
