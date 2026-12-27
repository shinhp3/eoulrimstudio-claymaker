import { firstCollision } from './print-spatial.js';
import { measureWall } from './print-wall.js';

export function shrinkScale(percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent >= 100) {
    throw new Error('선형 수축률은 0% 이상, 100% 미만으로 입력해 주세요.');
  }
  return 1 / (1 - percent / 100);
}

function hashTable(items) {
  // Open addressing, with zero reserved for the empty slot.
  return new Uint32Array(2 ** Math.ceil(Math.log2(items * 1.6)));
}

function hash(a, b, c = 0) {
  let h = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  return h ^ (h >>> 15);
}

// Round exactly once, before welding, validation and normal calculation.
// A mesh that would collapse after STL float conversion must not slip by.
function coordinates(source, scale, clean) {
  const p = new Float32Array(source.length);
  const bits = new Uint32Array(p.buffer);
  const map = new Uint32Array(p.length / 3);
  const table = hashTable(map.length);
  let weldedVertices = 0;
  for (let j = 0; j < p.length; j += 3) {
    for (let k = j; k < j + 3; k++) {
      if (!Number.isFinite(source[k])) throw new Error('유효하지 않은 좌표입니다. 치수를 확인해 주세요.');
      p[k] = source[k] * scale;
      if (!Number.isFinite(p[k])) throw new Error('출력 크기가 너무 큽니다. 수축률과 치수를 줄여 주세요.');
      if (p[k] === 0) p[k] = 0; // normalise -0 for exact hashing
    }
    let slot = hash(bits[j], bits[j + 1], bits[j + 2]) & (table.length - 1);
    while (table[slot]) {
      const i = (table[slot] - 1) * 3;
      if (p[i] === p[j] && p[i + 1] === p[j + 1] && p[i + 2] === p[j + 2]) {
        if (!clean) throw new Error('정점이 겹칩니다. 높이와 제어점 간격을 확인해 주세요.');
        weldedVertices++;
        break;
      }
      slot = (slot + 1) & (table.length - 1);
    }
    if (!table[slot]) table[slot] = j / 3 + 1;
    map[j / 3] = table[slot] - 1;
  }
  return { p, map, weldedVertices };
}

function prepare(mesh, scale, clean) {
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('잘못된 출력 배율입니다.');
  const { positions, indices } = mesh || {};
  if (
    !positions?.length ||
    !indices?.length ||
    positions.length % 3 ||
    indices.length % 3 ||
    positions.length > 6000000 ||
    indices.length > 6000000
  ) {
    throw new Error('정점 또는 삼각형 데이터가 잘못되었습니다. 모델을 다시 생성해 주세요.');
  }
  const { p, map, weldedVertices } = coordinates(positions, scale, clean);
  const index = new Uint32Array(indices.length);
  const normals = new Float64Array(indices.length);
  const faces = hashTable(indices.length / 3);
  // A geometric cue for inspecting the Z-up print. This is independent of
  // the manifold check and of any slicer's printer/material support rules.
  const overhang = { faces: 0, projectedArea: 0, from: Infinity, to: 0 };
  let length = 0,
    volume6 = 0,
    area2 = 0;
  for (let j = 0; j < indices.length; j += 3) {
    for (let k = j; k < j + 3; k++) {
      if (!Number.isInteger(indices[k]) || indices[k] < 0 || indices[k] >= map.length) {
        throw new Error('연결되지 않은 정점이 있습니다. 형태를 다시 확인해 주세요.');
      }
    }
    const a = map[indices[j]],
      b = map[indices[j + 1]],
      c = map[indices[j + 2]];
    const u = 3 * a,
      v = 3 * b,
      w = 3 * c;
    const ux = p[v] - p[u],
      uy = p[v + 1] - p[u + 1],
      uz = p[v + 2] - p[u + 2];
    const vx = p[w] - p[u],
      vy = p[w + 1] - p[u + 1],
      vz = p[w + 2] - p[u + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const size = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!size && clean) continue;
    if (!(size > 1e-12)) throw new Error('면적이 너무 작은 삼각형이 있습니다. 제어점 간격을 넓혀 주세요.');

    // Only identical windings can be removed. A reversed coincident face
    // indicates an ambiguous sheet of zero thickness and blocks export.
    const lo = Math.min(a, b, c),
      hi = Math.max(a, b, c),
      mid = a + b + c - lo - hi;
    let slot = hash(lo, mid, hi) & (faces.length - 1);
    let duplicate = false;
    while (faces[slot]) {
      const i = faces[slot] - 1,
        x = index[i],
        y = index[i + 1],
        z = index[i + 2];
      if (Math.min(x, y, z) === lo && Math.max(x, y, z) === hi && x + y + z === a + b + c) {
        if (!clean || (a === x ? b !== y : a === y ? b !== z : b !== x)) {
          throw new Error('면이 겹칩니다. 오목한 깊이나 벽 두께를 줄여 주세요.');
        }
        duplicate = true;
        break;
      }
      slot = (slot + 1) & (faces.length - 1);
    }
    if (duplicate) continue;
    faces[slot] = length + 1;
    index[length] = a;
    index[length + 1] = b;
    index[length + 2] = c;
    normals[length] = nx / size;
    normals[length + 1] = ny / size;
    normals[length + 2] = nz / size;
    if (nz < -size * Math.SQRT1_2 && Math.max(p[u + 2], p[v + 2], p[w + 2]) > 0.001) {
      overhang.faces++;
      overhang.projectedArea -= nz / 2;
      overhang.from = Math.min(overhang.from, p[u + 2], p[v + 2], p[w + 2]);
      overhang.to = Math.max(overhang.to, p[u + 2], p[v + 2], p[w + 2]);
    }
    volume6 += nx * p[u] + ny * p[u + 1] + nz * p[u + 2];
    area2 += size;
    length += 3;
  }
  if (length < 12) throw new Error('닫힌 입체를 만들 수 없습니다. 벽과 바닥을 확인해 주세요.');
  return {
    p,
    ix: index.subarray(0, length),
    normals,
    weldedVertices,
    removedFaces: (indices.length - length) / 3,
    volume: volume6 / 6,
    overhang: overhang.faces ? overhang : null,
    area: area2 / 2,
  };
}

const next = (e) => (e % 3 === 2 ? e - 2 : e + 1);
function topology(p, ix) {
  // Invalid meshes may contain up to ix.length distinct boundary edges.
  const table = hashTable(ix.length);
  const twin = new Int32Array(ix.length).fill(-1);
  const first = new Int32Array(p.length / 3).fill(-1);
  const degree = new Uint32Array(first.length);
  let paired = 0;
  for (let e = 0; e < ix.length; ++e) {
    const a = ix[e],
      b = ix[next(e)];
    first[a] = e;
    degree[a]++;
    let slot = hash(Math.min(a, b), Math.max(a, b)) & (table.length - 1);
    while (table[slot]) {
      const other = table[slot] - 1;
      const c = ix[other],
        d = ix[next(other)];
      if (a === c && b === d) throw new Error('면 방향이 일치하지 않습니다. 형태나 두께를 조절해 주세요.');
      if (a === d && b === c) {
        if (twin[other] !== -1)
          throw new Error('한 모서리에 세 면 이상이 연결됩니다. 벽 두께를 줄여 주세요.');
        twin[e] = other;
        twin[other] = e;
        paired++;
        break;
      }
      slot = (slot + 1) & (table.length - 1);
    }
    if (!table[slot]) table[slot] = e + 1;
  }
  if (paired * 2 !== ix.length)
    throw new Error('표면이 닫히지 않았습니다. 입구와 바닥 두께를 확인해 주세요.');

  // Two triangles per edge alone misses a pinched (bow-tie) vertex.
  // Walking the incident half edges must yield exactly one cycle.
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  let vertices = 0;
  for (let i = 0; i < first.length; i++) {
    if (first[i] < 0) continue;
    vertices++;
    let e = first[i],
      count = 0;
    do {
      count++;
      e = next(twin[e]);
    } while (e !== first[i]);
    if (count !== degree[i])
      throw new Error('한 점에서 표면이 갈라집니다. 단면의 돌출이나 오목한 깊이를 줄여 주세요.');
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[3 * i + k]);
      max[k] = Math.max(max[k], p[3 * i + k]);
    }
  }
  // A pot, including its foot, must be one connected shell.
  const seen = new Uint8Array(ix.length / 3);
  const todo = new Uint32Array(seen.length);
  let count = 1;
  seen[0] = 1;
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const face = Math.floor(twin[3 * todo[i] + k] / 3);
      if (!seen[face]) {
        seen[face] = 1;
        todo[count++] = face;
      }
    }
  }
  if (count !== seen.length)
    throw new Error('기물이 여러 조각으로 분리됩니다. 굽과 바닥 연결을 확인해 주세요.');
  return { vertices, bounds: { width: max[0] - min[0], depth: max[1] - min[1], height: max[2] - min[2] } };
}

function check({ p, ix, normals, volume, area, weldedVertices, removedFaces }) {
  const info = topology(p, ix);
  const collision = firstCollision(p, ix, normals);
  if (collision) {
    const j = 3 * collision[0];
    const z = (p[3 * ix[j] + 2] + p[3 * ix[j + 1] + 2] + p[3 * ix[j + 2] + 2]) / 3;
    throw new Error(
      `높이 약 ${z.toFixed(2)} mm에서 면이 교차합니다. 돌출, 비틀림 또는 벽 두께를 줄여 주세요.`
    );
  }
  if (!(volume > 0) || !Number.isFinite(volume))
    throw new Error('기물의 안팎이 뒤집혔습니다. 벽 두께를 줄여 주세요.');
  return {
    ok: true,
    errors: [],
    volume,
    area,
    triangles: ix.length / 3,
    weldedVertices,
    removedFaces,
    ...info,
  };
}

function encode({ p, ix, normals }) {
  const buffer = new ArrayBuffer(84 + (ix.length / 3) * 50);
  const view = new DataView(buffer);
  new Uint8Array(buffer).set(new TextEncoder().encode('EOUL,RIM STUDIO | Clay Studio 2.0 | mm | Z up'));
  view.setUint32(80, ix.length / 3, true);
  let offset = 84;
  for (let j = 0; j < ix.length; j += 3) {
    for (let k = 0; k < 3; k++, offset += 4) view.setFloat32(offset, normals[j + k], true);
    for (let k = 0; k < 3; k++) {
      const i = ix[j + k] * 3;
      for (let d = 0; d < 3; d++, offset += 4) view.setFloat32(offset, p[i + d], true);
    }
    offset += 2; // attribute byte count, initially zero
  }
  return buffer;
}

function failure(error) {
  return { ok: false, errors: [error.message], volume: 0, buffer: null };
}

export function validateMesh(mesh) {
  try {
    return check(prepare(mesh, 1, false));
  } catch (error) {
    return failure(error);
  }
}

export function exportSTL(mesh, scale = 1) {
  try {
    const data = prepare(mesh, scale, true);
    const result = check(data);
    if (result.weldedVertices === 0 && result.removedFaces === 0) {
      Object.assign(result, measureWall({ ...mesh, positions: data.p, indices: data.ix }));
    }
    return { ...result, overhang: data.overhang, buffer: encode(data) };
  } catch (error) {
    return failure(error);
  }
}

export function binarySTL(mesh, scale = 1) {
  const result = exportSTL(mesh, scale);
  if (!result.ok) throw new Error(result.errors[0]);
  return result.buffer;
}
