import { makeTree } from './print-spatial.js';

// Squared distance to a finite triangle, including projections onto its
// edges and vertices. Work in the local frame of the test point.
function triangleDistance2(p, ia, ib, ic, x, y, z) {
  const ax = p[ia] - x,
    ay = p[ia + 1] - y,
    az = p[ia + 2] - z;
  const bx = p[ib] - x,
    by = p[ib + 1] - y,
    bz = p[ib + 2] - z;
  const cx = p[ic] - x,
    cy = p[ic + 1] - y,
    cz = p[ic + 2] - z;
  const ux = bx - ax,
    uy = by - ay,
    uz = bz - az;
  const vx = cx - ax,
    vy = cy - ay,
    vz = cz - az;
  const ua = -(ux * ax + uy * ay + uz * az),
    va = -(vx * ax + vy * ay + vz * az);
  if (ua <= 0 && va <= 0) return ax * ax + ay * ay + az * az;
  const ub = -(ux * bx + uy * by + uz * bz),
    vb = -(vx * bx + vy * by + vz * bz);
  if (ub >= 0 && vb <= ub) return bx * bx + by * by + bz * bz;
  const uc = -(ux * cx + uy * cy + uz * cz),
    vc = -(vx * cx + vy * cy + vz * cz);
  if (vc >= 0 && uc <= vc) return cx * cx + cy * cy + cz * cz;
  const a = ub * vc - vb * uc,
    b = uc * va - vc * ua,
    c = ua * vb - va * ub;
  let u, v;
  if (c <= 0 && ua >= 0 && ub <= 0) {
    u = ua / (ua - ub);
    v = 0;
  } else if (b <= 0 && va >= 0 && vc <= 0) {
    u = 0;
    v = va / (va - vc);
  } else if (a <= 0 && vb >= ub && uc >= vc) {
    v = (vb - ub) / (vb - ub + (uc - vc));
    u = 1 - v;
  } else {
    u = b / (a + b + c);
    v = c / (a + b + c);
  }
  const dx = ax + ux * u + vx * v,
    dy = ay + uy * u + vy * v,
    dz = az + uz * u + vz * v;
  return dx * dx + dy * dy + dz * dz;
}

function lowerBound(x, y, z, box, offset = 0) {
  const a = Math.max(box[offset] - x, 0, x - box[offset + 3]);
  const b = Math.max(box[offset + 1] - y, 0, y - box[offset + 4]);
  const c = Math.max(box[offset + 2] - z, 0, z - box[offset + 5]);
  return a * a + b * b + c * c;
}

// Sample actual inner vertices and triangle centres against the outside
// surface. Unlike horizontal radial differences, this captures sloping
// walls, concavities and twist. It is not a proof of minimum thickness.
export function measureWall(mesh, sampleLimit = 6000) {
  const { positions: p, indices: ix, ringSize, levels, floorIndex, innerStart } = mesh;
  if (!ringSize || !levels || !(floorIndex >= 0) || !innerStart) return {};
  const outerCount = 2 * ringSize * (levels.length - 1);
  const innerEnd = innerStart + (levels.length - floorIndex) * ringSize;
  if (!(outerCount > 0) || outerCount >= ix.length / 3 || innerEnd * 3 > p.length) return {};
  const { root, order, boxes } = makeTree(p, ix, outerCount);
  let min = Infinity,
    max = 0,
    samples = 0;
  function visit(node, x, y, z, best) {
    if (node.left) {
      let a = node.left,
        b = node.right;
      let da = lowerBound(x, y, z, a.bounds),
        db = lowerBound(x, y, z, b.bounds);
      if (da > db) {
        const tmp = a;
        a = b;
        b = tmp;
        const val = da;
        da = db;
        db = val;
      }
      if (da < best) best = visit(a, x, y, z, best);
      if (db < best) best = visit(b, x, y, z, best);
    } else {
      for (let i = node.start; i < node.end; i++) {
        const f = order[i];
        if (lowerBound(x, y, z, boxes, f * 6) >= best) continue;
        const j = 3 * f;
        best = Math.min(best, triangleDistance2(p, 3 * ix[j], 3 * ix[j + 1], 3 * ix[j + 2], x, y, z));
      }
    }
    return best;
  }
  function sample(x, y, z) {
    const distance = Math.sqrt(visit(root, x, y, z, Infinity));
    min = Math.min(min, distance);
    max = Math.max(max, distance);
    samples++;
  }
  const fraction = Math.min(1, sampleLimit / (3 * (innerEnd - innerStart) - 2 * ringSize));
  let remaining = 1 - fraction * 0.5;
  for (let i = innerStart; i < innerEnd; i++) {
    remaining += fraction;
    if (remaining >= 1) {
      sample(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
      remaining--;
    }
  }
  for (let j = 3 * outerCount; j < ix.length; j += 3) {
    const a = ix[j],
      b = ix[j + 1],
      c = ix[j + 2];
    if (Math.min(a, b, c) < innerStart || Math.max(a, b, c) >= innerEnd) continue;
    remaining += fraction;
    if (remaining < 1) continue;
    remaining--;
    sample(
      (p[3 * a] + p[3 * b] + p[3 * c]) / 3,
      (p[3 * a + 1] + p[3 * b + 1] + p[3 * c + 1]) / 3,
      (p[3 * a + 2] + p[3 * b + 2] + p[3 * c + 2]) / 3
    );
  }
  return { minSampledWall: min, maxSampledWall: max, samples };
}
