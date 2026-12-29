import { last, clamp, moveRadial, resizeRadials, mirrorRadials, chooseKind } from './project.js?v=2.0.6';
import { radialPosition, radialMetric, sectionAngle } from './geo-curves.js?v=2.0.6';
import { copySlices, sliceAt, slicePoints } from './slice-edit.js?v=2.0.6';
import { pointStep, groupSize, angleLimits, patternCounts } from './radial-controls.js?v=2.0.6';
import { moveFrontPoint } from './front-profile.js?v=2.0.6';
import { createModel } from './presets.js';
import { transferProfile } from './profile-transfer.js?v=2.0.6';

// Carry edits on both axes. An untouched oval plate must
// still switch to the circular mouth of a stock cup, and vice versa.
export function changePreset(model, id) {
  if (id === model.preset) return model;
  const source = createModel(model.preset);
  const next = createModel(id);
  transferProfile(model, source, next);
  const current = model.section;
  const defaults = source.section;
  // A depth measurement by itself adjusts scaleY, not the editable pattern.
  // Preserve its proportions when transferring a sculpted pattern, but don't
  // turn a stock cup oval just because a previous plate was resized.
  const keys = ['kind', 'count', 'aspect', 'rotation', 'twist', 'mode'];
  if (current.mode !== 'all') keys.push('from', 'to');
  if (current.kind === 'polygon') keys.push('round');
  if (current.kind === 'flower' || current.kind === 'wave') keys.push('round', 'dip', 'bulge', 'sharp');
  if (
    current.slices ||
    keys.some((k) => current[k] !== defaults[k]) ||
    current.points.length !== defaults.points.length ||
    current.points.some((p, i) => p.angle !== defaults.points[i].angle || p.radius !== 1)
  ) {
    next.section = { ...current, points: current.points.map((p) => ({ ...p })) };
    if (current.slices) next.section.slices = copySlices(current.slices);
  } else next.section.symmetry = current.symmetry;
  if (model.name !== source.name) next.name = model.name;
  return next;
}

function setPointAngle(s, i, angle) {
  const step = groupSize(s);
  const shift = angle - s.points[i].angle;
  for (let j = i % step; j < s.points.length; j += step) s.points[j].angle += shift;
}

// Convert the pointer ray back into the unscaled pattern plane. Keep the
// angular index stable across the 0° seam and never pass a neighbour.
export function dragTopPoint(model, i, { distance, angle }, t, reach) {
  const s = model.section;
  const a = (angle * Math.PI) / 180;
  const unscaled = (Math.atan2(Math.sin(a) / s.scaleY, Math.cos(a)) * 180) / Math.PI;
  const origin = s.points[i].angle;
  const initial = reach ? (slicePoints(s, t)?.[i].angle ?? origin) : origin;
  const diff = unscaled - s.rotation - s.twist * t - initial;
  const delta = diff - 360 * Math.round(diff / 360);
  const limits = angleLimits(s.points, i, !!reach);
  const target = clamp(initial + (Math.abs(delta) < 1e-8 ? 0 : delta), limits.min, limits.max);
  const shift = target - origin;
  if (!reach) setPointAngle(s, i, target);
  const ray = sectionAngle(s, target, t);
  const { offset, gain } = radialMetric(model, ray, t, !!reach);
  if (gain < 0.01) throw Error('무늬가 적용된 높이에서 점을 움직여 주세요.');
  moveRadial(s, i, (distance - offset) / gain, t, reach, shift);
}

export function edit(m, key, v, ui = {}, d, mesh) {
  const s = m.section,
    p = m.profile,
    h = last(m).z;
  const point = p[ui.front];
  switch (key) {
    case 'height': {
      const factor = (v - m.footH) / h;
      for (const a of p) a.z *= factor;
      break;
    }
    case 'width': {
      const factor = v / d.width;
      for (const a of p) a.r *= factor;
      if (m.footH) m.footD *= factor;
      break;
    }
    case 'depth':
      s.scaleY *= v / d.depth;
      if (s.scaleY < 0.25 || s.scaleY > 4) throw Error('깊이는 원래 단면의 25~400% 사이로 설정하세요.');
      break;
    case 'mouth':
      last(m).r = v / 2;
      break;
    case 'base':
      p[0].r = v / 2;
      break;
    case 'inside':
      m.floor = h - v;
      break;
    case 'wall':
    case 'floor':
    case 'footH':
    case 'footD':
    case 'color':
      m[key] = v;
      break;
    case 'r':
    case 'z':
      moveFrontPoint(m, ui.front, { [key]: v }, ui.cut ?? true, mesh);
      break;
    case 'curve':
    case 'below':
    case 'above':
      point[key] = v / 100;
      break;
    case 'rotation':
    case 'twist':
      s[key] = v;
      break;
    case 'bulge':
    case 'dip':
    case 'sharp':
    case 'round':
    case 'aspect':
    case 'from':
    case 'to':
      s[key] = v / 100;
      break;
    case 'count':
      chooseKind(s, s.kind, Math.round(v));
      break;
    case 'points': {
      const step = pointStep(s);
      const n =
        step > 1
          ? clamp(Math.round(v / step), 1, Math.floor(64 / step)) * step
          : clamp(Math.round(v), 3, 64);
      if (n !== s.points.length) resizeRadials(s, n);
      break;
    }
    case 'symmetry': {
      const active = s.points[ui.top];
      const count = s.points.length;
      const radius = active?.radius;
      const turn = active && active.angle - (ui.top * 360) / count;
      const slice = (ui.reach ?? ui.brush) === 0 ? null : sliceAt(s, ui.slice);
      const local = slice?.radii[ui.top];
      s.symmetry = v;
      if (v) {
        mirrorRadials(s);
        // When re-linking, the point just shaped by hand is the reference,
        // even if it wasn't a member of the first repeating segment.
        if (active) {
          ui.top = Math.round((ui.top * s.points.length) / count) % s.points.length;
          if (turn !== undefined) {
            const { min, max } = angleLimits(s.points, ui.top);
            setPointAngle(s, ui.top, clamp((ui.top * 360) / s.points.length + turn, min, max));
          }
          moveRadial(s, ui.top, radius);
          // Re-link the selected height without rewriting free edits elsewhere.
          if (local != null) moveRadial(s, ui.top, local, slice.at, slice.reach);
        }
      }
      break;
    }
    case 'radial':
      moveRadial(s, ui.top, v / 100, ui.slice, ui.reach);
      break;
    case 'radialMM': {
      const { offset, gain } = radialPosition(m, ui.top, ui.slice, !!ui.reach);
      if (gain < 0.01) throw Error('무늬가 적용된 높이에서 점을 움직여 주세요.');
      moveRadial(s, ui.top, (v - offset) / gain, ui.slice, ui.reach);
      break;
    }
    case 'angle': {
      const current = s.points[ui.top];
      if (ui.reach) {
        const radius = slicePoints(s, ui.slice)?.[ui.top].radius ?? 1;
        moveRadial(s, ui.top, radius, ui.slice, ui.reach, v - current.angle);
      } else setPointAngle(s, ui.top, v);
      break;
    }
    default:
      throw Error('알 수 없는 항목입니다.');
  }
}
export function setPattern(m, id) {
  const kind = id.startsWith('polygon') ? 'polygon' : id;
  const sides = kind === 'polygon' && Number(id.slice(7));
  chooseKind(m.section, kind, sides || patternCounts[kind]);
}
