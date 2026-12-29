import * as THREE from './vendor/three.module.js';
import { sectionAngle } from './geo-curves.js?v=2.0.6';

const clamp = THREE.MathUtils.clamp;
const fov = 27;
const radians = Math.PI / 180;

function newPose() {
  return { x: 0, y: 0, zoom: 1, yaw: 0.53, pitch: null, bearing: 0 };
}

/** Camera and editor share one screen transform. Distances are in mm, UI in CSS px. */
export class CameraRig {
  constructor() {
    this.perspective = new THREE.PerspectiveCamera(fov);
    this.ortho = new THREE.OrthographicCamera();
    this.poses = { front: newPose(), top: newPose(), perspective: newPose() };
  }

  get pose() {
    return this.poses[this.view];
  }

  reset(all = false) {
    if (all) {
      for (const name of Object.keys(this.poses)) this.poses[name] = newPose();
    } else this.poses[this.view] = newPose();
  }

  // The explicit center command is distinct from the oblique opening shot.
  // Align the local zero ray at the selected height with screen +X once.
  // Subsequent pattern edits remain visible and all radii stay in world space.
  center(model, slice = 1) {
    this.reset();
    const p = this.pose;
    p.yaw = p.pitch = 0;
    if (this.view === 'top') p.bearing = sectionAngle(model.section, 0, slice);
  }

  leaveDetail() {
    if (this.detail && this.view === 'front') {
      this.pose.y += this.detail.shift;
      this.detail = null;
    }
  }

  move(dx, dy, turn = false) {
    this.leaveDetail();
    const p = this.pose;
    if (turn && this.view === 'perspective') {
      p.yaw -= dx * 0.009;
      p.pitch = clamp(p.pitch + dy * 0.008, -1.53, 1.56);
    } else {
      p.x += dx;
      p.y += dy;
    }
  }

  zoom(factor, x = this.w / 2, y = this.h / 2) {
    if (!this.w || !this.h) return;
    this.leaveDetail();
    const p = this.pose;
    const z = clamp(p.zoom * factor, 0.22, this.view === 'perspective' ? 5 : 12);
    p.x += (x - this.w / 2 - p.x) * (1 - z / p.zoom);
    p.y += (y - this.h / 2 - p.y) * (1 - z / p.zoom);
    p.zoom = z;
  }

  // Do not re-fit while a control is being dragged. The point must track the
  // finger even when that specific point is the new maximum width or height.
  frame(model, bounds, w, h, compare, freeze = false, photo = false, inset = null, edge = null) {
    this.w = w;
    this.h = h;
    const p = this.pose;
    const perspective = this.view === 'perspective';
    const front = this.view === 'front';
    const { radius, height } = bounds;
    const reserve = photo ? 0 : Math.min(h * 0.23, w < 520 || h < 490 ? 48 : 64);
    const areaH = h - reserve * 2;
    const body = Math.max(radius * 2, height, 1);
    let cy = photo ? 0 : Math.min(reserve * 0.12, 7);
    let camera;
    if (perspective) {
      const pitch = p.pitch ?? clamp(0.69 - (0.22 * height) / radius, 0.32, 0.61);
      p.pitch = pitch;
      const half = compare ? Math.max(radius + 42, 42) : radius;
      const objectH = compare ? Math.max(height, 73) : height;
      const useW = (photo ? 0.82 : w < 550 ? 0.76 : 0.71) * w;
      const useH = (photo ? 0.82 : 0.86) * areaH;
      const focal = h / (2 * Math.tan(fov * radians * 0.5));
      // Conservative perspective fit to a standing cylinder. Ellipse tangent
      // on each end also bounds objects with a very wide opening.
      const sn = Math.abs(Math.sin(pitch));
      const cs = Math.cos(pitch);
      const widthDist = Math.hypot((2 * half * focal) / useW, radius * cs) + sn * objectH * 0.5;
      const heightDist =
        (sn * Math.max(radius, compare ? 36 : 0) + cs * objectH * 0.5) * ((2 * focal) / useH) +
        Math.abs(sn * objectH * 0.5 - cs * radius);
      const distance = Math.max(widthDist, heightDist);
      camera = this.perspective;
      camera.aspect = w / h;
      camera.zoom = p.zoom;
      const x = compare ? 42 * Math.cos(p.yaw) : 0;
      const y = compare ? 42 * Math.sin(p.yaw) : 0;
      const z = objectH * 0.5;
      camera.position.set(
        x + distance * Math.sin(p.yaw) * cs,
        y - distance * Math.cos(p.yaw) * cs,
        z + distance * Math.sin(pitch)
      );
      camera.up.set(0, 0, 1);
      camera.lookAt(x, y, z);
      camera.near = Math.max(0.01, distance / 100);
      camera.far = distance + body * 10 + 250;
      // Cup stays beside the clay when orbiting, never hidden behind it.
      this.cupX = (radius + 48) * Math.cos(p.yaw);
      this.cupY = (radius + 48) * Math.sin(p.yaw);
    } else {
      if (!freeze || !this.base) {
        const dx = 2 * radius;
        const dy = front ? height : 2 * radius;
        const safeH = front ? areaH * 0.8 : Math.min(areaH * 0.8, Math.max(areaH - 52, h * 0.44));
        this.base = Math.min((w * 0.7) / dx, safeH / dy);
        this.midZ = front ? height / 2 : 0;
        this.previewShift = 0;
        if (inset) {
          const right = inset.x + inset.width,
            bottom = inset.y + inset.height;
          const v = h / 2 + cy - bottom,
            u = w / 2 - right;
          const r = this.base * dy * 0.5;
          // Keep the lower edge fixed and leave room for touch targets above.
          // The top projection is bounded by a circle, the front by a box.
          const R = r + 24;
          const gap = front
            ? this.base * dx * 0.5 + 12 > u
              ? (r + 10 - v) * 0.5
              : 0
            : (R * R - u * u - v * v) / (2 * Math.max(1, R + v));
          this.previewShift = clamp(gap, 0, r * 0.28);
          this.base *= 1 - this.previewShift / r;
        }
        // A shallow plate may be only 20 px tall on a phone. A draggable
        // close-up of its rim keeps the whole, true-scale silhouette visible.
        this.detail = null;
        if (front && !p.x && !p.y && p.zoom === 1 && areaH >= 192 && dy * this.base < areaH * 0.23) {
          const left = edge?.minRight ?? Math.min(...model.profile.map((point) => point.r));
          const right = edge?.maxX ?? Math.max(...model.profile.map((point) => point.r));
          const height = Math.min(160, areaH * 0.44);
          let width = Math.min(w - 60, 350);
          let start = (w - width) * 0.5;
          if (
            inset &&
            inset.y + inset.height + 8 > reserve + areaH * 0.06 &&
            inset.x + inset.width + 10 > start
          ) {
            start = inset.x + inset.width + 10;
            width = Math.min(width, w - start - 12);
          }
          const scale = Math.min((width - 48) / (right - left), (height - 42) / dy);
          if (scale / this.base > 1.7) {
            this.detail = {
              width,
              left: start,
              height,
              scale,
              shift: height * 0.51,
              x: start + width / 2 - ((right + left) * scale) / 2,
              y: reserve + areaH * 0.06 + height / 2,
              center: dy / 2,
            };
          }
        }
      }
      if (this.detail) cy += this.detail.shift;
      cy += this.previewShift || 0;
      this.scale = this.base * p.zoom;
      this.x = w / 2 + p.x;
      this.y = h / 2 + cy + p.y + this.midZ * this.scale;
      camera = this.ortho;
      camera.left = -w / (2 * this.scale);
      camera.right = -camera.left;
      camera.top = h / (2 * this.scale);
      camera.bottom = -camera.top;
      camera.near = 0.1;
      camera.far = 8 * body;
      camera.position.set(0, front ? -body * 3 : 0, front ? this.midZ : body * 3);
      if (front) camera.up.set(0, 0, 1);
      else camera.up.set(-Math.sin(p.bearing * radians), Math.cos(p.bearing * radians), 0);
      camera.lookAt(0, 0, this.midZ);
    }
    camera.setViewOffset(w, h, -p.x, -p.y - cy, w, h);
    camera.updateMatrixWorld();
    return camera;
  }
}
