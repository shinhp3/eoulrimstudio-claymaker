import { CameraRig } from './view-camera.js?v=2.0.6';
import { drawEditor } from './view-editor.js?v=2.0.6';
import { Interaction } from './view-input.js?v=2.0.6';
import { Stage } from './view-stage.js?v=2.0.6';
import { MiniPreview } from './view-mini.js?v=2.0.6';
import { frontOutline } from './front-profile.js?v=2.0.6';

/** Public adapter. The renderer never mutates a project, mesh, or history. */
export class Viewport {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.rig = new CameraRig();
    this.rig.view = 'perspective';
    this.handles = [];
    this.canvas = document.createElement('canvas');
    this.overlay = document.createElement('canvas');
    this.overlay.setAttribute('aria-label', '도자기 편집 영역');
    for (const node of [this.canvas, this.overlay]) {
      Object.assign(node.style, {
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        touchAction: 'none',
        userSelect: 'none',
        webkitTouchCallout: 'none',
        cursor: 'grab',
      });
    }
    container.prepend(this.canvas, this.overlay);
    this.ctx = this.overlay.getContext('2d');
    this.stage = new Stage(this.canvas);
    this.input = new Interaction(this.overlay, this);
    this.resize = new ResizeObserver(() => this.invalidate());
    this.resize.observe(container);
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.callbacks.error('그래픽 연결이 끊겼습니다. 복구를 기다려 주세요.');
    });
    this.canvas.addEventListener('webglcontextrestored', () => this.invalidate());
  }

  update(model, mesh, options) {
    if (this.model && this.model.preset !== model.preset) {
      this.rig.reset(true);
      this.mini?.rig.reset();
    }
    if (this.rig.view !== options.view) {
      this.input.cancel();
      this.handles = [];
      this.rig.view = options.view;
      if (options.view === 'perspective') this.mini?.hide();
      if (this.overlay.animate && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
        for (const node of [this.canvas, this.overlay]) node.animate({ opacity: [0.6, 1] }, 110);
      }
    }
    this.model = model;
    this.mesh = mesh;
    this.options = options;
    this.invalidate();
  }

  fit(all = false) {
    this.rig.reset(all);
    if (all) this.mini?.rig.reset();
    this.invalidate();
  }

  center() {
    this.input.cancel();
    this.rig.center(this.model, this.options.slice);
    this.mini?.rig.reset();
    this.invalidate();
  }

  // Keep both backing stores stable while the sheet tracks a finger. The
  // cameras still use the live layout, with one full-resolution resize at rest.
  setResizing(active) {
    this.resizing = active;
    if (!active) this.invalidate();
  }

  zoom(factor) {
    this.rig.zoom(factor);
    this.invalidate();
  }

  // Coalesce edits, camera moves and ResizeObserver callbacks. No idle loop.
  invalidate() {
    if (this.ticket || this.disposed) return;
    this.ticket = requestAnimationFrame(() => {
      try {
        this.input.flush();
        this.render();
      } finally {
        this.ticket = 0;
      }
    });
  }

  render() {
    const { container, model, mesh, stage, rig, ctx, overlay, options } = this;
    const w = container.clientWidth,
      h = container.clientHeight;
    if (!model || !w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2400000 / (w * h)));
    const compare = options.compare && rig.view === 'perspective';
    const editing = rig.view !== 'perspective' && !options.inspection;
    if (editing) this.mini ||= new MiniPreview(container, () => this.invalidate());
    const inset = editing ? this.mini.layout(w, h) : null;
    stage.setModel(model, mesh);
    const camera = rig.frame(
      model,
      stage.bounds,
      w,
      h,
      compare,
      this.input.dragging,
      options.inspection,
      inset,
      rig.view === 'front' ? frontOutline(mesh, options.cut) : null
    );
    const renderRatio = Math.min(dpr, stage.budget.ratio, Math.sqrt(stage.budget.pixels / (w * h)));
    stage.draw(camera, rig, renderRatio, options.grid, compare, options.inspection, this.resizing);
    if (!this.resizing) {
      if (overlay.width !== Math.round(w * dpr)) overlay.width = Math.round(w * dpr);
      if (overlay.height !== Math.round(h * dpr)) overlay.height = Math.round(h * dpr);
    }
    ctx.setTransform(overlay.width / w, 0, 0, overlay.height / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.handles =
      rig.view === 'perspective' ? [] : drawEditor(ctx, rig, model, options, this.input.dragging, mesh);
    if (inset)
      this.mini.paint(
        ctx,
        stage,
        model,
        inset,
        w,
        h,
        options.showSlice ? options.slice : null,
        options.reach
      );
  }

  // Render and read synchronously in one frame; preserveDrawingBuffer is not
  // needed. Keep the user's viewport, zoom and auxiliary objects untouched.
  capture() {
    const { stage, model, mesh, canvas } = this;
    const photo = new CameraRig();
    photo.view = 'perspective';
    const { yaw, pitch } = this.rig.poses.perspective;
    Object.assign(photo.pose, { yaw, pitch });
    stage.setModel(model, mesh);
    try {
      const camera = photo.frame(model, stage.bounds, 1024, 1024, false, false, true);
      stage.draw(camera, photo, 1, false, false);
      if (canvas.width === 1024) return canvas.toDataURL('image/png');
      const image = document.createElement('canvas');
      image.width = image.height = 1024;
      image.getContext('2d').drawImage(canvas, 0, 0, 1024, 1024);
      return image.toDataURL('image/png');
    } finally {
      this.render();
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.ticket);
    this.input.dispose();
    this.resize.disconnect();
    this.mini?.dispose();
    this.stage.dispose();
    this.canvas.remove();
    this.overlay.remove();
  }
}
