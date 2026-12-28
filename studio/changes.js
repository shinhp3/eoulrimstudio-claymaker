import { createModel } from './presets.js';
import { last, round, bounds } from './project.js';
import { buildMesh } from './geometry.js';

// Compare editable values to the recipe, not to the last automatic save.
// The reference measurements are computed once per preset, never per drag.
const recipes = new Map();
function reference(id) {
  if (!recipes.has(id)) {
    const model = createModel(id);
    recipes.set(id, { model, size: bounds(buildMesh(model)) });
  }
  return recipes.get(id);
}

const kindName = {
  circle: '원형',
  ellipse: '타원형',
  polygon: '다각형',
  flower: '꽃잎',
  wave: '물결',
  custom: '자유형',
};
const modeName = { all: '전체', rise: '위로', fall: '아래로', band: '중간' };
const typeName = { smooth: '부드럽게', sharp: '뾰족하게', corner: '꺾기' };
const lockName = { none: '자유', r: '좌우 고정', z: '높이 고정', both: '잠금' };
const value = (x, unit = '') => (typeof x === 'number' ? round(x) + unit : x);

// Insertions and deletions must not turn every following point into an edit.
// Match the ordered profiles by normalized height with the two endpoints fixed.
function corresponding(old, current) {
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
function commonScale(old, points, ids, key) {
  const ratios = points.flatMap((p, i) => (old[ids[i]]?.[key] ? [p[key] / old[ids[i]][key]] : []));
  const middle = ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)];
  const matches = ratios.filter((x) => Math.abs(x - middle) < 1e-7).length;
  return matches >= 2 && matches > ratios.length / 2 && Math.abs(middle - 1) > 1e-7 ? middle : 1;
}

export function changesFor(m, size) {
  const { model: base, size: original } = reference(m.preset);
  const s = m.section,
    b = base.section;
  const rows = [],
    linked = [];
  // Linked fields are marked next to their controls, but do not inflate the
  // edit counter (for example, changing a pattern can change the measured width).
  function add(tool, key, label, from, to, unit = '', index = null, related = false) {
    const old = value(from, unit),
      now = value(to, unit);
    if (old === now) return;
    (related ? linked : rows).push({ tool, key, label, old, now, index });
  }
  const ids = corresponding(base.profile, m.profile);
  const scaleR = commonScale(base.profile, m.profile, ids, 'r');
  const scaleZ = commonScale(base.profile, m.profile, ids, 'z');
  const dim = (key, title, from, to, related) =>
    add('dimensions', key, title, from, to, ' mm', null, related);
  dim('height', '전체 높이', original.height, size.height, scaleZ === 1);
  dim('width', '최대 너비', original.width, size.width, scaleR === 1);
  dim('depth', '최대 깊이', original.depth, size.depth, s.scaleY === b.scaleY);
  dim('wall', '벽 두께', base.wall, m.wall);
  dim('floor', '바닥 두께', base.floor, m.floor);
  dim('footH', '굽 높이', base.footH, m.footH);
  dim('footD', '굽 지름', base.footD, m.footD, round(base.footD * scaleR) === round(m.footD));
  dim('mouth', '입구 지름', last(base).r * 2, last(m).r * 2, true);
  dim('base', '바닥 지름', base.profile[0].r * 2, m.profile[0].r * 2, true);
  dim('inside', '내부 깊이', last(base).z - base.floor, last(m).z - m.floor, true);
  add('dimensions', 'color', '도자기 색상', base.color.toUpperCase(), m.color.toUpperCase());

  m.profile.forEach((p, i) => {
    const a = base.profile[ids[i]];
    const point = (key, title, from, to, unit = '', related = false) =>
      add('profile', key, i + 1 + '번 점 ' + title, from, to, unit, i, related);
    if (!a) {
      point('added', '추가', '없음', round(p.r) + ' / ' + round(p.z) + ' mm');
      return;
    }
    point('r', '반지름', a.r, p.r, ' mm', round(a.r * scaleR) === round(p.r));
    point('z', '높이', a.z, p.z, ' mm', round(a.z * scaleZ) === round(p.z));
    point('type', '모양', typeName[a.type], typeName[p.type]);
    point('lock', '이동 제한', lockName[a.lock], lockName[p.lock]);
    if (p.type !== 'corner') {
      point('curve', '곡률', a.curve * 100, p.curve * 100, '%');
      if (i) point('below', '아래 핸들', a.below * 100, p.below * 100, '%');
      if (i < m.profile.length - 1) point('above', '위 핸들', a.above * 100, p.above * 100, '%');
    }
  });
  base.profile.forEach((p, i) => {
    if (!ids.includes(i))
      add('profile', 'removed', i + 1 + '번 점 삭제', round(p.r) + ' / ' + round(p.z) + ' mm', '없음');
  });
  const section = (key, title, from, to, unit = '', i = null) =>
    add('section', key, title, from, to, unit, i);
  section('kind', '무늬', kindName[b.kind], kindName[s.kind]);
  // Values for inactive patterns stay in the project for later use. The
  // comparison only offers controls the current inspector can actually show.
  const repeat = !['circle', 'ellipse'].includes(s.kind);
  const petals = ['flower', 'wave'].includes(s.kind);
  if (repeat)
    section(
      'count',
      s.kind === 'polygon' ? '변 개수' : s.kind === 'flower' ? '꽃잎 수' : '반복 수',
      b.count,
      s.count,
      '개'
    );
  const percent = (key, title) => section(key, title, b[key] * 100, s[key] * 100, '%');
  if (petals) {
    percent('bulge', '돌출 정도');
    percent('sharp', '뾰족함');
    percent('dip', '오목한 깊이');
  }
  if (petals || s.kind === 'polygon') percent('round', s.kind === 'polygon' ? '모서리 둥글기' : '곡률');
  percent('aspect', '세로 / 가로 비율');
  section('rotation', '패턴 회전', b.rotation, s.rotation, '°');
  section('mode', '높이별 단면', modeName[b.mode], modeName[s.mode]);
  if (s.mode !== 'all') {
    percent('from', '시작 높이');
    percent('to', '끝 높이');
  }
  section('twist', '위로 비틀기', b.twist, s.twist, '°');
  section('symmetry', '대칭 편집', b.symmetry ? '켜짐' : '꺼짐', s.symmetry ? '켜짐' : '꺼짐');
  const n = s.points.length;
  const regularCount = repeat && s.symmetry ? s.count * (b.points.length / b.count) : b.points.length;
  if (n !== regularCount) section('points', '제어점 수', regularCount, n, '개');
  const group = s.symmetry ? n / s.count : n;
  s.points.slice(0, group).forEach((p, i) => {
    const title = i + 1 + '번 점' + (s.symmetry ? '과 대칭점' : '');
    section('radial', title + ' 배율', 100, p.radius * 100, '%', i);
    section('angle', title + ' 각도', (360 * i) / n, p.angle, '°', i);
  });
  return { rows, linked };
}
