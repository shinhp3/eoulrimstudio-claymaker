import { radialMetric } from './geo-curves.js?v=2.0.6';

function pair(pointers) {
  const [a, b] = pointers.values();
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)) };
}

// Pointers are captured only on the drawing surface. A second contact ends
// an edit transaction; lifting one finger never starts a surprise new edit.
export class Interaction {
  constructor(canvas, viewport) {
    this.canvas = canvas;
    this.vp = viewport;
    this.pointers = new Map();
    this.events = new AbortController();
    const listen = (element, name, handler) =>
      element.addEventListener(name, handler, {
        signal: this.events.signal,
        passive: false,
      });
    for (const name of ['contextmenu', 'gesturestart', 'gesturechange', 'gestureend', 'touchmove']) {
      listen(canvas, name, (e) => {
        if (e.cancelable) e.preventDefault();
      });
    }
    listen(canvas, 'pointerdown', (e) => this.down(e));
    listen(canvas, 'pointermove', (e) => this.move(e));
    listen(canvas, 'lostpointercapture', (e) => this.up(e));
    for (const name of ['pointerup', 'pointercancel']) listen(window, name, (e) => this.up(e));
    listen(canvas, 'wheel', (e) => {
      e.preventDefault();
      if (this.pointers.size) return;
      const { x, y } = this.coords(e);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.rig.h : 1);
      viewport.rig.zoom(Math.exp(-delta * 0.0015), x, y);
      viewport.invalidate();
    });
    listen(window, 'blur', () => this.cancel());
  }

  coords(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  hit(q, touch) {
    let index = -1,
      distance = touch ? 24 : 13;
    this.vp.handles.forEach((p, i) => {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < distance) {
        distance = d;
        index = i;
      }
    });
    return index;
  }

  down(e) {
    if (!this.vp.model || this.pointers.has(e.pointerId)) return;
    e.preventDefault();
    if (this.pointers.size >= 2) return;
    const vp = this.vp,
      q = this.coords(e);
    this.pointers.set(e.pointerId, q);
    // A pointer may already have lost capture when the mobile browser
    // dispatches its next gesture. Window-level release also covers this.
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
    }
    if (this.pointers.size === 2) {
      this.finish();
      this.mode = 'pinch';
      return;
    }
    this.origin = q;
    this.canvas.style.cursor = 'grabbing';
    this.index = e.button || e.shiftKey ? -1 : this.hit(q, e.pointerType !== 'mouse');
    this.mode = 'pan';
    this.moved = false;
    if (this.index >= 0) {
      this.mode = 'point';
      this.point = vp.handles[this.index];
      this.index = this.point.index ?? this.index;
      this.gain =
        vp.rig.view === 'top'
          ? radialMetric(vp.model, this.point.angle, vp.options.slice, !!vp.options.reach).gain *
            vp.rig.scale
          : this.point.scale;
      vp.callbacks.select(this.index);
    } else if (vp.rig.view === 'perspective' && !e.button && !e.shiftKey) {
      this.mode = 'orbit';
    }
  }

  move(e) {
    const q = this.coords(e);
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      if (!this.pointers.size && e.pointerType === 'mouse') {
        this.canvas.style.cursor = this.hit(q, false) >= 0 ? 'pointer' : 'grab';
      }
      return;
    }
    const vp = this.vp;
    if (this.pointers.size === 2) {
      const a = pair(this.pointers);
      this.pointers.set(e.pointerId, q);
      const b = pair(this.pointers);
      vp.rig.zoom(b.span / a.span, a.x, a.y);
      vp.rig.move(b.x - a.x, b.y - a.y);
      vp.invalidate();
      return;
    }
    this.pointers.set(e.pointerId, q);
    const dx = q.x - this.origin.x,
      dy = q.y - this.origin.y;
    if (!this.moved && Math.hypot(dx, dy) < 3) return;
    this.moved = true;
    if (this.mode === 'point') {
      const p = this.point;
      if (!this.dragging) {
        if (p.lock === 'both' || this.gain < 0.01) {
          this.mode = 'idle';
          vp.callbacks.error(
            p.lock === 'both'
              ? '잠긴 점입니다. 잠금을 먼저 해제하세요.'
              : '패턴이 적용된 높이를 선택한 후 점을 움직여 주세요.'
          );
          return;
        }
        this.dragging = true;
        vp.callbacks.begin();
      }
      if (vp.rig.view === 'front') {
        this.pending = { r: p.r + dx / this.gain, z: p.z - dy / this.gain };
      } else {
        // Retain the finger-to-handle offset. A small lateral dead zone keeps
        // a straight pull straight even if the finger wobbles by a pixel.
        const x = p.x - vp.rig.x + dx,
          y = p.y - vp.rig.y + dy;
        const side = p.ux * dy - p.uy * dx;
        const along = p.ux * x + p.uy * y;
        const straight = Math.abs(side) < 1.5 || along <= 0;
        this.pending = {
          distance: (straight ? Math.max(0, along) : Math.hypot(x, y)) / vp.rig.scale,
          angle: straight ? p.angle : (Math.atan2(-y, x) * 180) / Math.PI + vp.rig.pose.bearing,
        };
      }
    } else if (this.mode === 'orbit' || this.mode === 'pan') {
      vp.rig.move(q.x - prev.x, q.y - prev.y, this.mode === 'orbit');
    }
    vp.invalidate();
  }

  flush() {
    if (!this.pending) return;
    const value = this.pending;
    this.pending = null;
    this.vp.callbacks.drag(this.index, value);
  }

  finish() {
    if (!this.dragging) return;
    this.flush();
    this.dragging = false;
    this.vp.callbacks.end();
    this.vp.invalidate();
  }

  up(e) {
    if (!this.pointers.delete(e.pointerId)) return;
    if (
      this.mode === 'pan' &&
      !this.moved &&
      this.vp.rig.view !== 'perspective' &&
      e.type === 'pointerup'
    ) {
      this.vp.callbacks.select(-1);
    }
    this.finish();
    this.mode = 'idle';
    if (!this.pointers.size) this.canvas.style.cursor = 'grab';
  }

  cancel() {
    this.pointers.clear();
    this.mode = 'idle';
    this.finish();
    this.canvas.style.cursor = 'grab';
  }

  dispose() {
    this.events.abort();
    this.pointers.clear();
  }
}
