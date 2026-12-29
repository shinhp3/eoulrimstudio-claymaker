import { buildMesh } from './geometry.js?v=2.0.6';
import { exportSTL, shrinkScale } from './print.js';

self.onmessage = ({ data: { model, quality, shrink } }) => {
  try {
    const mesh = buildMesh(model, quality);
    const result = exportSTL(mesh, shrinkScale(shrink));
    const transfer = result.ok ? [result.buffer] : [];
    if (result.overhang) {
      result.inspection = mesh;
      transfer.push(mesh.positions.buffer, mesh.indices.buffer, mesh.levels.buffer);
    }
    self.postMessage(result, transfer);
  } catch (error) {
    self.postMessage({ ok: false, errors: [error.message] });
  }
};
