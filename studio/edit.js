import { last, clamp, movePoint, moveRadial, resizeRadials, mirrorRadials, chooseKind } from './project.js';
import { radialPosition } from './geo-curves.js';

export function edit(m, key, v, ui = {}, d) {
  const s = m.section,
    p = m.profile,
    h = last(m).z;
  const point = p[ui.front];
  switch (key) {
    case 'height': {
      const factor = (v - m.footH) / h;
      for (const a of p) a.z *= factor;
      break;
    }
    case 'width': {
      const factor = v / d.width;
      for (const a of p) a.r *= factor;
      if (m.footH) m.footD *= factor;
      break;
    }
    case 'depth':
      s.scaleY *= v / d.depth;
      if (s.scaleY < 0.25 || s.scaleY > 4) throw Error('깊이는 원래 단면의 25~400% 사이로 설정하세요.');
      break;
    case 'mouth':
      last(m).r = v / 2;
      break;
    case 'base':
      p[0].r = v / 2;
      break;
    case 'inside':
      m.floor = h - v;
      break;
    case 'wall':
    case 'floor':
    case 'footH':
    case 'footD':
    case 'color':
      m[key] = v;
      break;
    case 'r':
    case 'z':
      movePoint(m, ui.front, { [key]: v });
      break;
    case 'curve':
    case 'below':
    case 'above':
      point[key] = v / 100;
      break;
    case 'rotation':
    case 'twist':
      s[key] = v;
      break;
    case 'bulge':
    case 'dip':
    case 'sharp':
    case 'round':
    case 'aspect':
    case 'from':
    case 'to':
      s[key] = v / 100;
      break;
    case 'count':
      chooseKind(s, s.kind, Math.round(v));
      break;
    case 'points': {
      const n = s.symmetry
        ? clamp(Math.round(v / s.count), 1, Math.floor(64 / s.count)) * s.count
        : Math.round(v);
      resizeRadials(s, n);
      break;
    }
    case 'symmetry':
      s.symmetry = v;
      if (v) mirrorRadials(s);
      break;
    case 'radial':
      moveRadial(s, ui.top, v / 100);
      break;
    case 'radialMM': {
      const { offset, gain } = radialPosition(m, ui.top, ui.slice);
      if (gain < 0.01) throw Error('무늬가 적용된 높이에서 점을 움직여 주세요.');
      moveRadial(s, ui.top, (v - offset) / gain);
      break;
    }
    case 'angle':
      s.points[ui.top].angle = v;
      break;
    default:
      throw Error('알 수 없는 항목입니다.');
  }
}
export function setPattern(m, id) {
  const count = Number(id.slice(7)) || 7;
  if (id.startsWith('polygon')) chooseKind(m.section, 'polygon', count);
  else chooseKind(m.section, id, id === 'flower' ? 6 : id === 'wave' ? 8 : undefined);
}
