import { buildMesh } from './geometry.js';
import { exportSTL, shrinkScale } from './print.js';

self.onmessage = ({ data: { model, quality, shrink } }) => {
  try {
    const result = exportSTL(buildMesh(model, quality), shrinkScale(shrink));
    self.postMessage(result, result.ok ? [result.buffer] : []);
  } catch (error) {
    self.postMessage({ ok: false, errors: [error.message] });
  }
};
