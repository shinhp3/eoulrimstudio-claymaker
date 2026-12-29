import { clampShift, repeats } from './radial-controls.js?v=2.0.6';

// Heights and reaches are fractions of the body above the foot. Only touched
// controls get a multiplier. A null entry leaves that ray's other edits alone.
export const reaches = [0.1, 0.2, 0.35, 0];
export const defaultReach = 0.2;
export const sliceAt = (section, t) => section.slices?.find((s) => Math.abs(s.at - t) < 1e-7);
const maxSlices = 24;

export function validateSlices(section) {
  const { slices, points } = section;
  if (slices === undefined) return;
  if (
    !Array.isArray(slices) ||
    !slices.length ||
    slices.length > maxSlices ||
    slices.some(
      (s, i) =>
        !s ||
        !Number.isFinite(s.at) ||
        s.at < 0 ||
        s.at > 1 ||
        (i && s.at - slices[i - 1].at < 1e-7) ||
        !s.reach ||
        !reaches.includes(s.reach) ||
        !Array.isArray(s.radii) ||
        s.radii.length !== points.length ||
        !s.radii.some((r) => r !== null) ||
        (s.offsets !== undefined &&
          (!Array.isArray(s.offsets) ||
            s.offsets.length !== points.length ||
            s.offsets.some(
              (a, j) => !Number.isFinite(a) || Math.abs(a) > 180 || (s.radii[j] === null && a !== 0)
            ))) ||
        s.radii.some((r) => r !== null && (!Number.isFinite(r) || r < 0.55 || r > 1.45))
    )
  )
    throw Error('높이별 단면의 위치, 범위 또는 점을 확인해 주세요.');
}

export function copySlices(slices) {
  return slices.map(({ at, reach, radii, offsets }) => ({
    at,
    reach,
    radii: [...radii],
    ...(offsets && { offsets: [...offsets] }),
  }));
}

// A single pull fades with a cubic smoothstep, with zero slope at the centre
// and both edges. For overlaps use compact, normalized weights. Every edited
// centre is interpolated exactly, with no overshoot or effect beyond its reach.
export function slicePoints(section, t, omit) {
  if (!section.slices) return null;
  const active = [];
  for (const layer of section.slices) {
    const u = Math.abs(t - layer.at) / layer.reach;
    if (layer === omit || u >= 1) continue;
    const fade = u * u * (3 - 2 * u);
    active.push({
      radii: layer.radii,
      offsets: layer.offsets,
      weight: u < 1e-7 ? Infinity : (1 - fade) / fade,
    });
  }
  if (!active.length) return null;
  return section.points.map(({ angle }, i) => {
    let sum = 1,
      total = 1,
      turn = 0;
    for (const { radii, offsets, weight } of active) {
      if (radii[i] === null) continue;
      const shift = clampShift(section.points, i, offsets?.[i]);
      if (weight === Infinity) return { angle: angle + shift, radius: radii[i] };
      sum += radii[i] * weight;
      turn += shift * weight;
      total += weight;
    }
    return { angle: angle + turn / total, radius: sum / total };
  });
}

export function removeSlice(section, t) {
  const layer = sliceAt(section, t);
  if (!layer) return;
  section.slices.splice(section.slices.indexOf(layer), 1);
  if (!section.slices.length) delete section.slices;
}

export function moveSlicePoint(section, i, radius, t, reach, step, shift) {
  let layer = sliceAt(section, t);
  const prior = slicePoints(section, t, layer);
  if (shift === undefined) {
    const current = slicePoints(section, t);
    shift = current ? current[i].angle - section.points[i].angle : 0;
  }
  if (!layer) {
    if (section.slices?.length >= maxSlices)
      throw Error('수정한 높이가 24개입니다. 필요 없는 높이의 편집을 먼저 지워 주세요.');
    layer = { at: t, reach, radii: Array(section.points.length).fill(null) };
    (section.slices ??= []).push(layer);
    section.slices.sort((a, b) => a.at - b.at);
  }
  for (let j = i % step; j < layer.radii.length; j += step) {
    const base = prior?.[j].radius ?? 1;
    const baseTurn = prior ? prior[j].angle - section.points[j].angle : 0;
    const offset = clampShift(section.points, j, shift);
    const clear = Math.abs(radius - base) < 1e-8 && Math.abs(offset - baseTurn) < 1e-8;
    layer.radii[j] = clear ? null : radius;
    if (offset || layer.offsets) {
      layer.offsets ??= Array(layer.radii.length).fill(0);
      layer.offsets[j] = clear ? 0 : offset;
    }
  }
  if (layer.offsets?.every((v) => v === 0)) delete layer.offsets;
  if (layer.radii.every((r) => r === null)) removeSlice(section, t);
}

// Keep the local shape aligned when the number of angular controls changes.
export function resizeSlices(section, count, oldCount = section.count) {
  if (!section.slices) return;
  const oldRepeats = repeats({ ...section, count: oldCount });
  const newRepeats = repeats(section, count);
  for (const layer of section.slices) {
    const old = layer.radii;
    const identical = (values) => values.every((r, i) => r === values[i % (old.length / oldRepeats)]);
    const linked =
      section.symmetry &&
      old.length % oldRepeats === 0 &&
      count % newRepeats === 0 &&
      identical(old) &&
      (!layer.offsets || identical(layer.offsets));
    const from = linked ? old.length / oldRepeats : old.length;
    const to = linked ? count / newRepeats : count;
    const turns = [];
    const next = Array.from({ length: to }, (_, i) => {
      const pos = (i * from) / to;
      const j = Math.floor(pos);
      if (layer.offsets) {
        const u = layer.offsets[j],
          v = layer.offsets[(j + 1) % from];
        turns[i] = u + (v - u) * (pos - j);
      }
      const a = old[j],
        b = old[(j + 1) % from];
      if (pos === j || a === b) return a;
      return (a ?? 1) + ((b ?? 1) - (a ?? 1)) * (pos - j);
    });
    // Retain thin peaks even if every other control was removed.
    if (to < from)
      for (let j = 0; j < from; j++) {
        if (old[j] === null) continue;
        const k = Math.round((j * to) / from) % to;
        if (next[k] === null || Math.abs(old[j] - 1) > Math.abs(next[k] - 1)) {
          next[k] = old[j];
          if (layer.offsets) turns[k] = layer.offsets[j];
        }
      }
    layer.radii = Array.from({ length: count }, (_, i) => next[i % to]);
    if (layer.offsets) layer.offsets = Array.from({ length: count }, (_, i) => turns[i % to]);
  }
  section.slices = section.slices.filter((s) => s.radii.some((r) => r !== null));
  if (!section.slices.length) delete section.slices;
}
