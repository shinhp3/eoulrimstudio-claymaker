import { multiplier, radiusAt, sectionInfluence, sectionRadius } from './geo-curves.js?v=2.0.6';
import { slicePoints } from './slice-edit.js?v=2.0.6';

const rad = Math.PI / 180;
const wrap = (a) => a - Math.floor(a / 360) * 360;

// A rotating petal can reach its greatest X halfway up a vase, at an angle
// missed by *both* regular grids. Find the four support points of the design,
// then include those same angles and elevations in every settled mesh.
// In local polar coordinates, the pattern is independent of twist and Y scale.
export function supportSamples({ profile, section: s }) {
  const local = { ...s, slices: undefined, mode: 'all', rotation: 0, twist: 0, scaleY: 1 };
  const height = profile.at(-1).z;
  const constant = !s.slices && s.mode === 'all' && s.twist === 0;
  const per = Math.ceil(90 / s.count) * 2 * s.count;
  const da = 360 / per;
  const angles = Array.from({ length: per }, (_, i) => i * da);
  for (const p of s.points) if (s.slices || p.radius !== 1) angles.push(p.angle);
  for (const layer of s.slices ?? []) {
    if (!layer.offsets) continue;
    const controls = slicePoints(s, layer.at);
    layer.offsets.forEach((v, i) => {
      if (v) angles.push(controls[i].angle);
    });
  }
  const directions = angles.map((angle) => ({
    angle,
    x: Math.cos(rad * angle),
    y: Math.sin(rad * angle),
    delta: sectionRadius(local, angle, 1) - 1,
  }));

  // Include each knot, including very short segments, and the whole range
  // selected by the user. Keep the uniform sweep fine enough for winding.
  const cuts = new Set();
  const steps = Math.max(48, Math.ceil((Math.abs(s.twist) * s.count) / 36));
  if (constant) {
    const widest = profile.reduce((a, b) => (a.r >= b.r ? a : b));
    cuts.add(widest.z / height);
  } else {
    for (let i = 0; i <= steps; i++) cuts.add(i / steps);
    for (let i = 0; i < profile.length; i++) {
      const a = profile[i].z / height,
        b = (profile[i + 1]?.z ?? height) / height;
      for (let k = 0; k < 4; k++) cuts.add(a + ((b - a) * k) / 4);
    }
    if (s.mode !== 'all') for (let i = 0; i <= 16; i++) cuts.add(s.from + ((s.to - s.from) * i) / 16);
    for (const { at, reach } of s.slices ?? []) {
      for (let i = -2; i <= 2; i++) cuts.add(Math.max(0, Math.min(1, at + (reach * i) / 2)));
    }
  }

  const sweep = [...cuts]
    .sort((a, b) => a - b)
    .map((t) => {
      const r = radiusAt(profile, t * height),
        weight = sectionInfluence(s, t);
      const theta = (s.rotation + t * s.twist) * rad;
      const slice = slicePoints(s, t);
      const c = Math.cos(theta),
        u = Math.sin(theta);
      const axes = Array.from({ length: 4 }, () => ({ t, score: -Infinity, angle: 0 }));
      for (const p of directions) {
        const radius = r * (1 + weight * p.delta) * (slice ? multiplier(slice, p.angle) : 1);
        const x = radius * (c * p.x - u * p.y),
          y = radius * (u * p.x + c * p.y);
        if (x > axes[0].score) {
          axes[0].score = x;
          axes[0].angle = p.angle;
        }
        if (y > axes[1].score) {
          axes[1].score = y;
          axes[1].angle = p.angle;
        }
        if (-x > axes[2].score) {
          axes[2].score = -x;
          axes[2].angle = p.angle;
        }
        if (-y > axes[3].score) {
          axes[3].score = -y;
          axes[3].angle = p.angle;
        }
      }
      return axes;
    });

  function refine(hit, axis) {
    let best = hit;
    let stepA = da,
      stepT = constant ? 0 : 1 / steps;
    for (let n = 0; n < 15; n++) {
      const { angle, t } = best;
      const left = angle - stepA,
        right = angle + stepA;
      const samples = [left, angle, right].map((a) => [a, sectionRadius(local, a, 1) - 1]);
      const rows = constant ? [t] : [t - stepT, t, t + stepT];
      for (const f of rows) {
        if (f < 0 || f > 1) continue;
        const r = radiusAt(profile, f * height),
          weight = sectionInfluence(s, f);
        const base = s.rotation + f * s.twist - 90 * axis;
        const slice = slicePoints(s, f);
        for (const [a, delta] of samples) {
          const score =
            r *
            (1 + weight * delta) *
            (slice ? multiplier(slice, wrap(a)) : 1) *
            Math.cos(rad * (base + a));
          if (score > best.score + 1e-9) best = { angle: a, t: f, score };
        }
      }
      stepA *= 0.5;
      stepT *= 0.5;
    }
    return best;
  }

  return [0, 1, 2, 3].map((axis) => {
    const peaks = sweep
      .map((row) => row[axis])
      .filter(
        (p, i, all) =>
          p.score >= (all[i - 1]?.score ?? -Infinity) && p.score >= (all[i + 1]?.score ?? -Infinity)
      )
      .sort((a, b) => b.score - a.score);
    let best = refine(peaks[0], axis);
    for (let i = 1; i < Math.min(5, peaks.length) && peaks[i].score > best.score * 0.95; i++) {
      const candidate = refine(peaks[i], axis);
      if (candidate.score > best.score) best = candidate;
    }
    return { angle: wrap(best.angle + s.rotation + s.twist * best.t), z: best.t * height };
  });
}
