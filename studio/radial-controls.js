export const patternCounts = { polygon: 4, flower: 6, wave: 8 };

// Plain rings have no petal or side count to constrain the number of handles.
// Preserve the repeat group in existing projects where it fits. With four
// handles, link the opposite pair so either axis can be shaped independently.
const plain = (s) => s.kind === 'circle' || s.kind === 'ellipse';
export function pointStep(s) {
  return s.symmetry && !plain(s) ? s.count : 1;
}
export function repeats(s, n = s.points.length) {
  if (!s.symmetry) return 1;
  if (plain(s) && (n === 4 || n % s.count)) return n % 2 ? n : 2;
  return s.count;
}
export function groupSize(s) {
  return s.points.length / repeats(s);
}

// Keep the first point's index stable when it crosses 0°. Angles are
// unwrapped and ordered, including the interval from last back to first.
export function angleLimits(points, i, local = false) {
  const a = points[i].angle;
  const prev = i ? points[i - 1].angle : points.at(-1).angle - 360;
  const next = i + 1 < points.length ? points[i + 1].angle : points[0].angle + 360;
  // Separate neighbouring local shifts even when edited at different heights.
  const fraction = local ? 0.5 : 1;
  const left = Math.max(0, a - prev - 1) * fraction;
  const right = Math.max(0, next - a - 1) * fraction;
  return { min: Math.max(-180, a - left), max: Math.min(540, a + right) };
}

export function clampShift(points, i, shift) {
  if (!shift) return 0;
  const { min, max } = angleLimits(points, i, true);
  return Math.min(max - points[i].angle, Math.max(min - points[i].angle, shift));
}
