import { CameraRig } from './view-camera.js?v=2.0.6';
import { icon } from './icons.js?v=2.0.3';

// All coordinates are CSS pixels within the one editing viewport. Keep the
// corner small enough for a short phone, but useful on a wide desktop.
export function miniatureBounds(w, h, folded) {
  const margin = w < 650 || h < 480 ? 10 : 20;
  const x = margin;
  const y = h < 350 ? 6 : margin;
  const small = w < 650 || h < 520;
  const width = folded
    ? 70
    : Math.round(
        small
          ? Math.min(154, Math.max(91, Math.min(w * 0.282, h * 0.312)))
          : Math.min(220, Math.max(122, Math.min(w * 0.235, h * 0.276, (w - 350) / 2 - margin - 12)))
      );
  const header = folded ? 38 : width < 140 ? 25 : 33;
  const height = folded ? header : Math.min(h - 2 * y, Math.round(width * 0.8) + Math.floor(header * 0.65));
  const room = w - x - width - 19;
  const nav =
    x + width + 12 <= (w - 284) / 2 ? '' : room >= 277 ? 'wide' : room >= 223 ? 'compact' : 'tight';
  return { x, y, width, height, header, nav };
}

// The HTML is just controls and an outline. The moving clay underneath is
// a second camera, painted into a small scissor on the existing WebGL canvas.
export class MiniPreview {
  constructor(container, invalidate) {
    this.container = container;
    this.invalidate = invalidate;
    this.rig = new CameraRig();
    this.rig.view = 'perspective';
    this.folded = false;
    this.el = document.createElement('div');
    this.el.className = 'mini-preview';
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', '편집 중인 기물의 3D 미리보기');
    this.el.innerHTML =
      '<button type="button" class="mini-toggle"></button>' +
      '<button type="button" class="mini-turn" aria-label="미리보기 회전. 드래그하거나 방향키로 회전, 누르면 기본 각도" title="끌어서 회전 · 눌러서 각도 초기화"></button>';
    this.toggle = this.el.querySelector('.mini-toggle');
    this.turn = this.el.querySelector('.mini-turn');
    container.append(this.el);
    this.toggle.addEventListener('click', () => {
      this.folded = !this.folded;
      this.invalidate();
    });
    // A fast touch rotation can look like a page fling to Chrome. Let the
    // preview own moves so that the next tap on a different tool still fires.
    this.turn.addEventListener(
      'touchmove',
      (e) => {
        if (e.cancelable) e.preventDefault();
      },
      { passive: false }
    );
    this.turn.addEventListener('pointerdown', (e) => {
      if (this.pointer || e.button !== 0) return;
      this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.moved = false;
      if (this.turn.hasPointerCapture(e.pointerId)) return;
      try {
        this.turn.setPointerCapture(e.pointerId);
      } catch (error) {
        if (error.name !== 'NotFoundError') throw error;
      }
    });
    this.turn.addEventListener('pointermove', (e) => {
      const p = this.pointer;
      if (!p || e.pointerId !== p.id) return;
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y;
      if (!this.moved && Math.hypot(dx, dy) < 3) return;
      this.moved = true;
      this.rig.move(dx * 2, dy * 2, true);
      p.x = e.clientX;
      p.y = e.clientY;
      this.invalidate();
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      this.turn.addEventListener(event, (e) => {
        if (this.pointer?.id === e.pointerId) this.pointer = null;
      });
    }
    this.turn.addEventListener('click', (e) => {
      if (this.moved && e.detail !== 0) return;
      this.rig.reset();
      this.invalidate();
    });
    this.turn.addEventListener('keydown', (e) => {
      const delta = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[
        e.key
      ];
      if (!delta) return;
      e.preventDefault();
      this.rig.move(...delta, true);
      this.invalidate();
    });
  }

  hide() {
    this.el.hidden = true;
    this.pointer = null;
    delete this.container.dataset.miniNav;
  }

  layout(w, h) {
    if (w < 230 || h < 140) {
      this.hide();
      return null;
    }
    const a = miniatureBounds(w, h, this.folded);
    const { x, y, width, height, nav, header } = a;
    const key = [x, y, width, height, nav, this.folded].join('-');
    if (this.el.hidden || key !== this.key) {
      this.el.hidden = false;
      this.key = key;
      if (nav) this.container.dataset.miniNav = nav;
      else delete this.container.dataset.miniNav;
      this.el.classList.toggle('folded', this.folded);
      this.el.classList.toggle('small', width < 148);
      Object.assign(this.el.style, {
        left: x + 'px',
        top: y + 'px',
        width: width + 'px',
        height: height + 'px',
      });
      this.el.style.setProperty('--mini-header', header + 'px');
      const stage = this.container.parentElement;
      if (stage?.id === 'stage') stage.style.setProperty('--mini-end', x + width + 9 + 'px');
      const label = this.folded ? '3D 미리보기 펼치기' : '3D 미리보기 접기';
      this.toggle.title = label;
      this.toggle.setAttribute('aria-label', label);
      this.toggle.setAttribute('aria-expanded', String(!this.folded));
      this.toggle.innerHTML =
        (this.folded ? '' : icon('perspective')) +
        '<span>3D' +
        (width >= 148 ? ' 미리보기' : '') +
        '</span><span class="mini-height"></span>' +
        icon(this.folded ? 'plus' : 'minus');
      this.heightText = this.toggle.querySelector('.mini-height');
      this.turn.hidden = this.folded;
    }
    return this.folded ? null : a;
  }

  paint(ctx, stage, model, box, w, h, slice, reach = 0) {
    const { x, y, width, height, header } = box;
    const rig = this.rig;
    // Fit to the complete vessel even if the editor is zoomed into a point.
    rig.pose.zoom = 1.075;
    const camera = rig.frame(model, stage.bounds, width, height - header, false, false, true);
    const sliceZ = slice == null ? -1 : model.footH + model.profile.at(-1).z * slice;
    const value = slice == null ? '' : +(slice * 100).toFixed(1) + '%';
    if (this.heightText.textContent !== value) this.heightText.textContent = value;
    stage.drawInset(camera, rig, box, w, h, sliceZ, reach * model.profile.at(-1).z);
    ctx.save();
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, width, height, 13);
    else ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.clearRect(x, y, width, height);
    ctx.restore();
  }

  dispose() {
    this.hide();
    this.el.remove();
  }
}
