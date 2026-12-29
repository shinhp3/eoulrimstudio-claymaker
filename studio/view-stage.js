import * as THREE from './vendor/three.module.js';

const BG = 0xefeee9;
const MINI_BG = 0xe9e6df;

// These browser hints are optional. Keep all handles, photos, model data and
// exported geometry at their original resolution on every hardware tier.
export function previewBudget(device) {
  const low =
    (device.deviceMemory > 0 && device.deviceMemory <= 4) ||
    (device.hardwareConcurrency > 0 && device.hardwareConcurrency <= 4);
  return low ? { ratio: 1.5, pixels: 1350000, webkit: 1024 } : { ratio: 2, pixels: 2400000, webkit: 1536 };
}

// Two soft studio panels, broad overhead fill and a much darker cavity.
// Evaluate them analytically: no cube maps or postprocessing passes on phones.
// These shaders work directly in the display-referred palette of the UI.
const ceramic = () =>
  new THREE.ShaderMaterial({
    extensions: { derivatives: true },
    uniforms: {
      tint: { value: new THREE.Color() },
      bodyH: { value: 73 },
      bodyR: { value: 36 },
      facing: { value: new THREE.Vector3() },
      diagram: { value: 0 },
      sliceZ: { value: -1 },
      sliceReach: { value: 0 },
      inspection: { value: false },
    },
    vertexShader: `
    attribute float interior;
    varying float inside;
    varying vec3 localP, worldP, worldN;
    void main() {
      localP = position;
      inside = interior;
      worldP = (modelMatrix * vec4(position, 1.0)).xyz;
      worldN = mat3(modelMatrix) * normal;
      gl_Position = projectionMatrix * viewMatrix * vec4(worldP, 1.);
    }
  `,
    fragmentShader: `
    uniform vec3 tint, facing;
    uniform float bodyH, bodyR, diagram, sliceZ, sliceReach;
    uniform bool inspection;
    varying float inside;
    varying vec3 localP, worldP, worldN;
    float sq(float x) { return x*x; }
    void main() {
      vec3 n = normalize(worldN);
      vec3 v = normalize(cameraPosition - worldP);
      vec3 side = vec3(-facing.y, facing.x, 0.);
      vec3 up = vec3(0., 0., 1.);
      vec3 l = normalize(-side * 1.25 + facing * .62 + up * 1.28);
      float height = clamp(localP.z / bodyH, 0., 1.);
      float key = clamp((dot(n,l)+.42) * .71, 0., 1.);
      float bounce = max(0.,dot(n, side * .8 - facing * .55));
      float upLight = .5 + .5*n.z;
      float inner = min(inside,1.);
      float sky = 1. - exp(-1.5 * max(0.,bodyH - localP.z)/bodyR);
      float center = smoothstep(1.,1.85,inside);
      float ao = inner * (.055 + .195 * sky) * (1. - .5 * center);
      float foot = (1.-inner) * (1. - smoothstep(0., .29, height)) * .12 * max(n.z + .91, 0.);
      float light = .548 + .36 * key + .117 * upLight + .19 * bounce
        + .043 * height - ao - foot;
      vec3 rgb = tint * light + vec3(.006, .001, -.007) * (1. - key);
      // Wide satin reflections plus a fine glazed edge on grazing surfaces.
      vec3 r = reflect(-v,n);
      vec3 panel = normalize(facing * .38 - side + up * .55);
      float softbox = exp(-12. * sq(dot(r, normalize(cross(panel,up))))
                          -2.1 * sq(r.z - panel.z)) * max(0., dot(r,panel));
      float rim = pow(1. - clamp(dot(v,n),0.,1.), 4.);
      float stripe = pow(max(0.,dot(r,normalize(side - .3*facing + .7*up))),18.);
      rgb += (.10 * softbox + .095 * stripe + .08 * rim) * (1. - .42 * inner);
      // Smooth shoulder on the neutral glaze so window highlights don't clip.
      rgb -= .5 * max(vec3(0.), rgb - .963);
      float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
      rgb += (grain - .5) * .016;
      if (inspection) {
        vec3 faceNormal=normalize(cross(dFdx(worldP),dFdy(worldP)));
        if(faceNormal.z < -.70710678 && localP.z > .001) {
          rgb=vec3(.94,.417,.15) * (.74+.26*upLight+.17*key);
        }
      }
      // Only the top editor's secondary camera uses this height. The stripe
      // follows the actual surface and respects the depth of occluding walls.
      if (sliceZ >= 0.) {
        float px = max(.0001, fwidth(localP.z));
        float d = abs(localP.z - sliceZ) / px;
        if (sliceReach > 0.) {
          float strength = 1. - smoothstep(0.,sliceReach,abs(localP.z - sliceZ));
          rgb = mix(rgb, vec3(.87,.43,.16), .38*strength);
        }
        rgb = mix(rgb, vec3(1.,.92,.77), 1.-smoothstep(1.65,2.6,d));
        rgb = mix(rgb, vec3(.77,.28,.09), 1.-smoothstep(.6,1.6,d));
      }
      gl_FragColor = vec4(mix(rgb, vec3(.937,.933,.914), diagram),1.);
    }
  `,
  });

// Analytical, scale-dependent contact shadows. Fading line coverage and
// screen-space antialiasing avoid moiré at oblique angles and low zoom.
function createFloor() {
  const material = new THREE.ShaderMaterial({
    extensions: { derivatives: true },
    uniforms: {
      body: { value: new THREE.Vector3() },
      castDir: { value: new THREE.Vector2() },
      cup: { value: new THREE.Vector3() },
      grid: { value: 1 },
      span: { value: 1 },
      stepSize: { value: 10 },
      background: { value: new THREE.Color(BG).convertLinearToSRGB() },
    },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = (modelMatrix * vec4(position,1.)).xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 body, background, cup;
      uniform vec2 castDir;
      uniform float grid, span, stepSize;
      float contact(vec2 q, float base, float radius, float height) {
        float d = length(q);
        float penumbra = max(1., radius*.12);
        float foot = 1. - smoothstep(base - penumbra*.4, base + penumbra, d);
        float ambient = 1. - smoothstep(.3*base, radius*1.37, d);
        float blur = clamp(height, radius * .39, radius * 1.25);
        float longShade = 1. - smoothstep(.4*base, radius + blur,
                                         length(q - castDir * blur * .58));
        return foot*.21 + ambient*.135 + longShade*.142;
      }
      void main() {
        vec2 xy = p / stepSize;
        vec2 fw = max(fwidth(xy), vec2(.00001));
        vec2 coverage = (1. - smoothstep(vec2(0.), fw * .92, abs(fract(xy+.5)-.5)))
                        * (1. - smoothstep(vec2(.18), vec2(.42), fw));
        float fade = 1. - smoothstep(.54, 1.8, length(p)/span);
        float line = max(coverage.x, coverage.y) * .068 * grid * fade;
        float dark = contact(p, body.x, body.y, body.z);
        if (cup.z > .5) dark += contact(p-cup.xy, 22., 36., 73.);
        gl_FragColor = vec4(background - (line + dark)*vec3(.97,1.,1.03),1.);
      }
    `,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
}

// Reference paper cup 72 × 73 mm. Its rolled lip, walls and base are visual
// aids only, and never enter the application's design mesh.
function referenceCup() {
  const contour = [
    [0, 0],
    [22, 0],
    [22.4, 1],
    [34, 70],
    [35.3, 70.4],
    [36, 71.7],
    [35.3, 72.8],
    [34.2, 73],
    [33.3, 72.1],
    [33.1, 70],
    [21.5, 1],
    [0, 1],
  ];
  const geo = new THREE.LatheGeometry(
    contour.map(([r, z]) => new THREE.Vector2(r, z)),
    80
  );
  geo.rotateX(Math.PI / 2);
  const inside = Float32Array.from({ length: geo.attributes.position.count }, (_, i) =>
    Number(i % contour.length >= 8)
  );
  geo.setAttribute('interior', new THREE.BufferAttribute(inside, 1));
  const mat = ceramic();
  mat.uniforms.tint.value.set('#adaba3').convertLinearToSRGB();
  return new THREE.Mesh(geo, mat);
}

export class Stage {
  constructor(canvas) {
    this.budget = previewBudget(navigator);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    // WebKit can discard a composited WebGL layer after a backing-store
    // resize (for example when an inspector opens). Keep its pixel size
    // stable. Both the projection and CSS still use the live aspect ratio.
    if ('WebKitPoint' in window || CSS.supports('-webkit-touch-callout: none')) {
      this.bufferSize = Math.round(
        Math.min(
          this.budget.webkit,
          Math.max(1024, Math.min(window.innerWidth, window.innerHeight) * Math.min(2, devicePixelRatio))
        )
      );
    }
    this.renderer.setClearColor(BG);
    this.scene = new THREE.Scene();
    this.clay = new THREE.Mesh(new THREE.BufferGeometry(), ceramic());
    this.floor = createFloor();
    this.cup = referenceCup();
    this.scene.add(this.clay, this.cup, this.floor);
  }

  setModel(model, mesh) {
    const { positions, indices } = mesh;
    if (this.mesh !== mesh) {
      this.mesh = mesh;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setIndex(new THREE.BufferAttribute(indices, 1));
      // In the loft, the interior rings run from the first cavity row to
      // the lip. Mark the floor's center separately for continuous, softly
      // shaded occlusion across the cap and up the wall.
      const inside = new Float32Array(positions.length / 3);
      const { innerStart, levels, floorIndex, ringSize } = mesh;
      inside.fill(1, innerStart, innerStart + (levels.length - floorIndex) * ringSize);
      inside[inside.length - 1] = 2;
      geo.setAttribute('interior', new THREE.BufferAttribute(inside, 1));
      geo.computeVertexNormals();
      this.clay.geometry.dispose();
      this.clay.geometry = geo;
      let radius = 0,
        base = 0,
        height = 0;
      for (let i = 0; i < positions.length; i += 3) {
        const r2 = positions[i] ** 2 + positions[i + 1] ** 2;
        radius = Math.max(radius, r2);
        height = Math.max(height, positions[i + 2]);
        if (positions[i + 2] <= 0.001) base = Math.max(base, r2);
      }
      this.bounds = { radius: Math.sqrt(radius), base: Math.sqrt(base), height };
    }
    const mat = this.clay.material.uniforms;
    mat.tint.value.set(model.color).convertLinearToSRGB();
    mat.bodyH.value = this.bounds.height;
    mat.bodyR.value = this.bounds.radius;
  }

  draw(camera, rig, dpr, grid, compare, inspection = false, resizing = false) {
    const { renderer } = this;
    const width = this.bufferSize || Math.round(rig.w * dpr);
    const heightPx = this.bufferSize || Math.round(rig.h * dpr);
    if (!resizing && (renderer.domElement.width !== width || renderer.domElement.height !== heightPx)) {
      renderer.setSize(width, heightPx, false);
    }
    this.drawScene(camera, rig, grid, compare, inspection);
  }

  drawInset(camera, rig, box, viewWidth, viewHeight, sliceZ = -1, sliceReach = 0) {
    const { renderer } = this;
    const { width, height } = renderer.domElement;
    // WebKit's drawing buffer may be square even for a tall, narrow display.
    const sx = width / viewWidth,
      sy = height / viewHeight;
    const x = Math.round(box.x * sx),
      y = height - Math.round((box.y + box.height) * sy);
    const w = Math.round((box.x + box.width) * sx) - x;
    const h = height - Math.round(box.y * sy) - y;
    const bg = this.floor.material.uniforms.background.value;
    try {
      renderer.setScissor(x, y, w, h);
      renderer.setScissorTest(true);
      renderer.setViewport(x, y, w, Math.max(1, h - Math.round(box.header * sy)));
      renderer.setClearColor(MINI_BG);
      bg.set(MINI_BG).convertLinearToSRGB();
      this.clay.material.uniforms.sliceZ.value = sliceZ;
      this.clay.material.uniforms.sliceReach.value = sliceReach;
      this.drawScene(camera, rig, false, false, false);
    } finally {
      this.clay.material.uniforms.sliceZ.value = -1;
      this.clay.material.uniforms.sliceReach.value = 0;
      renderer.setScissorTest(false);
      renderer.setScissor(0, 0, width, height);
      renderer.setViewport(0, 0, width, height);
      renderer.setClearColor(BG);
      bg.set(BG).convertLinearToSRGB();
    }
  }

  drawScene(camera, rig, grid, compare, inspection) {
    const { radius, base, height } = this.bounds;
    const { renderer, clay, floor, cup } = this;
    const yaw = camera.isPerspectiveCamera ? rig.pose.yaw : 0;
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    clay.material.uniforms.facing.value.set(sin, -cos, 0);
    clay.material.uniforms.diagram.value = camera.isPerspectiveCamera ? 0 : 0.45;
    clay.material.uniforms.inspection.value = inspection;
    cup.visible = Boolean(compare && camera.isPerspectiveCamera);
    if (cup.visible) {
      cup.position.set(rig.cupX, rig.cupY, 0);
      cup.material.uniforms.facing.value.set(sin, -cos, 0);
    }
    floor.visible = Boolean(camera.isPerspectiveCamera && rig.pose.pitch > 0);
    if (floor.visible) {
      const f = floor.material.uniforms;
      const span = Math.max(radius * 2, height, compare ? 130 : 0);
      floor.scale.setScalar(span * 6 + 100);
      f.span.value = span;
      f.body.value.set(base, radius, height);
      f.cup.value.set(cup.position.x, cup.position.y, Number(cup.visible));
      f.castDir.value.set(cos - 0.4 * sin, sin + 0.4 * cos);
      f.stepSize.value = span < 65 ? 5 : span > 250 ? 20 : 10;
      f.grid.value = Number(grid);
    }
    renderer.render(this.scene, camera);
  }

  dispose() {
    for (const item of this.scene.children) {
      item.geometry.dispose();
      item.material.dispose();
    }
    this.renderer.dispose();
  }
}
