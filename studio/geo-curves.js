import { slicePoints } from './slice-edit.js?v=2.0.6';

// Polar coordinates make both profiles editable as single-valued functions.
// The vertical profile uses cubic Béziers whose handles stay in monotone
// order on both axes. A narrow neck cannot overshoot or loop back on itself.
const DEG = Math.PI / 180;
const unit = (x) => Math.max(0, Math.min(1, x));
const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (a) => a - 360 * Math.floor(a / 360);

function tangent(left, right) {
  if (left * right <= 0) return 0;
  return (2 * left * right) / (left + right);
}

function control(profile, index, slope, distance) {
  const p = profile[index];
  const prev = profile[index - 1],
    next = profile[index + 1];
  let gradient = slope;
  if (p.type === 'smooth' && prev && next) {
    gradient = tangent((p.r - prev.r) / (p.z - prev.z), (next.r - p.r) / (next.z - p.z));
  } else if (p.type === 'sharp') {
    gradient = slope * (1.5 + 1.5 * p.curve);
  }
  // Clamp the *length*, not the direction, to retain smooth joins.
  const ratio = p.type === 'corner' ? 1 : ((distance > 0 ? p.above : p.below) ?? 1);
  const arm = Math.min(
    0.48,
    (0.06 + 0.41 * p.curve) * ratio,
    gradient ? 0.48 * Math.abs(slope / gradient) : 1
  );
  return { z: p.z + distance * arm, r: p.r + (gradient ? gradient * distance * arm : 0) };
}

function bezier(a, b, c, d, t) {
  const u = 1 - t;
  return u * u * u * a + 3 * t * u * (u * b + t * c) + t * t * t * d;
}

export function radiusAt(profile, z) {
  const last = profile.length - 1;
  if (z <= profile[0].z) return profile[0].r;
  if (z >= profile[last].z) return profile[last].r;
  let i = 0;
  while (z > profile[i + 1].z) i++;
  const a = profile[i],
    b = profile[i + 1];
  if (a.r === b.r || z === b.z) return b.r;
  const dz = b.z - a.z,
    slope = (b.r - a.r) / dz;
  const p = control(profile, i, slope, dz);
  const q = control(profile, i + 1, slope, -dz);
  // Invert strictly increasing z(t). Bisection is stable at very short handles.
  let lo = 0,
    hi = 1;
  for (let j = 0; j < 29; j++) {
    const mid = (lo + hi) / 2;
    if (bezier(a.z, p.z, q.z, b.z, mid) < z) lo = mid;
    else hi = mid;
  }
  return bezier(a.r, p.r, q.r, b.r, (lo + hi) / 2);
}

export function sectionInfluence(section, t) {
  const { mode, from, to } = section;
  if (mode === 'all') return 1;
  const u = unit((t - from) / (to - from));
  if (mode === 'rise') return smooth(u);
  if (mode === 'fall') return 1 - smooth(u);
  return smooth(1 - Math.abs(2 * u - 1));
}

// Radius of a regular polygon with true circular corner arcs. Equivalently,
// a (1 - rounding) polygon dilated by a disk of radius rounding.
function polygon(angle, count, rounding) {
  const half = Math.PI / count;
  const a = Math.abs(angle - 2 * half * Math.round(angle / (2 * half)));
  const center = 1 - rounding;
  const x = center + rounding * Math.cos(half);
  if (rounding && Math.tan(a) * x <= rounding * Math.sin(half)) {
    const y = center * Math.sin(a);
    return center * Math.cos(a) + Math.sqrt(Math.max(0, rounding * rounding - y * y));
  }
  return (center * Math.cos(half) + rounding) / Math.cos(half - a);
}

function pattern(section, angle) {
  const { kind, count, bulge, dip, round, sharp } = section;
  if (kind === 'polygon') return polygon(angle, count, round);
  if (kind !== 'flower' && kind !== 'wave') return 1;
  const u = unit(0.5 + 0.5 * Math.cos(count * angle));
  // Independent peaks and valleys. The fractional power tends towards a
  // pointed tip while keeping the tip and trough radii fixed.
  if (kind === 'wave') {
    return 1 + bulge * u ** (1 + 3 * sharp) - dip * (1 - u) ** (1 + 3 * round);
  }
  const petal = (1 - (1 - u) ** (1.15 - 0.65 * sharp)) ** (0.7 + 2 * sharp);
  const recess = (1 - u ** (0.55 + round)) ** (1.4 + 1.9 * (1 - round));
  return 1 + bulge * petal - dip * recess;
}

// Periodic, shape-preserving Hermite interpolation in *angle*, including the
// interval across 360°. A dragged control interpolates exactly at its angle.
export function multiplier(points, angle) {
  const n = points.length;
  if (!n) return 1;
  if (n === 1) return points[0].radius;
  if (angle < points[0].angle || angle >= points[0].angle + 360)
    angle = points[0].angle + wrap(angle - points[0].angle);
  let i = 0;
  while (i < n && points[i].angle <= angle) i++;
  const a = points[(i + n - 2) % n],
    b = points[(i + n - 1) % n];
  const c = points[i % n],
    d = points[(i + 1) % n];
  const length = wrap(c.angle - b.angle);
  const t = wrap(angle - b.angle) / length;
  const slope = (c.radius - b.radius) / length;
  const m0 = tangent((b.radius - a.radius) / wrap(b.angle - a.angle), slope);
  const m1 = tangent(slope, (d.radius - c.radius) / wrap(d.angle - c.angle));
  return b.radius + (c.radius - b.radius) * smooth(t) + length * t * (1 - t) * ((1 - t) * m0 - t * m1);
}

export function sectionAngle(section, localAngle, t) {
  const angle = localAngle + section.rotation + t * section.twist;
  const scale = section.scaleY ?? 1;
  if (scale === 1) return wrap(angle);
  return wrap(Math.atan2(scale * Math.sin(angle * DEG), Math.cos(angle * DEG)) / DEG);
}

export function sectionRadius(section, angle, t, slice = slicePoints(section, t)) {
  // Undo the world Y stretch first. The pattern, including rotation and
  // height effects, is defined in the original polar coordinate system.
  const scale = section.scaleY ?? 1;
  let stretch = 1;
  if (scale !== 1) {
    const x = Math.cos(angle * DEG),
      y = Math.sin(angle * DEG) / scale;
    stretch = 1 / Math.sqrt(x * x + y * y);
    angle = Math.atan2(y, x) / DEG;
  }
  const influence = sectionInfluence(section, t);
  if (!influence && !slice) return stretch;
  const local = wrap(angle - section.rotation - t * section.twist);
  // Local pulls work on the actual outer wall, even below a rim-only pattern.
  if (slice) stretch *= multiplier(slice, local);
  if (!influence) return stretch;
  const radians = local * DEG;
  const ellipse =
    section.aspect === 1
      ? 1
      : 1 / Math.sqrt(Math.cos(radians) ** 2 + (Math.sin(radians) / section.aspect) ** 2);
  const radius = ellipse * pattern(section, radians) * multiplier(section.points, local);
  return stretch * (1 + influence * (radius - 1));
}

export function footLimit(model) {
  const slice = slicePoints(model.section, 0);
  let smallest = Infinity;
  for (let angle = 0; angle < 360; angle += 0.5) {
    smallest = Math.min(smallest, sectionRadius(model.section, angle, 0, slice));
  }
  for (const p of [...model.section.points, ...(slice ?? [])]) {
    smallest = Math.min(
      smallest,
      sectionRadius(model.section, sectionAngle(model.section, p.angle, 0), 0, slice)
    );
  }
  // Leave an annulus under the body so no foot seam collapses to zero area.
  return Math.floor((2 * model.profile[0].r * smallest - 0.2) * 10) / 10;
}

// At a control angle the actual radius is offset + multiplier * gain.
// For partial height effects the offset can be nonzero, and the gain can
// disappear altogether. Use this mapping for both dragging and mm entry.
export function radialMetric(model, worldAngle, t, local = false) {
  const base = radiusAt(model.profile, model.profile.at(-1).z * t);
  if (local) {
    const gain = base * sectionRadius(model.section, worldAngle, t, null);
    return { offset: 0, gain, min: 0.55 * gain, max: 1.45 * gain };
  }
  const slice = slicePoints(model.section, t);
  const plain = { ...model.section, points: [] };
  const zero = { ...plain, points: [{ angle: 0, radius: 0 }] };
  const offset = base * sectionRadius(zero, worldAngle, t, slice);
  const gain = base * sectionRadius(plain, worldAngle, t, slice) - offset;
  return { offset, gain, min: offset + 0.55 * gain, max: offset + 1.45 * gain };
}
export function radialPosition(model, index, t, local = false) {
  const point = model.section.points[index];
  const edited = local ? slicePoints(model.section, t)?.[index] : null;
  const angle = sectionAngle(model.section, edited?.angle ?? point.angle, t);
  const metric = radialMetric(model, angle, t, local);
  const factor = local ? (edited?.radius ?? 1) : point.radius;
  return { ...metric, value: metric.offset + metric.gain * factor };
}
