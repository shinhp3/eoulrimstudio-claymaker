import { createModel, radialPoints } from './presets.js';
import { copySlices, moveSlicePoint, resizeSlices, validateSlices } from './slice-edit.js?v=2.0.6';
import { groupSize, repeats } from './radial-controls.js?v=2.0.6';

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const round = (n) => Math.round(n * 100) / 100;
export const copy = (m) => JSON.parse(JSON.stringify(m));
export const last = (m) => m.profile[m.profile.length - 1];
export const kinds = ['circle', 'ellipse', 'polygon', 'flower', 'wave', 'custom'];
export const modes = ['all', 'rise', 'fall', 'band'];
export const locks = ['none', 'r', 'z', 'both'];
export const types = ['smooth', 'sharp', 'corner'];
const num = (x, min, max) => Number.isFinite(x) && x >= min && x <= max;

// Reject foreign schemas and unbounded arrays before evaluating any geometry.
export function checkProject(m) {
  const invalid = (text) => {
    throw new Error(text);
  };
  if (
    !m ||
    m.version !== 2 ||
    typeof m.preset !== 'string' ||
    typeof m.name !== 'string' ||
    !m.name.trim() ||
    m.name.length > 64 ||
    typeof m.color !== 'string' ||
    !/^#[0-9a-f]{6}$/i.test(m.color)
  )
    invalid('Clay Studio 2.0 프로젝트 파일을 선택해 주세요.');
  const seed = createModel(m.preset);
  const p = m.profile,
    s = m.section;
  if (!Array.isArray(p) || p.length < 3 || p.length > 40 || p[0]?.z !== 0)
    invalid('단면은 바닥부터 3~40개의 점이 필요합니다.');
  p.forEach((a, i) => {
    if (
      !a ||
      !num(a.r, 2, 350) ||
      !num(a.z, 0, 600) ||
      !num(a.curve, 0, 1) ||
      !types.includes(a.type) ||
      !locks.includes(a.lock) ||
      !num(a.below ?? 1, 0.1, 1.25) ||
      !num(a.above ?? 1, 0.1, 1.25)
    )
      invalid('점 ' + (i + 1) + '의 반지름, 높이 또는 곡률을 확인해 주세요.');
    if (i && a.z - p[i - 1].z < 0.19999) invalid('위아래 점은 0.2 mm 이상 떨어져 있어야 합니다.');
  });
  if (!num(m.wall, 0.6, 30) || !num(m.floor, 0.6, 100) || m.floor > last(m).z - 1)
    invalid('벽은 0.6~30 mm, 바닥은 0.6~100 mm로 설정하고 내부 깊이를 1 mm 이상 남겨 주세요.');
  if (!num(m.footH, 0, 80) || !num(m.footD, 2, 700)) invalid('굽 높이와 지름을 확인해 주세요.');
  if (
    !s ||
    !kinds.includes(s.kind) ||
    !modes.includes(s.mode) ||
    typeof s.symmetry !== 'boolean' ||
    !Number.isInteger(s.count) ||
    !num(s.count, 3, 16) ||
    !num(s.bulge, 0, 0.35) ||
    !num(s.dip, 0, 0.35) ||
    !num(s.aspect, 0.4, 1.6) ||
    !num(s.scaleY, 0.25, 4) ||
    !num(s.round, 0, 1) ||
    !num(s.sharp, 0, 1) ||
    !num(s.rotation, -180, 180) ||
    !num(s.twist, -180, 180) ||
    !num(s.from, 0, 1) ||
    !num(s.to, 0, 1) ||
    s.to - s.from < 0.04999
  )
    invalid('수평 단면의 비율 또는 적용 높이를 확인해 주세요.');
  if (!Array.isArray(s.points) || s.points.length < 3 || s.points.length > 64)
    invalid('방사형 점은 3~64개가 필요합니다.');
  if (s.symmetry && !Number.isInteger(groupSize(s)))
    invalid('대칭 편집에는 반복 수의 배수만큼 제어점이 필요합니다.');
  s.points.forEach((a, i) => {
    if (
      !a ||
      !num(a.angle, -180, 540) ||
      !num(a.radius, 0.55, 1.45) ||
      (i && a.angle - s.points[i - 1].angle < 0.99999)
    )
      invalid('방사형 점 간격은 1° 이상이어야 합니다.');
  });
  if (360 + s.points[0].angle - s.points.at(-1).angle < 0.99999)
    invalid('첫 점과 끝 점 사이에 간격을 남겨 주세요.');
  if (s.symmetry) {
    const group = groupSize(s);
    const repeated = s.points.every((point, i) => {
      const template = s.points[i % group];
      const start = (Math.floor(i / group) * 360) / repeats(s);
      return (
        Math.abs(point.radius - template.radius) < 1e-8 &&
        Math.abs(point.angle - start - template.angle) < 1e-7
      );
    });
    if (!repeated) invalid('방사형 점이 대칭 설정과 일치하지 않습니다. 대칭 편집 설정을 확인해 주세요.');
  }
  // Keep project data declarative. Do not carry arbitrary keys from imported files.
  const pick = (template, source) => Object.fromEntries(Object.keys(template).map((k) => [k, source[k]]));
  const result = pick(seed, m);
  result.profile = p.map((a) => ({
    ...pick(seed.profile[0], a),
    above: a.above ?? 1,
    below: a.below ?? 1,
  }));
  result.section = pick(seed.section, s);
  result.section.points = s.points.map((a) => pick(seed.section.points[0], a));
  validateSlices(s);
  if (s.slices) result.section.slices = copySlices(s.slices);
  // Optional relative profile edits survive a save/reopen cycle. Existing
  // projects without them still use the original version 2 schema.
  if (m.profileWarp !== undefined) {
    const warp = m.profileWarp;
    if (
      !Array.isArray(warp) ||
      warp.length < 3 ||
      warp.length > 40 ||
      warp[0]?.at !== 0 ||
      warp[0]?.to !== 0 ||
      warp.at(-1)?.at !== 1
    )
      invalid('정면 편집의 기준 높이가 올바르지 않습니다.');
    result.profileWarp = warp.map((a, i) => {
      if (
        !a ||
        !num(a.at, 0, 1) ||
        !num(a.to, 0, 1000) ||
        !num(a.gain, 0.000001, 100000) ||
        (i && (a.at <= warp[i - 1].at || a.to <= warp[i - 1].to))
      )
        invalid('정면 편집의 높이와 배율을 확인해 주세요.');
      return { at: a.at, to: a.to, gain: a.gain };
    });
  }
  return result;
}

export function movePoint(m, index, changes) {
  const p = m.profile,
    a = p[index];
  if (!a || a.lock === 'both') return;
  if ('r' in changes && a.lock !== 'r') a.r = round(clamp(changes.r, 2, 350));
  if ('z' in changes && a.lock !== 'z' && index > 0) {
    const lo = Math.max(p[index - 1].z + 0.2, index === p.length - 1 ? m.floor + 1 : 0);
    const hi = p[index + 1] ? p[index + 1].z - 0.2 : 600;
    a.z = clamp(round(changes.z), lo, hi);
  }
}

export function insertPoint(m, index, radiusAt) {
  const p = m.profile;
  if (p.length >= 40) throw Error('최대 40개까지 추가할 수 있어요.');
  if (index < 0) {
    let gap = 0;
    p.slice(1).forEach((a, i) => {
      if (a.z - p[i].z > gap) {
        gap = a.z - p[i].z;
        index = i;
      }
    });
  }
  index = Math.min(index, p.length - 2);
  const lo = p[index].z,
    hi = p[index + 1].z,
    z = (lo + hi) / 2;
  if (hi - lo < 0.4) throw Error('점 사이의 간격을 0.4 mm 이상으로 늘려 주세요.');
  p.splice(index + 1, 0, {
    r: radiusAt(p, z),
    z,
    type: 'smooth',
    curve: 0.86,
    lock: 'none',
    below: 1,
    above: 1,
  });
  return index + 1;
}

export function removePoint(m, index) {
  const p = m.profile;
  if (index <= 0 || index >= p.length - 1 || p.length <= 3)
    throw Error('바닥과 입구를 포함해 3개 이상의 점을 남겨 주세요.');
  if (p[index].lock !== 'none') throw Error('이 점의 잠금을 먼저 풀어 주세요.');
  p.splice(index, 1);
  return Math.min(p.length - 1, index);
}

// Repeating offsets are groups of control points, not the analytic petal count.
export function resizeRadials(s, n, oldCount) {
  const old = s.points;
  resizeSlices(s, n, oldCount);
  s.points = radialPoints(n);
  s.points.forEach((p, i) => {
    const pos = (i * old.length) / n,
      j = Math.floor(pos);
    p.radius = old[j].radius + (old[(j + 1) % old.length].radius - old[j].radius) * (pos - j);
  });
  if (s.symmetry) mirrorRadials(s);
}
export function mirrorRadials(s) {
  const n = s.points.length;
  if (n % repeats(s))
    resizeRadials(s, s.count * clamp(Math.round(n / s.count), 1, Math.floor(64 / s.count)));
  const group = groupSize(s);
  // Keep the first sector's angles when re-linking, provided they fit
  // within one repeat without crossing the next sector's first point.
  const span = 360 / repeats(s);
  const end = s.points[group - 1].angle;
  const fits = end <= s.points[0].angle + span - 0.99999 && end + 360 - span <= 540;
  s.points.forEach((a, i) => {
    a.angle = fits ? s.points[i % group].angle + Math.floor(i / group) * span : (360 * i) / s.points.length;
    a.radius = s.points[i % group].radius;
  });
}
export function moveRadial(s, i, radius, t = 1, reach = 0, shift) {
  const step = groupSize(s);
  if (!Number.isInteger(step)) throw Error('대칭 편집을 껐다가 다시 켜 주세요.');
  const value = clamp(radius, 0.55, 1.45);
  if (reach) return moveSlicePoint(s, i, value, t, reach, step, shift);
  for (let j = i % step; j < s.points.length; j += step) s.points[j].radius = value;
}
export function chooseKind(s, kind, count) {
  const old = s.kind;
  s.kind = kind;
  if (kind === 'ellipse' && old !== 'ellipse' && s.aspect === 1) s.aspect = 0.75;
  if (kind !== 'ellipse' && old === 'ellipse') s.aspect = 1;
  if (kind === 'circle') {
    s.aspect = 1;
    s.scaleY = 1;
    resizeSlices(s, 2 * s.count);
    s.points = radialPoints(2 * s.count);
  }
  if (kind === 'custom' && s.symmetry && !Number.isInteger(groupSize(s))) mirrorRadials(s);
  if (count) {
    const previous = s.count;
    const per = Math.max(1, Math.round(s.points.length / s.count));
    s.count = count;
    if (s.symmetry) resizeRadials(s, Math.min(per, Math.floor(64 / count)) * count, previous);
  }
}

export class History {
  constructor() {
    this.past = [];
    this.future = [];
  }
  record(before, after) {
    if (JSON.stringify(before) === JSON.stringify(after)) return false;
    this.past.push(copy(before));
    if (this.past.length > 80) this.past.shift();
    this.future = [];
    return true;
  }
  step(current, redo = false) {
    const [from, to] = redo ? [this.future, this.past] : [this.past, this.future];
    if (!from.length) return current;
    to.push(copy(current));
    return from.pop();
  }
}
const key = 'eoulrim.clay.project.2';
export const save = (m) => localStorage.setItem(key, JSON.stringify(m));
export const restore = () => {
  const raw = localStorage.getItem(key);
  return raw ? checkProject(JSON.parse(raw)) : null;
};
export function bounds(mesh) {
  const p = mesh.positions;
  let x = Infinity,
    y = Infinity,
    z = Infinity,
    X = -Infinity,
    Y = -Infinity,
    Z = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    x = Math.min(x, p[i]);
    X = Math.max(X, p[i]);
    y = Math.min(y, p[i + 1]);
    Y = Math.max(Y, p[i + 1]);
    z = Math.min(z, p[i + 2]);
    Z = Math.max(Z, p[i + 2]);
  }
  return { width: X - x, depth: Y - y, height: Z - z };
}
