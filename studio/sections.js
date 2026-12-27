// Inspect the preview solid, in millimetres. No second wall model or
// screen-space approximation: use the very same nodes and strip diagonals.
export function verticalSection({ positions: p, ringSize: n, levels, floorIndex, innerStart }) {
  // The loft samples the two X axes at every level. Locate their columns
  // once; the same angular order also applies to the foot and the cavity.
  let plus = 0,
    minus = 0,
    lo = Infinity,
    hi = Infinity;
  for (let i = 0; i < n; i++) {
    const y = Math.abs(p[3 * i + 1]);
    if (p[3 * i] > 0 && y < hi) {
      plus = i;
      hi = y;
    }
    if (p[3 * i] < 0 && y < lo) {
      minus = i;
      lo = y;
    }
  }
  const at = (i) => [p[i * 3], p[i * 3 + 2]];
  const outer = levels.length,
    inner = outer - floorIndex;
  const side = (col) => [
    ...Array.from({ length: outer }, (_, j) => at(j * n + col)),
    ...Array.from({ length: inner }, (_, j) => at(innerStart + (inner - 1 - j) * n + col)),
  ];
  const outline = [...side(plus), ...side(minus).reverse()];
  const foot = innerStart + inner * n;
  if (foot + 4 * n + 2 === p.length / 3) {
    for (const j of [3, 2, 1, 0]) outline.push(at(foot + j * n + minus));
    for (const j of [0, 1, 2, 3]) outline.push(at(foot + j * n + plus));
  }
  return outline;
}

export function horizontalSection(mesh, z) {
  const { positions: p, ringSize: n, levels, innerStart, floorIndex } = mesh;
  if (z < levels[0] - 1e-6 || z > levels.at(-1) + 1e-6) return [];
  let j = 0;
  while (j + 1 < levels.length - 1 && levels[j + 1] < z) j++;
  const t = Math.max(0, Math.min(1, (z - levels[j]) / (levels[j + 1] - levels[j])));
  function trace(start) {
    const result = [];
    function push(a, b) {
      const u = 3 * (start + a),
        v = 3 * (start + n + b);
      result.push([p[u] + t * (p[v] - p[u]), p[u + 1] + t * (p[v + 1] - p[u + 1])]);
    }
    for (let i = 0; i < n; i++) {
      push(i, i);
      if (t > 0 && t < 1) push(i, (i + 1) % n);
    }
    return result;
  }
  const output = [trace(j * n)];
  if (z > levels[floorIndex]) output.push(trace(innerStart + (j - floorIndex) * n));
  return output;
}
