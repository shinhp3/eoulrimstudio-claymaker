import { sectionRadius } from './geo-curves.js?v=2.0.6';
import { movePoint } from './project.js?v=2.0.6';
import { verticalSection } from './sections.js';
import { slicePoints } from './slice-edit.js?v=2.0.6';

// A profile radius is the input to the loft. Its displayed X coordinate
// depends on the horizontal shape at that particular height.
const outlines = new WeakMap();

export function frontOutline(mesh, cut) {
  let cache = outlines.get(mesh);
  if (!cache) outlines.set(mesh, (cache = {}));
  const key = cut ? 'cut' : 'silhouette';
  if (cache[key]) return cache[key];
  const { levels, positions, ringSize: n } = mesh;
  const surface = cut ? verticalSection(mesh) : null;
  // Both outer and inner walls precede the optional foot in verticalSection.
  const innerLevels = levels.length - mesh.floorIndex;
  const lastWall = 2 * (levels.length + innerLevels) - 1;
  const right = [],
    left = [];
  let minX = Infinity,
    maxX = -Infinity,
    minRight = Infinity;
  for (let j = 0; j < levels.length; j++) {
    let lo = Infinity,
      hi = -Infinity;
    if (cut) {
      hi = surface[j][0];
      // The cut follows the right wall up, then the cavity and left wall down.
      lo = surface[lastWall - j][0];
    } else {
      // The visible extrema of a twisted or asymmetric ring need not lie
      // on the X axis or opposite one another.
      for (let i = j * n * 3; i < (j + 1) * n * 3; i += 3) {
        lo = Math.min(lo, positions[i]);
        hi = Math.max(hi, positions[i]);
      }
    }
    right.push([hi, levels[j]]);
    left.push([lo, levels[j]]);
    minRight = Math.min(minRight, hi);
    maxX = Math.max(maxX, hi);
    minX = Math.min(minX, lo);
  }
  // Profile knots are sampled in the mesh. Interpolate if a knot coincides
  // with a nearby floor or pattern boundary merged by the sampler.
  function at(z) {
    let a = 0,
      b = levels.length - 1;
    while (b - a > 1) {
      const mid = (a + b) >> 1;
      if (levels[mid] <= z) a = mid;
      else b = mid;
    }
    const t = Math.max(0, Math.min(1, (z - levels[a]) / (levels[b] - levels[a])));
    return right[a][0] + t * (right[b][0] - right[a][0]);
  }
  return (cache[key] = { left, right, minX, maxX, minRight, surface, at });
}

// At any height a change of base radius scales the complete ring. Reuse
// the preview's rays, including off-grid control angles, for its silhouette.
function frontFactor(section, t, cut, mesh) {
  if (cut) return sectionRadius(section, 0, t);
  const slice = slicePoints(section, t);
  const p = mesh.positions;
  let factor = 0;
  for (let i = 0; i < mesh.ringSize * 3; i += 3) {
    if (p[i] <= 0) continue;
    const angle = Math.atan2(p[i + 1], p[i]);
    factor = Math.max(factor, Math.cos(angle) * sectionRadius(section, (angle * 180) / Math.PI, t, slice));
  }
  return factor;
}

export function moveFrontPoint(model, index, values, cut, mesh) {
  const p = model.profile[index];
  // Resolve locks, neighbours and height limits before inverting X. Moving
  // the lip also changes the reference height for a twist or a partial band.
  if ('z' in values) movePoint(model, index, { z: values.z });
  if ('r' in values) {
    const t = p.z / model.profile.at(-1).z;
    const factor = frontFactor(model.section, t, cut, mesh);
    movePoint(model, index, { r: values.r / factor });
  }
}
