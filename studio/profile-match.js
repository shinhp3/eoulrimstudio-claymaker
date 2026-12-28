// Insertions and deletions must not turn every following point into an edit.
// Match the ordered profiles by normalized height with the two endpoints fixed.
export function corresponding(old, current) {
  const n = old.length,
    m = current.length;
  if (n === m) return current.map((_, i) => i);
  const a = old.map((p) => p.z / old.at(-1).z);
  const b = current.map((p) => p.z / current.at(-1).z);
  const score = Array.from({ length: n }, () => Array(m).fill(Infinity));
  score[0][0] = 0;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < m - 1; j++) {
      if (!i && !j) continue;
      score[i][j] = Math.min(
        i && j ? score[i - 1][j - 1] + Math.abs(a[i] - b[j]) : Infinity,
        i ? score[i - 1][j] + 1 : Infinity,
        j ? score[i][j - 1] + 1 : Infinity
      );
    }
  }
  const ids = Array(m).fill(-1);
  ids[0] = 0;
  ids[m - 1] = n - 1;
  let i = n - 2,
    j = m - 2;
  while (i || j) {
    if (i && score[i][j] === score[i - 1][j] + 1) i--;
    else if (j && score[i][j] === score[i][j - 1] + 1) j--;
    else ids[j--] = i--;
  }
  return ids;
}

// One dimension edit scales many control points. Count it once, even if
// a user has subsequently moved an individual point.
export function commonScale(old, points, ids, key) {
  const ratios = points.flatMap((p, i) => (old[ids[i]]?.[key] ? [p[key] / old[ids[i]][key]] : []));
  const middle = ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)];
  const matches = ratios.filter((x) => Math.abs(x - middle) < 1e-7).length;
  return matches >= 2 && matches > ratios.length / 2 && Math.abs(middle - 1) > 1e-7 ? middle : 1;
}
