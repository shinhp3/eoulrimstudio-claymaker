// node tests/endurance.mjs [--webkit]. Uses the same optional PLAYWRIGHT_PATH
// as browser.mjs. All responses are local fixtures, including the JS modules.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const batches = Number(process.env.ENDURANCE_BATCHES ?? 4);
if (!Number.isSafeInteger(batches) || batches < 1 || batches > 1000)
  throw Error('ENDURANCE_BATCHES must be an integer from 1 to 1000');
const timeout = Math.max(90000, 10000 * batches);
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const wk = process.argv.includes('--webkit');
const browser = wk
  ? await webkit.launch()
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });

async function exercise() {
  const page = await browser.newPage({
    ...devices[wk ? 'iPhone 15' : 'Pixel 7'],
    locale: 'ko-KR',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const origin = 'http://127.0.0.1:4173';
  await page.route('**/*', async (route) => {
    const { origin: host, pathname } = new URL(route.request().url());
    if (host === origin && pathname === '/') {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <div id="stage" style="position:absolute;inset:0 0 38%"></div>`,
      });
    }
    if (host === origin && /^\/studio\/(vendor\/)?[\w.-]+\.js$/.test(pathname)) {
      return route.fulfill({
        contentType: 'text/javascript',
        body: await readFile(new URL('..' + pathname, import.meta.url)),
      });
    }
    errors.push('Unexpected request ' + route.request().url());
    return route.abort();
  });
  await page.goto(origin);
  const cdp = wk ? null : await page.context().newCDPSession(page);
  const heapKiB = [];
  async function sampleHeap() {
    if (!cdp) return;
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    heapKiB.push(Math.round(usedSize / 1024));
  }

  const setup = await page.evaluate(async () => {
    const { Viewport } = await import('/studio/viewport.js');
    const { buildMesh } = await import('/studio/geometry.js');
    const { createModel, presets } = await import('/studio/presets.js');
    const vp = new Viewport(document.getElementById('stage'), { error: console.error });
    const { renderer } = vp.stage;
    const { info } = renderer;
    const stats = () => ({ ...info.memory, programs: info.programs.length, frame: info.render.frame });
    const tick = () => new Promise(requestAnimationFrame);
    const render = async (i, quality) => {
      const t = i % 36,
        p = Math.floor(i / 36) % presets.length;
      const model = createModel(presets[p].id);
      const view = ['front', 'top', 'perspective'][Math.floor(t / 12)];
      model.profile[1].r *= 1 + 0.04 * Math.sin(t / 3);
      Object.assign(model.section, {
        kind: ['flower', 'wave', 'polygon', 'ellipse'][p % 4],
        mode: 'rise',
        bulge: 0.08 + 0.03 * Math.sin(t / 4),
        dip: 0.05,
        twist: t - 18,
        rotation: t,
        aspect: p % 4 === 3 ? 0.84 : 1,
      });
      vp.update(model, buildMesh(model, quality), {
        view,
        selected: 1,
        grid: t % 5 !== 0,
        compare: t >= 30,
        slice: 0.55 + (0.45 * (t % 12)) / 11,
      });
      if (t % 12 === 0) vp.fit();
      else if (view === 'perspective') vp.rig.move(4, 1, true);
      else vp.zoom(1.005);
      await tick();
    };
    // Compile both materials and show the reference cup before the baseline.
    for (let i = 0; i < 36; i++) await render(i, 'draft');
    await tick();
    const baseline = stats();
    window.batch = async (first) => {
      const times = [],
        start = performance.now();
      const frame = info.render.frame;
      for (let i = first; i < first + 144; i++) {
        const begin = performance.now();
        await render(i, i % 6 === 5 ? 'preview' : 'draft');
        times.push(performance.now() - begin);
        const current = stats();
        if (
          current.geometries > baseline.geometries ||
          current.textures > baseline.textures ||
          current.programs > baseline.programs ||
          renderer.getContext().isContextLost()
        ) {
          throw Error('Unexpected WebGL state at edit ' + i + ': ' + JSON.stringify(current));
        }
      }
      return { times, ms: performance.now() - start, frames: info.render.frame - frame, stats: stats() };
    };
    window.snapshot = stats;
    window.release = () => {
      vp.dispose();
      return { ...info.memory };
    };
    return { baseline, width: vp.canvas.width, height: vp.canvas.height };
  });
  assert.equal(setup.baseline.geometries, 3);
  const times = [];
  let elapsed = 0,
    last;
  await sampleHeap();
  for (let i = 0; i < 144 * batches; i += 144) {
    const result = await page.evaluate((first) => window.batch(first), i);
    // Per batch: 144 editor views plus 96 small scissored perspective views.
    assert.equal(result.frames, 240, 'one main pass per edit and one preview pass per orthographic edit');
    times.push(...result.times);
    elapsed += result.ms;
    last = result.stats;
    await sampleHeap();
  }
  // No gestures, model edits, or scheduler calls during this interval.
  await page.waitForTimeout(800);
  assert.deepEqual(await page.evaluate(() => window.snapshot()), last, 'unexpected idle rendering');
  const disposed = await page.evaluate(() => window.release());
  assert.deepEqual(disposed, { geometries: 0, textures: 0 });
  assert.deepEqual(errors, []);
  times.sort((a, b) => a - b);
  const percentile = (fraction) => +times[Math.ceil(fraction * times.length) - 1].toFixed(2);
  console.log(
    wk ? 'iPhone 15 emulation, WebKit, local modules' : 'Pixel 7 emulation, Chrome, local modules',
    {
      setup,
      last,
      changes: times.length,
      elapsedMs: Math.round(elapsed),
      heapAfterGC: cdp
        ? { firstKiB: heapKiB[0], lastKiB: heapKiB.at(-1), peakKiB: Math.max(...heapKiB) }
        : null,
      heapKiB:
        heapKiB.length <= 20
          ? heapKiB
          : heapKiB.filter((_, index) => index % Math.ceil(batches / 10) === 0),
      editToAnimationFrameMs: { median: percentile(0.5), p95: percentile(0.95), max: percentile(1) },
      idleFramesIn800ms: 0,
      disposed,
    }
  );
}

let timer;
try {
  await Promise.race([
    exercise(),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(`Endurance run exceeded ${timeout / 1000} s`)), timeout);
    }),
  ]);
} finally {
  clearTimeout(timer);
  await browser.close();
}
