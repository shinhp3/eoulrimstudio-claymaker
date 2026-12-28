// Start node server.mjs first. Then node tests/browser.mjs [--webkit].
// Playwright can be installed separately or pointed to via PLAYWRIGHT_PATH.
// No signup, image upload, chat service or production hostname is used.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildMesh } from '../studio/geometry.js';
import { bounds } from '../studio/project.js';

const require = createRequire(resolve('package.json'));
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const wk = process.argv.includes('--webkit');
const url = process.env.PORTABLE_HTML
  ? pathToFileURL(resolve(process.env.PORTABLE_HTML))
  : new URL('http://127.0.0.1:4173/studio.html');
const output = process.env.BROWSER_OUT;
const engine = wk ? 'webkit' : 'chrome';
if (output) await mkdir(output, { recursive: true });
const browser = wk
  ? await webkit.launch()
  : await chromium.launch({
      headless: true,
      channel: 'chrome',
      args: ['--enable-unsafe-swiftshader'],
    });

function inspectSTL(data, model) {
  const count = data.readUInt32LE(80);
  const expected = buildMesh(model, 'fine');
  assert.equal(count, expected.indices.length / 3);
  assert.ok(count > 100000);
  assert.equal(data.length, 84 + 50 * count);
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 9; j++) {
      const axis = j % 3,
        value = data.readFloatLE(84 + 50 * i + 12 + 4 * j);
      lo[axis] = Math.min(lo[axis], value);
      hi[axis] = Math.max(hi[axis], value);
    }
  }
  const xyz = hi.map((x, i) => x - lo[i]);
  const intended = bounds(expected);
  for (const [i, dim] of [190, intended.depth, 18].entries()) {
    assert.ok(Math.abs(xyz[i] - dim / 0.85) < 0.01, 'incorrect output size ' + xyz);
  }
  assert.equal(lo[2], 0);
  return { count, xyz };
}

// Find the solid selected marker on the rendered editing canvas, including
// the magnified plate inset. The test never modifies editor state directly.
async function selectedMarker(canvas, rightmost = false) {
  return canvas.evaluate((el, rightmost) => {
    const { width: w, height: h } = el;
    const pixels = el.getContext('2d').getImageData(0, 0, w, h).data;
    const rect = el.getBoundingClientRect(),
      dpr = w / rect.width;
    function accent(x, y) {
      const i = 4 * (y * w + x);
      return (
        Math.abs(pixels[i] - 170) < 5 &&
        Math.abs(pixels[i + 1] - 88) < 5 &&
        Math.abs(pixels[i + 2] - 57) < 5 &&
        pixels[i + 3] > 245
      );
    }
    if (rightmost) {
      for (let x = w - 1; x > w / 2; x--) {
        for (let y = Math.floor(h / 2 - 12 * dpr); y <= h * 0.68; y++) {
          if (accent(x, y)) return { x: rect.left + x / dpr - 4, y: rect.top + y / dpr };
        }
      }
      throw new Error('Missing right petal');
    }
    const r = Math.round(3 * dpr);
    for (let y = r; y < h - r; y++)
      for (let x = r; x < w - r; x++) {
        if (accent(x, y) && accent(x - r, y) && accent(x + r, y) && accent(x, y - r) && accent(x, y + r)) {
          return { x: rect.left + x / dpr, y: rect.top + y / dpr };
        }
      }
    throw new Error('Selected handle was not rendered.');
  }, rightmost);
}

try {
  const context = await browser.newContext({
    ...devices[wk ? 'iPhone 15' : 'Pixel 7'],
    locale: 'ko-KR',
    reducedMotion: 'reduce',
    isMobile: true,
    hasTouch: true,
    acceptDownloads: true,
    serviceWorkers: 'block',
  });
  const errors = [];
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin === url.origin || ['data:', 'blob:'].includes(target.protocol))
      return route.continue();
    errors.push('External request blocked: ' + target.host);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  const canvas = page.locator('#viewport canvas[aria-label]');
  const byAct = (name, scope = '') => page.locator(scope + ' [data-act="' + name + '"]:visible').first();
  const tap = (name, scope) => byAct(name, scope).tap();
  const tool = (name) => tap('tool:' + name, '#mobileTools');
  const frames = () =>
    page.evaluate(
      () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())))
    );
  // A click can leave a 1–3 level colour variation from compositing. Check
  // the visible image, not compression, transient hover states or PNG bytes.
  async function visualChange(a, b) {
    if (a.equals(b)) return 0;
    return page.evaluate(
      async (data) => {
        const [a, b] = await Promise.all(
          data.map(async (base64) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + base64;
            await image.decode();
            const node = document.createElement('canvas');
            node.width = image.naturalWidth;
            node.height = image.naturalHeight;
            const ctx = node.getContext('2d');
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, node.width, node.height).data;
          })
        );
        if (a.length !== b.length) throw Error('The viewport moved during the gesture');
        let changed = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (
            Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) >
            8
          )
            changed++;
        }
        return (changed * 4) / a.length;
      },
      [a.toString('base64'), b.toString('base64')]
    );
  }
  const setNumber = async (key, value) => {
    const input = page.locator('#num-' + key);
    await input.fill(String(value));
    await input.blur();
    await frames();
    assert.equal(Number(await input.inputValue()), value, key);
  };
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), tap(name, '#dialog')]);
    assert.equal(await file.failure(), null);
    const data = await readFile(await file.path());
    if (output) await writeFile(join(output, engine + '-' + file.suggestedFilename()), data);
    return { data, name: file.suggestedFilename() };
  };
  const menu = () => tap('project', '#topbar');
  const project = async () => {
    await menu();
    const file = await download('json');
    if (await page.locator('#dialog').isVisible()) await tap('close', '#dialog');
    return JSON.parse(file.data.toString('utf8'));
  };
  const cdp = wk ? null : await context.newCDPSession(page);
  async function gesture(start, end, surface = canvas, whileHeld) {
    const dispatch = async (type, points) => {
      if (cdp)
        return cdp.send('Input.dispatchTouchEvent', {
          type: 'touch' + type,
          touchPoints: type === 'End' ? [] : points.map((p, id) => ({ ...p, id: id + 1 })),
        });
      // Playwright WebKit exposes real taps but no multi-touch move API.
      // Replay standard touch PointerEvents against the actual canvas.
      await surface.evaluate(
        (el, { type, points }) => {
          const event = 'pointer' + { Start: 'down', Move: 'move', End: 'up' }[type];
          points.forEach(({ x, y }, i) =>
            el.dispatchEvent(
              new PointerEvent(event, {
                bubbles: true,
                cancelable: true,
                clientX: x,
                clientY: y,
                pointerId: i + 40,
                pointerType: 'touch',
                button: 0,
                buttons: type === 'End' ? 0 : 1,
              })
            )
          );
        },
        { type, points }
      );
    };
    await dispatch('Start', start);
    for (let i = 1; i <= 6; i++)
      await dispatch(
        'Move',
        start.map((p, j) => ({
          x: p.x + ((end[j].x - p.x) * i) / 6,
          y: p.y + ((end[j].y - p.y) * i) / 6,
        }))
      );
    if (whileHeld) {
      await frames();
      await whileHeld();
    }
    await dispatch('End', end);
    await frames();
  }

  await page.goto(url.href);
  await canvas.waitFor();
  const mini = page.locator('.mini-turn');
  const fold = page.locator('.mini-toggle');
  const miniImage = async () => page.screenshot({ clip: await mini.boundingBox(), scale: 'css' });
  assert.equal(await mini.isVisible(), false);
  await tap('category:0', '#inspector');
  await tap('preset:plate', '#inspector');
  await tool('profile');
  await byAct('view:front').waitFor();
  assert.equal(await byAct('view:front').getAttribute('aria-pressed'), 'true');
  const current = async () =>
    Number((await page.locator('#inspector .step b').innerText()).match(/\d+/)[0]);
  for (let n = 0; n < 6; n++) {
    const point = await current();
    if (point === 3) break;
    await tap('select:' + (point < 3 ? point : point - 2), '#inspector');
  }
  assert.equal(await current(), 3);
  const point = async () =>
    Promise.all(['r', 'z'].map(async (k) => Number(await page.locator('#num-' + k).inputValue())));
  assert.deepEqual(await point(), [80, 5]);
  await frames();
  assert.ok(await mini.isVisible());
  const initialPlate = await miniImage();
  const frontTip = await selectedMarker(canvas);
  await gesture([frontTip], [{ x: frontTip.x - 14, y: frontTip.y - 12 }], canvas, async () => {
    assert.ok(
      (await visualChange(initialPlate, await miniImage())) > 0.003,
      '3D front preview was stale during drag'
    );
  });
  assert.ok(
    (await visualChange(initialPlate, await miniImage())) > 0.003,
    'front shape did not persist after dragging'
  );
  await tap('undo');
  await frames();
  assert.deepEqual(await point(), [80, 5]);
  assert.ok(
    (await visualChange(initialPlate, await miniImage())) < 0.001,
    'undo must restore the 3D preview'
  );
  // Folding the preview restores the original full-width inset used for
  // the slicer fixtures. Check that the same drag still produces that model.
  await fold.tap();
  await frames();
  assert.equal(await mini.isVisible(), false);
  const a = await selectedMarker(canvas);
  await gesture([a], [{ x: a.x - 12, y: a.y - 8 }]);
  const [r, z] = await point();
  assert.ok(r < 80 && z > 5, 'expected a two-axis edit, got ' + [r, z]);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await tap('undo');
  const undo = await project();
  assert.deepEqual([undo.profile[2].r, undo.profile[2].z], [80, 5]);
  await tap('redo');
  const redo = await project();
  assert.deepEqual([redo.profile[2].r, redo.profile[2].z], [r, z]);
  console.log(engine, 'front edit + undo/redo', r, z);

  await tap('view:top');
  await frames();
  assert.equal(await fold.getAttribute('aria-expanded'), 'false');
  await fold.tap();
  await frames();
  assert.ok(await mini.isVisible());
  await tap('kind:flower', '#inspector');
  await setNumber('count', 5);
  await setNumber('count', 6);
  await setNumber('bulge', 14);
  await setNumber('sharp', 62);
  const six = await project();
  const first = await miniImage();
  const layerToggle = page.locator('#inspector summary').filter({ hasText: '높이별 단면' });
  await layerToggle.tap();
  await setNumber('slice', 50);
  assert.equal(await page.locator('.slice-value').innerText(), '50% · 8 mm');
  assert.equal(await page.locator('.mini-height').innerText(), '50%');
  assert.ok(
    (await visualChange(first, await miniImage())) > 0.002,
    'preview did not mark the current height'
  );
  assert.deepEqual(await project(), six, 'viewing a slice edited the design');
  await setNumber('slice', 100);
  await layerToggle.tap();
  await frames();
  assert.equal(await page.locator('.mini-height').textContent(), '');
  assert.ok((await visualChange(first, await miniImage())) < 0.001, 'preview stripe leaked after closing');
  const frame = await mini.boundingBox();
  const center = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  await gesture([center], [{ x: center.x + 24, y: center.y + 20 }], mini);
  assert.ok((await visualChange(first, await miniImage())) > 0.04, 'dragging the preview must rotate it');
  assert.deepEqual(await project(), six, 'rotating the preview must leave the design unchanged');
  await mini.tap();
  await frames();
  assert.ok(
    (await visualChange(first, await miniImage())) < 0.001,
    'tap must return the miniature to its original angle'
  );
  const tip = await selectedMarker(canvas, true);
  const pull = () =>
    gesture([tip], [{ x: tip.x - 14, y: tip.y }], canvas, async () => {
      assert.ok(
        (await visualChange(first, await miniImage())) > 0.003,
        '3D top preview was stale during drag'
      );
    });
  await pull();
  const linked = (await project()).section.points;
  assert.ok(linked[0].radius < 0.99, 'petal drag did not reach the tip');
  assert.ok(
    linked.every((p, i) => p.radius === (i % 2 ? 1 : linked[0].radius)),
    'repeated petal edits'
  );
  await tap('undo');
  assert.ok(await page.locator('input[data-key="symmetry"]').isVisible());
  await page.locator('input[data-key="symmetry"]').tap();
  await frames();
  await pull();
  const sculpted = await project();
  const free = sculpted.section.points;
  assert.ok(free[0].radius < 0.99 && free.slice(1).every((p) => p.radius === 1), 'independent radial edit');
  // The edited +X petal sits on the cut plane. Verify the displayed front
  // coordinate, transfer the whole pattern, edit a new profile and undo both.
  const gain = (1 + sculpted.section.bulge) * free[0].radius;
  await tap('view:front');
  await frames();
  const beforeSwap = await point();
  assert.ok(Math.abs(beforeSwap[0] - sculpted.profile[2].r * gain) < 0.01);
  assert.equal(beforeSwap[1], sculpted.profile[2].z);
  await tool('presets');
  await tap('category:1', '#inspector');
  await tap('preset:cup', '#inspector');
  const cup = await project();
  assert.equal(cup.preset, 'cup');
  assert.equal(cup.profile.at(-1).z, 95);
  assert.deepEqual(cup.section, sculpted.section);
  const mapped = cup.profile.findIndex((p) => Math.abs(p.z - (95 * z) / 16) < 0.001);
  assert.ok(mapped > 0, 'lost the normalized front height when switching presets');
  assert.ok(Math.abs(cup.profile[mapped].r - (38 * r) / 80) < 0.001, 'the local radial offset was lost');
  await tap('view:front');
  await frames();
  const cupPoint = await point();
  const cupIndex = (await current()) - 1;
  const sourcePoint = cup.profile[cupIndex];
  assert.ok(Math.abs(cupPoint[0] - sourcePoint.r * gain) < 0.01);
  const handle = await selectedMarker(canvas);
  await gesture([handle], [{ x: handle.x + 11, y: handle.y - 9 }]);
  const moved = await project();
  assert.deepEqual(moved.section, cup.section);
  assert.ok(moved.profile[cupIndex].r > sourcePoint.r && moved.profile[cupIndex].z > sourcePoint.z);
  assert.ok(Math.abs((await point())[0] - moved.profile[cupIndex].r * gain) < 0.01);
  await tap('undo');
  assert.deepEqual(await project(), cup);
  await tap('undo');
  assert.deepEqual(await project(), sculpted);
  await tap('view:top');
  console.log(engine, 'top-to-front sync, pattern transfer, new profile drag and undo passed');
  await tap('undo');
  await tap('undo');
  assert.deepEqual(await project(), six, 'two undos restore symmetry and all radii');
  console.log(engine, 'symmetric and independent petal drags passed');
  await tap('view:perspective');
  await frames();
  assert.equal(await page.locator('.mini-preview').isVisible(), false);
  console.log(engine, 'live front and top previews, orbit, folding and undo passed');
  const box = await canvas.boundingBox();
  const xy = (x, y) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  const stageImage = () => page.locator('#stage').screenshot({ scale: 'css' });
  // The initial beauty shot is oblique. Centering explicitly uses 0°/0°.
  const initialAngle = await stageImage();
  await tap('fit');
  await frames();
  const before = await stageImage();
  assert.ok((await visualChange(initialAngle, before)) > 0.01, 'center must restore the straight-on view');
  await gesture([xy(0.45, 0.45)], [xy(0.62, 0.57)]);
  const rotated = await stageImage();
  assert.ok((await visualChange(before, rotated)) > 0.01, 'rotation did not redraw');
  await gesture([xy(0.3, 0.45), xy(0.7, 0.45)], [xy(0.22, 0.51), xy(0.82, 0.51)]);
  assert.ok((await visualChange(rotated, await stageImage())) > 0.01, 'pinch did not redraw');
  await tap('fit');
  await frames();
  assert.ok(
    (await visualChange(before, await stageImage())) < 0.001,
    'the first tap after a pinch should fit the model'
  );
  if (!(await page.locator('#num-width').isVisible())) await tool('dimensions');
  await setNumber('width', 190);
  await setNumber('height', 18);
  await setNumber('wall', 3.2);
  const saved = await project();
  assert.deepEqual(
    [
      saved.preset,
      saved.section.kind,
      saved.section.count,
      saved.section.bulge,
      saved.section.sharp,
      saved.wall,
    ],
    ['plate', 'flower', 6, 0.14, 0.62, 3.2]
  );
  await page.reload();
  await canvas.waitFor();
  assert.deepEqual(await project(), saved, 'automatic restore');
  await menu();
  await tap('reset', '#dialog');
  await tap('confirm-reset', '#dialog');
  assert.equal((await project()).section.kind, 'circle');
  await menu();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tap('load', '#dialog')]);
  await chooser.setFiles({
    name: 'six-petals.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  await frames();
  assert.deepEqual(await project(), saved, 'JSON reimport');
  const invalid = { ...saved };
  delete invalid.preset;
  await menu();
  const [badFile] = await Promise.all([page.waitForEvent('filechooser'), tap('load', '#dialog')]);
  await badFile.setFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(invalid)),
  });
  await page.locator('#notice').filter({ hasText: '프로젝트 파일' }).waitFor();
  assert.deepEqual(await project(), saved, 'a rejected import must keep the previous model');
  // Make file decoding finish after the user has dismissed the project menu.
  // A late result must not replace a project or close a newly opened dialog.
  await page.evaluate(() => {
    const original = File.prototype.text;
    File.prototype.text = async function () {
      File.prototype.text = original;
      const value = await original.call(this);
      return new Promise((resolve) => {
        window.finishRead = () => resolve(value);
      });
    };
  });
  await menu();
  const [late] = await Promise.all([page.waitForEvent('filechooser'), tap('load', '#dialog')]);
  await late.setFiles({
    name: 'slow.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...saved, name: '늦게 읽은 프로젝트' })),
  });
  await page.waitForFunction(() => typeof window.finishRead === 'function');
  assert.ok(await byAct('load', '#dialog').isDisabled());
  await tap('close', '#dialog');
  await menu();
  await page.evaluate(() => window.finishRead());
  await frames();
  assert.ok(await page.locator('#dialog').isVisible());
  await tap('close', '#dialog');
  assert.deepEqual(await project(), saved, 'cancelled import must not overwrite a project');
  console.log(engine, 'pinch + orbit, autosave, reset and JSON passed');

  await tool('export');
  await page.locator('#filename').fill('six-petals');
  await page.locator('#quality').selectOption('fine');
  await page.locator('#purpose').selectOption('master');
  await page.locator('#shrink').fill('100');
  assert.ok(await byAct('download', '#dialog').isDisabled());
  await page.locator('#shrink').fill('15');
  await page.waitForFunction(
    () =>
      !document.querySelector('[data-act="download"]').disabled ||
      document.querySelector('#result').classList.contains('error'),
    null,
    { timeout: 30000 }
  );
  const label = await page.locator('#result').innerText();
  assert.match(label, /검사 통과/);
  await page.locator('#support summary').tap();
  await page.locator('#inspection canvas').first().waitFor();
  await frames();
  assert.equal(await page.locator('#inspection canvas').count(), 2);
  const file = await download('download');
  assert.equal(file.name, 'six-petals-master-15pct.stl');
  const printed = inspectSTL(file.data, saved);
  assert.deepEqual(await project(), saved, 'shrinkage must not mutate the source');
  assert.deepEqual(errors, []);
  console.log(engine, 'PASS', page.viewportSize(), printed, label);
} finally {
  await browser.close();
}
