import { radiusAt, sectionRadius, sectionAngle } from './geometry.js?v=2.0.6';
import { horizontalSection as horizontalCut } from './sections.js';
import { slicePoints } from './slice-edit.js?v=2.0.6';
import { groupSize } from './radial-controls.js?v=2.0.6';
import { frontOutline } from './front-profile.js?v=2.0.6';

const tau = Math.PI * 2;
const accent = '#aa5839';
const ink = '#605951';
const paper = '#fffdf9';
const mm = (value) => Number(value.toFixed(1)) + ' mm';

function line(ctx, path, color, width = 1, dashed = false, fill = '') {
  ctx.beginPath();
  for (const [x, y] of path) ctx.lineTo(x, y);
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  if (dashed) ctx.setLineDash([4, 5]);
  ctx.stroke();
  if (dashed) ctx.setLineDash([]);
}

function label(ctx, x, y, text, color = ink, bg = '#f7f5f0', vertical = false) {
  ctx.save();
  ctx.translate(x, y);
  if (vertical) ctx.rotate(-Math.PI / 2);
  ctx.font = '600 12px Pretendard, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 16;
  ctx.fillStyle = bg;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-w / 2, -11, w, 22, 5);
  else ctx.rect(-w / 2, -11, w, 22);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function guides(ctx, { w, h, x, y, scale }, grid, front) {
  if (grid) {
    let d = 10 * scale;
    while (d < 14) d *= 2;
    while (d > 34) d /= 2;
    for (let a = x % d; a < w; a += d)
      line(
        ctx,
        [
          [a, 0],
          [a, h],
        ],
        '#554b3814'
      );
    for (let b = y % d; b < h; b += d)
      line(
        ctx,
        [
          [0, b],
          [w, b],
        ],
        '#554b3814'
      );
  }
  line(
    ctx,
    [
      [x, 0],
      [x, h],
    ],
    '#74665873',
    1,
    true
  );
  line(
    ctx,
    [
      [0, y],
      [w, y],
    ],
    '#74665873',
    1,
    !front
  );
}

function dimensions(ctx, rig, left, right, top, bottom, note) {
  const { scale, w, h } = rig;
  const dx = right - left;
  const dy = bottom - top;
  const x = left - Math.min(34, w * 0.08);
  const y = bottom + Math.min(30, h * 0.063);
  // On a raised phone sheet there isn't room for three independent labels.
  // The empty space between the two floating tools is offset to the right.
  const compact = rig.view === 'top' && dy <= 70;
  const pair = () => Number((dx / scale).toFixed(1)) + ' × ' + mm(dy / scale);
  if (rig.view === 'top' && h < 275) {
    const center = w / 2 + (w <= 440 ? 43 : 0);
    label(ctx, center, h - 39, pair());
    label(ctx, center, h - 17, note, accent);
    return;
  }
  const dim = '#756f6385';
  line(
    ctx,
    [
      [left, y - 5],
      [left, y + 5],
      [left, y],
      [right, y],
      [right, y - 5],
      [right, y + 5],
    ],
    dim
  );
  line(
    ctx,
    [
      [x - 5, top],
      [x + 5, top],
      [x, top],
      [x, bottom],
      [x - 5, bottom],
      [x + 5, bottom],
    ],
    dim
  );
  // Keep the slice height readable below the view switcher on short phones.
  const low = note && top < (w < 520 ? 95 : 108);
  if (compact) {
    label(ctx, (left + right) / 2, bottom + 23, pair());
    label(ctx, (left + right) / 2, top - 25, note, accent);
    return;
  }
  const widthText = mm(dx / scale);
  const textX = low && w <= 440 && y > h - 66 ? w / 2 + 43 : (left + right) / 2;
  label(ctx, textX, y, low ? widthText + '  ·  ' + note : widthText);
  if (dy > 70) label(ctx, x, (top + bottom) / 2, mm(dy / scale), ink, undefined, true);
  else label(ctx, Math.max(36, x), top - 22, mm(dy / scale));
  if (note && !low) label(ctx, (left + right) / 2, top - 28, note, accent);
}

function cutSurface(ctx, rig, paths) {
  ctx.beginPath();
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const x = rig.x + path[i][0] * rig.scale,
        y = rig.y - path[i][1] * rig.scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fillStyle = '#d8bda4';
  ctx.fill('evenodd');
  ctx.strokeStyle = '#98725b';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function frontSection(ctx, rig, model, edge, detail = false) {
  const { x, y, scale } = rig;
  const Y = (z) => y - z * scale;
  const project = ([px, z]) => [x + px * scale, Y(z)];
  const contour = edge.right.map(project);
  const handles = model.profile.map(({ z, type, lock }, index) => {
    const height = z + model.footH;
    const r = edge.at(height);
    return { x: x + r * scale, y: Y(height), r, z, type, lock, index, scale };
  });
  if (!detail) {
    if (edge.surface) cutSurface(ctx, rig, [edge.surface]);
    else {
      const left = edge.left.map(project);
      line(ctx, left, '#8f7765', 1.4);
      line(ctx, [left.at(-1), contour.at(-1)], '#8f7765');
      line(ctx, [left[0], contour[0]], '#8f7765');
    }
    dimensions(ctx, rig, x + edge.minX * scale, x + edge.maxX * scale, contour.at(-1)[1], y, '');
  }
  line(ctx, contour, accent, 2.2);
  return handles;
}

function rimDetail(ctx, rig, model, selected, edge) {
  const { x, y, width, height, scale, center } = rig.detail;
  const left = rig.detail.left,
    top = y - height / 2;
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(left, top, width, height, 12);
  else ctx.rect(left, top, width, height);
  ctx.fillStyle = '#fcfbf8';
  ctx.fill();
  ctx.strokeStyle = '#d6cfc5';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.clip();
  const d = { x, y: y + center * scale, scale };
  const handles = frontSection(ctx, d, model, edge, true);
  const first = handles[0],
    last = handles.at(-1);
  line(
    ctx,
    [
      [left, first.y],
      [first.x, first.y],
    ],
    '#9e8e7d'
  );
  line(
    ctx,
    [
      [left, last.y],
      [last.x, last.y],
    ],
    '#9e8e7d',
    1,
    true
  );
  label(ctx, left + 57, top + 21, '확대 편집  ×' + (scale / rig.scale).toFixed(1), ink, paper);
  handles.forEach((point, i) => {
    if (selected !== i) marker(ctx, point, false);
  });
  if (handles[selected]) marker(ctx, handles[selected], true);
  ctx.restore();
  return handles;
}

function horizontalSection(ctx, rig, model, slice, mesh, reach) {
  const { profile, section } = model;
  const { x, y, scale } = rig;
  const bearing = rig.pose.bearing;
  const z = slice * profile.at(-1).z;
  const base = radiusAt(profile, z) * scale;
  const local = slicePoints(section, slice);
  let left = x,
    right = x,
    top = y,
    bottom = y;
  const outline = [];
  for (let a = 0; a < 360; a += 0.5) {
    const radius = base * sectionRadius(section, a + bearing, slice, local);
    const px = x + radius * Math.cos((a * tau) / 360);
    const py = y - radius * Math.sin((a * tau) / 360);
    left = Math.min(left, px);
    right = Math.max(right, px);
    top = Math.min(top, py);
    bottom = Math.max(bottom, py);
    outline.push([px, py]);
  }
  if (mesh) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((bearing * tau) / 360);
    ctx.translate(-x, -y);
    cutSurface(ctx, rig, horizontalCut(mesh, z + model.footH));
    ctx.restore();
  }
  line(ctx, outline, accent, 2.1, false, mesh ? '#a8583800' : '#a8583814');
  const axis =
    bearing && Math.abs(bearing - sectionAngle(section, 0, slice)) < 1e-6 && rig.h >= 340 && top > 109
      ? '축 맞춤 · '
      : '';
  dimensions(ctx, rig, left, right, top, bottom, axis + '높이 ' + mm(z + model.footH));
  return section.points.map(({ angle, radius }, i) => {
    const a = sectionAngle(section, reach && local ? local[i].angle : angle, slice);
    // The drag follows the on-screen ray. Keep the actual angle for the
    // radialMetric lookup so an axis reset never edits the wrong radius.
    const ux = Math.cos(((a - bearing) * tau) / 360),
      uy = -Math.sin(((a - bearing) * tau) / 360);
    const r = base * sectionRadius(section, a, slice, local);
    const factor = reach ? (local?.[i].radius ?? 1) : radius;
    const handle = { x: x + r * ux, y: y + r * uy, ux, uy, radius: factor, angle: a };
    line(
      ctx,
      [
        [x, y],
        [handle.x, handle.y],
      ],
      '#955f454f',
      1,
      true
    );
    return handle;
  });
}

function marker(ctx, point, selected, linked = false) {
  const { x, y, type, lock } = point;
  const r = selected ? 6.5 : 4.5;
  if (selected) {
    ctx.beginPath();
    ctx.arc(x, y, r + 5, 0, tau);
    ctx.fillStyle = '#b05c3e36';
    ctx.fill();
  }
  ctx.beginPath();
  if (type === 'corner') ctx.rect(x - r, y - r, 2 * r, 2 * r);
  else if (type === 'sharp') {
    ctx.moveTo(x, y - r - 1);
    ctx.lineTo(x + r + 1, y);
    ctx.lineTo(x, y + r + 1);
    ctx.lineTo(x - r - 1, y);
    ctx.closePath();
  } else ctx.arc(x, y, r, 0, tau);
  ctx.fillStyle = selected ? accent : lock === 'both' ? ink : paper;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = selected || lock === 'both' ? paper : accent;
  ctx.stroke();
  if (linked) {
    ctx.beginPath();
    ctx.arc(x, y, 1.9, 0, tau);
    ctx.fillStyle = accent;
    ctx.fill();
  }
}

/** Draw the front edge of the active solid or a real slice at a single Z.
 * The projected clay stays visible, desaturated, behind the editing plane. */
export function drawEditor(ctx, rig, model, options, dragging, mesh) {
  const { selected, grid, slice, view } = options;
  ctx.lineJoin = ctx.lineCap = 'round';
  const front = view === 'front';
  const edge = front ? frontOutline(mesh, options.cut) : null;
  const cut = options.cut ? mesh : null;
  if (cut) {
    ctx.fillStyle = '#efeee99e';
    ctx.fillRect(0, 0, rig.w, rig.h);
  }
  guides(ctx, rig, grid, front);
  const handles = front
    ? frontSection(ctx, rig, model, edge)
    : horizontalSection(ctx, rig, model, slice, cut, options.reach);
  const p = handles[selected];
  if (p)
    line(
      ctx,
      [
        [rig.x, front ? p.y : rig.y],
        [p.x, p.y],
      ],
      accent,
      1,
      true
    );
  const step = !front && model.section.symmetry && p ? groupSize(model.section) : 0;
  handles.forEach((handle, i) => {
    if (i !== selected) marker(ctx, handle, false, step > 0 && (i - selected) % step === 0);
  });
  if (front && rig.detail) handles.push(...rimDetail(ctx, rig, model, selected, edge));
  if (p) {
    marker(ctx, p, true);
    if (dragging) {
      const message = front
        ? '가로 ' + mm(p.r) + '  ·  높이 ' + mm(p.z)
        : '중심에서 ' + mm(Math.hypot(p.x - rig.x, p.y - rig.y) / rig.scale);
      label(
        ctx,
        Math.min(rig.w - 88, Math.max(88, p.x)),
        p.y < 100 ? p.y + 36 : p.y - 45,
        message,
        paper,
        accent
      );
    }
  }
  return handles;
}
