import { icon } from './icons.js?v=2.0.3';
import { presets, categories } from './presets.js';
import { last, round, locks, types, modes } from './project.js';
import { footLimit } from './geometry.js';
import { radialPosition } from './geo-curves.js';

export const label = {
  perspective: '3D 보기',
  front: '정면',
  top: '윗면',
  presets: '프리셋',
  profile: '형태 편집',
  section: '수평 단면',
  dimensions: '치수 설정',
  export: '내보내기',
};
export const tools = ['presets', 'profile', 'section', 'dimensions', 'export'];
const colors = [
  ['#f4eee3', '백자'],
  ['#e2cfaf', '모래'],
  ['#b8c9bf', '청자'],
  ['#9eaabb', '청회'],
  ['#c88c71', '테라코타'],
  ['#575654', '먹색'],
];
export const colorName = (hex) => colors.find(([color]) => color === hex.toLowerCase())?.[1];
const heading = (name, aside = '') => `<h2>${name}${aside}</h2>`;
const block = (title, body, open = false) =>
  `<details ${open ? 'open' : ''}><summary>${title}${icon('down')}</summary>${body}</details>`;
const disabled = (state) => (state ? 'disabled' : '');
export const button = (act, text, ico = '', cls = '', extra = '') =>
  `<button data-act="${act}" class="${cls}" ${extra}>${ico ? icon(ico) : ''}${text}</button>`;
const options = (key, keys, labels, current) =>
  `<div class="options">${keys.map((k, i) => button(key + ':' + k, labels[i], '', '', `aria-pressed="${current === k}"`)).join('')}</div>`;
function num(key, title, value, min, max, step = 0.1, unit = 'mm', locked = false, slider = true) {
  // Keep a plate's typical 15–35 mm heights accessible to a fingertip.
  // The adjacent number input always retains the full engineering range.
  const span = {
    height: Math.max(50, Math.ceil(value / 100) * 150),
    width: Math.ceil(value / 100) * 140,
    depth: Math.ceil(value / 100) * 140,
    wall: 12,
    floor: 16,
    footH: 30,
  }[key];
  const rail = span
    ? Math.min(max, Math.max(value <= 45 && key === 'height' ? 60 : span, Math.ceil(value)))
    : max;
  return `<div class="field"><label for="num-${key}">${title}</label><span class="value">
    <input id="num-${key}" data-key="${key}" type="number" inputmode="${min < 0 ? 'decimal' : step === 1 ? 'numeric' : 'decimal'}" min="${min}" max="${max}" value="${round(value)}" step="any" ${disabled(locked)}><small>${unit}</small></span>
    ${slider ? `<input aria-label="${title} 조절" type="range" min="${min}" max="${rail}" step="${step}" data-key="${key}" value="${round(value)}" ${disabled(locked)}>` : ''}</div>`;
}
export function gallery(category, preset) {
  const cats = categories
    .map((title, i) => button('category:' + i, title, '', '', `aria-pressed="${category === i}"`))
    .join('');
  const tiles = presets
    .map((p, i) =>
      p.category !== categories[category]
        ? ''
        : button(
            'preset:' + p.id,
            `
    <span class="thumb" style="background-position:${((i % 4) * 100) / 3}% ${(category * 100) / 3}%">
      ${p.id === preset ? icon('check') : ''}
    </span><span>${p.name}</span>`,
            '',
            'tile',
            `aria-pressed="${p.id === preset}"`
          )
    )
    .join('');
  return `<section class="gallery">${heading('프리셋')}<div class="categories">${cats}</div><div class="tiles">${tiles}</div></section>`;
}
export function toolList(active, mobile = false) {
  if (mobile)
    return tools
      .map((k) => button('tool:' + k, label[k], k, '', `aria-pressed="${k === active}"`))
      .join('');
  return (
    heading(
      '편집 도구',
      button('changes', '<span>수정 내역</span>' + icon('next'), '', 'changes', 'aria-haspopup="dialog"')
    ) +
    tools
      .slice(1, 4)
      .map((k) => button('tool:' + k, label[k] + icon('next'), k, 'row', `aria-pressed="${active === k}"`))
      .join('')
  );
}
function detailsPanel(m, d) {
  const h = last(m).z,
    s = m.section;
  const circular =
    s.kind === 'circle' && s.aspect === 1 && s.scaleY === 1 && s.points.every((p) => p.radius === 1);
  const tone = colorName(m.color) || '직접 선택';
  const palette = colors
    .map(([c, n]) =>
      button(
        'color:' + c,
        c === m.color ? icon('check') : '',
        '',
        'swatch',
        `style="background:${c}" aria-label="${n}" title="${n}" aria-pressed="${c === m.color}"`
      )
    )
    .join('');
  return `<section>${heading('기본 치수', '<span class="unit">mm</span>')}
      ${num('height', '전체 높이', d.height, m.footH + m.floor + 1, 600 + m.footH)}
      ${num('width', circular ? '최대 지름' : '최대 너비', d.width, 10, Math.max(600, Math.ceil(d.width)))}
      ${circular ? '' : num('depth', '최대 깊이', d.depth, 10, Math.max(600, Math.ceil(d.depth)))}
      ${num('wall', '벽 두께', m.wall, 0.6, 30)}
      ${num('floor', '바닥 두께', m.floor, 0.6, Math.min(100, h - 1))}
      ${block(
        '세부 치수',
        `
        ${num('mouth', circular ? '입구 외경' : '입구 기준 지름', last(m).r * 2, 4, 700)}
        ${num('base', circular ? '바닥 외경' : '바닥 기준 지름', m.profile[0].r * 2, 4, 700)}
        ${num('inside', '내부 깊이', h - m.floor, Math.max(1, h - 100), h - 0.6)}
        ${num('footH', '굽 높이', m.footH, 0, 80)}
        ${num('footD', '굽 지름', Math.min(m.footD, footLimit(m)), 2, Math.max(2, footLimit(m)), 0.1, 'mm', !m.footH)}
        <p>굽 높이는 전체 높이에 더해집니다. 내부 깊이는 바닥 두께와 연동됩니다.${circular ? '' : ' 기준 지름은 무늬를 적용하기 전의 정면 지름입니다.'}</p>`
      )}
    </section>
    <section class="material">${heading('도자기 색상', `<span class="tone">${tone}</span>`)}
      <div class="colors">${palette}<label class="custom" title="색상 직접 선택">${icon('plus')}<input type="color" aria-label="색상 직접 선택" data-key="color" value="${m.color}"></label></div>
    </section>`;
}
function frontPanel(m, i) {
  const p = m.profile,
    a = p[i],
    atEnd = i <= 0 || i === p.length - 1;
  return `<section>${heading('형태 편집', button('tool:dimensions', '치수 설정', 'dimensions', 'subtle'))}
    <div class="pair">${button('add', '점 추가', 'plus', 'outline')}${button('remove', '점 삭제', 'trash', 'outline', disabled(atEnd || p.length <= 3 || a?.lock !== 'none'))}</div>
    ${
      !a
        ? '<p>정면의 점을 선택해 위아래 또는 좌우로 옮겨 보세요. 점을 추가하면 가장 긴 구간을 나눕니다.</p>'
        : `
      <div class="step">${button('select:' + Math.max(0, i - 1), '‹', '', '', disabled(!i))}<b>제어점 ${i + 1} / ${p.length}</b>${button('select:' + Math.min(p.length - 1, i + 1), '›', '', '', disabled(i === p.length - 1))}</div>
      ${num('r', '반지름', a.r, 2, 350, 0.1, 'mm', ['both', 'r'].includes(a.lock), false)}
      ${num('z', '높이', a.z, i ? round(Math.max(p[i - 1].z + 0.2, i === p.length - 1 ? m.floor + 1 : 0)) : 0, i === p.length - 1 ? 600 : round(p[i + 1].z - 0.2), 0.1, 'mm', !i || ['both', 'z'].includes(a.lock), false)}
      <h3>점 모양</h3>${options('type', types, ['부드럽게', '뾰족하게', '꺾기'], a.type)}
      ${a.type !== 'corner' ? num('curve', '곡률', a.curve * 100, 0, 100, 1, '%') : ''}
      ${block('이동 제한', options('lock', locks, ['자유', '좌우 고정', '높이 고정', '잠금'], a.lock), a.lock !== 'none')}
      ${
        a.type === 'corner'
          ? ''
          : block(
              '고급 곡선 편집',
              (i > 0 ? num('below', '아래쪽 핸들', a.below * 100, 10, 125, 1, '%') : '') +
                (i < p.length - 1 ? num('above', '위쪽 핸들', a.above * 100, 10, 125, 1, '%') : '') +
                '<p>곡률을 기준으로 위아래 구간의 핸들 길이를 바꿉니다. 곡선이 접히지 않도록 길이가 자동 제한됩니다.</p>'
            )
      }
      <p>높이는 굽 위 밑면부터 잽니다. 바닥은 높이 0에 고정됩니다. 점 추가는 선택한 점 옆 구간을 나눕니다.</p>`
    }
    </section>`;
}
function topPanel(m, i, slice) {
  const s = m.section,
    p = s.points[i],
    n = s.points.length,
    poly = s.kind === 'polygon';
  const patterns = [
    ['circle', '원형'],
    ['ellipse', '타원형'],
    ['polygon3', '삼각형'],
    ['polygon4', '사각형'],
    ['polygon5', '오각형'],
    ['polygon6', '육각형'],
    ['polygon', '다각형'],
    ['flower', '꽃잎'],
    ['wave', '물결'],
    ['custom', '자유형'],
  ];
  const selected = poly && s.count <= 6 ? 'polygon' + s.count : s.kind;
  const metric = p ? radialPosition(m, i, slice) : null;
  const advanced = `
    <label class="check"><input data-key="symmetry" type="checkbox" ${s.symmetry ? 'checked' : ''}> 대칭 편집</label>
    ${num('points', '제어점 수', n, s.symmetry ? s.count : 3, s.symmetry ? Math.floor(64 / s.count) * s.count : 64, s.symmetry ? s.count : 1, '개')}
    ${p ? num('radialMM', '선택한 점의 반지름', metric.value, round(metric.min), round(metric.max), 0.1, 'mm', metric.gain < 0.01, false) + num('radial', '선택한 점의 배율', p.radius * 100, 55, 145, 0.1, '%') : '<p>윗면에서 점을 선택하면 반지름과 배율을 조절할 수 있어요.</p>'}
    ${!s.symmetry && p ? num('angle', '선택한 점의 각도', p.angle, i ? round(s.points[i - 1].angle + 1) : 0, i === n - 1 ? 359 : round(s.points[i + 1].angle - 1), 0.1, '°') : ''}
    <p>대칭 편집을 켜면 첫 구간의 점을 반복합니다. 끄면 각 점을 따로 움직일 수 있습니다.</p>`;
  const layers = `
    ${options('mode', modes, ['전체', '위로', '아래로', '중간'], s.mode)}
    ${s.mode === 'all' ? '' : num('from', '시작 높이', 100 * s.from, 0, round(100 * s.to - 5), 1, '%') + num('to', '끝 높이', 100 * s.to, round(100 * s.from + 5), 100, 1, '%')}
    ${num('twist', '위로 비틀기', s.twist, -180, 180, 1, '°')}
    ${num('slice', '보는 높이', 100 * slice, 0, 100, 1, '%')}
    <p>선택한 높이의 단면을 표시합니다. 점을 옮기면 설정한 범위에 따라 같은 무늬가 변합니다.</p>`;
  return `<section>${heading('수평 단면', button('tool:dimensions', '치수 설정', 'dimensions', 'subtle'))}
    <div class="patterns">${patterns.map(([k, t]) => button('kind:' + k, t, '', '', `aria-pressed="${selected === k}"`)).join('')}</div>
    ${s.kind === 'circle' || s.kind === 'ellipse' ? '' : num('count', poly ? '변 개수' : s.kind === 'flower' ? '꽃잎 수' : '반복 수', s.count, 3, 16, 1, '개')}
    ${['flower', 'wave'].includes(s.kind) ? num('bulge', '돌출 정도', s.bulge * 100, 0, 35, 1, '%') + num('sharp', '뾰족함', s.sharp * 100, 0, 100, 1, '%') + num('dip', '오목한 깊이', s.dip * 100, 0, 35, 1, '%') : ''}
    ${['polygon', 'flower', 'wave'].includes(s.kind) ? num('round', poly ? '모서리 둥글기' : '곡률', s.round * 100, 0, 100, 1, '%') : ''}
    ${num('aspect', '세로 / 가로 비율', s.aspect * 100, 40, 160, 1, '%')}
    ${num('rotation', '패턴 회전', s.rotation, -180, 180, 1, '°')}
    ${block('대칭 및 제어점', advanced, s.kind === 'custom')}
    ${block('높이별 단면', layers, s.mode !== 'all')}
    </section>`;
}
export function panel(m, d, ui) {
  if (ui.tool === 'profile') return frontPanel(m, ui.front);
  if (ui.tool === 'section') return topPanel(m, ui.top, ui.slice);
  if (ui.tool === 'presets') return gallery(ui.category, m.preset);
  return detailsPanel(m, d);
}
