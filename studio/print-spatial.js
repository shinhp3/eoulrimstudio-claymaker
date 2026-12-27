// Collision checks use the same Float32 coordinates as the STL writer. All
// geometric predicates below run in double precision, in millimetres.
const EPS = 1e-9;

function overlaps(boxes, a, b) {
  return (
    boxes[a] <= boxes[b + 3] &&
    boxes[b] <= boxes[a + 3] &&
    boxes[a + 1] <= boxes[b + 4] &&
    boxes[b + 1] <= boxes[a + 4] &&
    boxes[a + 2] <= boxes[b + 5] &&
    boxes[b + 2] <= boxes[a + 5]
  );
}

// Split along the longest axis. Using centres keeps long cap triangles in
// just one leaf. The actual bounds always include all three corners.
export function makeTree(p, ix, count = ix.length / 3) {
  const order = new Uint32Array(count);
  const boxes = new Float32Array(6 * count);
  for (let f = 0; f < count; ++f) {
    order[f] = f;
    const a = ix[3 * f] * 3,
      b = ix[3 * f + 1] * 3,
      c = ix[3 * f + 2] * 3;
    for (let k = 0; k < 3; k++) {
      boxes[6 * f + k] = Math.min(p[a + k], p[b + k], p[c + k]);
      boxes[6 * f + k + 3] = Math.max(p[a + k], p[b + k], p[c + k]);
    }
  }
  function split(start, end, depth) {
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const j = order[i] * 6;
      for (let k = 0; k < 3; k++) {
        bounds[k] = Math.min(bounds[k], boxes[j + k]);
        bounds[k + 3] = Math.max(bounds[k + 3], boxes[j + k + 3]);
      }
    }
    const node = { start, end, bounds, left: null, right: null };
    if (end - start <= 8) return node;
    let axis = 0;
    for (let k = 1; k < 3; k++) {
      if (bounds[k + 3] - bounds[k] > bounds[axis + 3] - bounds[axis]) axis = k;
    }
    const pivot = bounds[axis] + bounds[axis + 3];
    let mid = start;
    for (let i = start; i < end; i++) {
      const j = order[i] * 6 + axis;
      if (boxes[j] + boxes[j + 3] < pivot) {
        const tmp = order[i];
        order[i] = order[mid];
        order[mid++] = tmp;
      }
    }
    if (mid === start || mid === end || depth > 32) mid = (start + end) >>> 1;
    node.left = split(start, mid, depth + 1);
    node.right = split(mid, end, depth + 1);
    return node;
  }
  return { root: split(0, count, 0), order, boxes };
}

function apart(a, b) {
  return a[3] < b[0] || a[0] > b[3] || a[4] < b[1] || a[1] > b[4] || a[5] < b[2] || a[2] > b[5];
}

function orient(p, a, b, x, y, u, v) {
  return (p[b + u] - p[a + u]) * (y - p[a + v]) - (p[b + v] - p[a + v]) * (x - p[a + u]);
}

function contains(p, a, b, c, x, y, u, v) {
  const d = orient(p, a, b, x, y, u, v);
  const e = orient(p, b, c, x, y, u, v);
  const f = orient(p, c, a, x, y, u, v);
  return (d <= EPS && e <= EPS && f <= EPS) || (d >= -EPS && e >= -EPS && f >= -EPS);
}

// Strict crossing in projected 2D. Endpoints and collinear overlaps are
// already handled by the inclusive point-in-triangle checks.
function crosses(p, a, b, c, d, u, v) {
  return (
    orient(p, a, b, p[c + u], p[c + v], u, v) * orient(p, a, b, p[d + u], p[d + v], u, v) < 0 &&
    orient(p, c, d, p[a + u], p[a + v], u, v) * orient(p, c, d, p[b + u], p[b + v], u, v) < 0
  );
}

function edgeCuts(p, a, b, c, d, e, da, db, u, v) {
  if (!((da < -EPS && db > EPS) || (db < -EPS && da > EPS))) return false;
  const t = da / (da - db);
  return contains(
    p,
    c,
    d,
    e,
    p[a + u] + t * (p[b + u] - p[a + u]),
    p[a + v] + t * (p[b + v] - p[a + v]),
    u,
    v
  );
}

function contact(p, a, b, c, d, e, f, da, db, dc, axis) {
  const u = (axis + 1) % 3,
    v = (axis + 2) % 3;
  // True topological neighbours are allowed to meet on their shared
  // vertices and edge, never beyond them.
  return (
    (a !== d &&
      a !== e &&
      a !== f &&
      Math.abs(da) <= EPS &&
      contains(p, d, e, f, p[a + u], p[a + v], u, v)) ||
    (b !== d &&
      b !== e &&
      b !== f &&
      Math.abs(db) <= EPS &&
      contains(p, d, e, f, p[b + u], p[b + v], u, v)) ||
    (c !== d &&
      c !== e &&
      c !== f &&
      Math.abs(dc) <= EPS &&
      contains(p, d, e, f, p[c + u], p[c + v], u, v)) ||
    edgeCuts(p, a, b, d, e, f, da, db, u, v) ||
    edgeCuts(p, b, c, d, e, f, db, dc, u, v) ||
    edgeCuts(p, c, a, d, e, f, dc, da, u, v)
  );
}

function distance(p, n, i, a, d) {
  return n[i] * (p[a] - p[d]) + n[i + 1] * (p[a + 1] - p[d + 1]) + n[i + 2] * (p[a + 2] - p[d + 2]);
}

function dominantAxis(n, i) {
  const x = Math.abs(n[i]),
    y = Math.abs(n[i + 1]),
    z = Math.abs(n[i + 2]);
  return x >= y && x >= z ? 0 : y >= z ? 1 : 2;
}

function intersects(p, ix, n, i, j) {
  const a = ix[i] * 3,
    b = ix[i + 1] * 3,
    c = ix[i + 2] * 3;
  const d = ix[j] * 3,
    e = ix[j + 1] * 3,
    f = ix[j + 2] * 3;
  const da = distance(p, n, j, a, d),
    db = distance(p, n, j, b, d),
    dc = distance(p, n, j, c, d);
  if (Math.min(da, db, dc) > EPS || Math.max(da, db, dc) < -EPS) return false;
  const dd = distance(p, n, i, d, a),
    de = distance(p, n, i, e, a),
    df = distance(p, n, i, f, a);
  if (Math.min(dd, de, df) > EPS || Math.max(dd, de, df) < -EPS) return false;
  const uv = dominantAxis(n, j);
  if (
    contact(p, a, b, c, d, e, f, da, db, dc, uv) ||
    contact(p, d, e, f, a, b, c, dd, de, df, dominantAxis(n, i))
  )
    return true;
  if (Math.max(Math.abs(da), Math.abs(db), Math.abs(dc)) > EPS) return false;
  const u = (uv + 1) % 3,
    v = (uv + 2) % 3;
  for (let k = i; k < i + 3; k++) {
    for (let l = j; l < j + 3; l++) {
      if (
        crosses(
          p,
          3 * ix[k],
          3 * ix[k === i + 2 ? i : k + 1],
          3 * ix[l],
          3 * ix[l === j + 2 ? j : l + 1],
          u,
          v
        )
      )
        return true;
    }
  }
  return false;
}

// BVH self-traversal visits each unordered pair at most once. Stop at the
// first failure so even a wholly folded shape can be corrected promptly.
export function firstCollision(positions, indices, normals) {
  const { root, order, boxes } = makeTree(positions, indices);
  function visit(a, b) {
    if (apart(a.bounds, b.bounds)) return null;
    if (a.left && a === b) {
      return visit(a.left, a.left) || visit(a.left, a.right) || visit(a.right, a.right);
    }
    if (a.left && (!b.left || a.end - a.start >= b.end - b.start)) {
      return visit(a.left, b) || visit(a.right, b);
    }
    if (b.left) return visit(a, b.left) || visit(a, b.right);
    for (let i = a.start; i < a.end; i++) {
      const f = order[i];
      for (let j = a === b ? i + 1 : b.start; j < b.end; j++) {
        const g = order[j];
        if (overlaps(boxes, 6 * f, 6 * g) && intersects(positions, indices, normals, 3 * f, 3 * g)) {
          return [f, g];
        }
      }
    }
    return null;
  }
  return visit(root, root);
}
