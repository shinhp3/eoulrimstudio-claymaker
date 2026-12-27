// Erode the outside wall by a ball of radius w. For each interior sample
// (theta,z), cast a horizontal ray from the axis and retain the FIRST contact
// with the expanded exterior triangles. In the ray's local frame this is
// the smallest x on (x, 0, z). Face planes, edge cylinders and vertex spheres
// cover all closest features, even at sharp corners, slopes and concavities.
// This selects the star-shaped cavity containing the axis and discards pockets.

function vertex(buf, start, end, levels, w2, x, y, z) {
  const r2 = w2 - y * y;
  if (r2 < 0) return;
  for (let j = start; j < end; ++j) {
    const dz = z - levels[j],
      h = r2 - dz * dz;
    if (h >= 0) buf[j] = Math.min(buf[j], x - Math.sqrt(h));
  }
}

function edge(buf, start, end, levels, w2, x, y, z, x1, y1, z1) {
  const dx = x1 - x,
    dy = y1 - y,
    dz = z1 - z;
  const v = dy * dy + dz * dz,
    l2 = v + dx * dx;
  if (v < 1e-20) return; // Edge parallel to ray. Its ends bound the contact.
  const inverse = 1 / v;
  for (let j = start; j < end; ++j) {
    const h = z - levels[j];
    const cross = y * dz - h * dy;
    const rr = w2 * v - cross * cross;
    if (rr < 0) continue;
    // Minimize x + t*dx - sqrt(w² - (y+t*dy)² - (h+t*dz)²).
    const u = -(y * dy + h * dz);
    const q = Math.sqrt(rr / l2);
    const t = u - dx * q;
    if (t >= 0 && t <= v) buf[j] = Math.min(buf[j], x + (u * dx - l2 * q) * inverse);
  }
}

// A, B are the horizontal base of the triangle. Its opposite vertex C may
// be above or below it. A contact in the face must project inside the triangle.
function face(buf, start, end, levels, w, ax, ay, az, bx, by, cx, cy, cz) {
  if (by <= ay) return; // Back-facing, or parallel to the ray.
  const invZ = 1 / (cz - az);
  const gy = (bx - ax) / (by - ay);
  const gz = (cx - ax - gy * (cy - ay)) * invZ;
  const norm = Math.sqrt(1 + gy * gy + gz * gz);
  const y = (-w * gy) / norm,
    zShift = (-w * gz) / norm;
  const origin = ax - ay * gy - w * norm;
  for (let j = start; j < end; ++j) {
    const h = levels[j] - az;
    const t = (h + zShift) * invZ;
    if (t < 0 || t > 1 || y < ay + t * (cy - ay) || y > by + t * (cy - by)) continue;
    buf[j] = Math.min(buf[j], origin + gz * h);
  }
}

// Constant circular sections have identical regular polygons on every row.
// In a plane normal to a polygon edge their projected radii are apothems.
function regularOffset(outer, n, levels, floorIndex, w, cosHalfStep) {
  const buf = new Float64Array(levels.length).fill(Infinity);
  for (let j = 0; j < levels.length; ++j) {
    const x = outer[j * n] * cosHalfStep;
    vertex(buf, floorIndex, levels.length, levels, w * w, x, 0, levels[j]);
    if (j > 0) {
      edge(
        buf,
        floorIndex,
        levels.length,
        levels,
        w * w,
        x,
        0,
        levels[j],
        outer[(j - 1) * n] * cosHalfStep,
        0,
        levels[j - 1]
      );
    }
  }
  const result = new Float64Array(outer.length);
  for (let j = floorIndex; j < levels.length; ++j) {
    result.fill(buf[j] / cosHalfStep, j * n, j * n + n);
  }
  return result;
}

export function offsetWall(outer, angles, levels, minima, floorIndex, w, circular) {
  const n = angles.length,
    turn = 2 * Math.PI;
  let maxStep = angles[0] + turn - angles[n - 1];
  for (let i = 1; i < n; ++i) maxStep = Math.max(maxStep, angles[i] - angles[i - 1]);
  const cosHalfStep = Math.cos(maxStep / 2);
  const minimum = Math.min(...minima) * cosHalfStep;
  if (minimum <= w + 0.05) {
    const z = levels[minima.indexOf(Math.min(...minima))];
    const max = Math.max(0, Math.floor((minimum - 0.06) * 10) / 10);
    throw new Error(
      `높이 ${z.toFixed(1)} mm 부근이 막힙니다. 이 구간을 넓히거나 벽을 ${max} mm 이하로 줄여 주세요.`
    );
  }
  if (circular) return regularOffset(outer, n, levels, floorIndex, w, cosHalfStep);

  const sin = new Float64Array(n),
    cos = new Float64Array(n);
  for (let i = 0; i < n; ++i) {
    sin[i] = Math.sin(angles[i]);
    cos[i] = Math.cos(angles[i]);
  }
  const buffers = Array.from({ length: n }, () => new Float64Array(levels.length).fill(Infinity));
  const last = levels.length - 1,
    w2 = w * w;
  let start = floorIndex,
    end = floorIndex;
  for (let j = 0; j < last; ++j) {
    const z0 = levels[j],
      z1 = levels[j + 1];
    while (start <= last && levels[start] < z0 - w) ++start;
    while (end <= last && levels[end] <= z1 + w) ++end;
    if (start >= end) continue;
    // Only nearby angles and elevations can influence this strip.
    const minR = Math.min(minima[j], minima[j + 1]) * cosHalfStep;
    const reach = Math.asin(w / minR);
    let lo = -n,
      hi = 0;
    for (let i = 0; i < n; ++i) {
      const next = (i + 1) % n;
      const right = next ? angles[next] : angles[0] + turn;
      while ((lo < 0 ? angles[lo + n] - turn : angles[lo]) < angles[i] - reach) ++lo;
      while ((hi >= n ? angles[hi - n] + turn : angles[hi]) <= right + reach) ++hi;
      const a = j * n + i,
        b = j * n + next;
      for (let k = lo; k < hi; ++k) {
        const ray = (k + n) % n,
          buf = buffers[ray];
        const x0 = cos[i] * cos[ray] + sin[i] * sin[ray],
          y0 = sin[i] * cos[ray] - cos[i] * sin[ray];
        const x1 = cos[next] * cos[ray] + sin[next] * sin[ray],
          y1 = sin[next] * cos[ray] - cos[next] * sin[ray];
        const ax = x0 * outer[a],
          ay = y0 * outer[a],
          bx = x1 * outer[b],
          by = y1 * outer[b];
        const cx = x1 * outer[b + n],
          cy = y1 * outer[b + n],
          dx = x0 * outer[a + n],
          dy = y0 * outer[a + n];
        // The shared diagonal is A-C. Each vertex and edge is visited once.
        vertex(buf, start, end, levels, w2, ax, ay, z0);
        edge(buf, start, end, levels, w2, ax, ay, z0, bx, by, z0);
        edge(buf, start, end, levels, w2, ax, ay, z0, dx, dy, z1);
        edge(buf, start, end, levels, w2, ax, ay, z0, cx, cy, z1);
        face(buf, start, end, levels, w, ax, ay, z0, bx, by, cx, cy, z1);
        face(buf, start, end, levels, w, dx, dy, z1, cx, cy, ax, ay, z0);
        if (j === last - 1) {
          vertex(buf, start, end, levels, w2, dx, dy, z1);
          edge(buf, start, end, levels, w2, dx, dy, z1, cx, cy, z1);
        }
      }
    }
  }
  const result = new Float64Array(outer.length);
  for (let i = 0; i < n; ++i) {
    for (let j = floorIndex; j <= last; ++j) result[j * n + i] = buffers[i][j];
  }
  return result;
}
