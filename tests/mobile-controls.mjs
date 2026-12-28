// Touch regression for sheet resizing, scrolling, view alignment and direct save.
// Start node server.mjs, then node tests/mobile-controls.mjs [--webkit].
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const wk = process.argv.includes('--webkit');
const engine = wk ? 'webkit' : 'chrome';
const url = process.env.PORTABLE_HTML
  ? pathToFileURL(resolve(process.env.PORTABLE_HTML))
  : new URL('http://127.0.0.1:4173/studio.html');
const browser = wk
  ? await webkit.launch()
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });

try {
  const page = await browser.newPage({
    ...devices[wk ? 'iPhone 15' : 'Pixel 7'],
    locale: 'ko-KR',
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    acceptDownloads: true,
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    const dest = new URL(route.request().url());
    if (dest.origin === url.origin || ['blob:', 'data:'].includes(dest.protocol)) return route.continue();
    errors.push(dest.href);
    return route.abort();
  });
  const tick = () =>
    page.evaluate(
      () =>
        new Promise((ok) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok)))
        )
    );
  const act = (id) => page.locator('[data-act="' + id + '"]:visible').first();
  const tap = (id) => act(id).tap();
  const input = (id) => page.locator('#num-' + id);
  const enter = async (key, n) => {
    await input(key).fill(String(n));
    await input(key).blur();
    await tick();
    assert.equal(Number(await input(key).inputValue()), n);
  };
  const panel = page.locator('#right');
  const handle = panel.locator('.grip');
  const inside = page.locator('#inspector');
  const canvas = page.locator('#viewport canvas[aria-label]');
  const height = async () => Math.round((await panel.boundingBox()).height);
  const buffer = () =>
    page.locator('#viewport canvas').evaluateAll((nodes) => nodes.map((el) => [el.width, el.height]));
  const scroll = () => inside.evaluate((el) => el.scrollTop);
  const summary = () => act('changes').locator('span').innerText();
  const save = async (action = () => tap('json')) => {
    assert.equal(await page.locator('dialog').isVisible(), false);
    const [file] = await Promise.all([page.waitForEvent('download'), action()]);
    assert.equal(await file.failure(), null);
    assert.match(file.suggestedFilename(), /\.clay\.json$/);
    return JSON.parse(await readFile(await file.path(), 'utf8'));
  };
  async function shot(id) {
    if (!process.env.BROWSER_OUT) return;
    await mkdir(process.env.BROWSER_OUT, { recursive: true });
    await tick();
    await page.screenshot({
      path: join(process.env.BROWSER_OUT, engine + '-' + id + '.png'),
      scale: 'css',
    });
  }

  const cdp = wk ? null : await page.context().newCDPSession(page);
  // Chrome drives native touch, WebKit uses touch pointer replay for drag.
  async function finger(surface, type, x, y) {
    if (cdp)
      return cdp.send('Input.dispatchTouchEvent', {
        type: 'touch' + type,
        touchPoints: type === 'End' || type === 'Cancel' ? [] : [{ x, y, id: 1 }],
      });
    return surface.evaluate(
      (node, { type, x, y }) => {
        const event = {
          Start: 'pointerdown',
          Move: 'pointermove',
          End: 'pointerup',
          Cancel: 'pointercancel',
        }[type];
        node.dispatchEvent(
          new PointerEvent(event, {
            isPrimary: true,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
            pointerId: 42,
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: type === 'End' ? 0 : 1,
          })
        );
      },
      { type, x, y }
    );
  }
  async function resize(offsets, cancel = false) {
    const rect = await handle.boundingBox(),
      start = await height(),
      sizes = await buffer();
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    const samples = [];
    await finger(handle, 'Start', x, y);
    for (const dy of offsets) {
      await finger(handle, 'Move', x, y - dy);
      await tick();
      samples.push(await height());
      assert.ok(
        Math.abs((await height()) - start - dy) <= 2,
        'sheet did not follow touch ' + samples + ' from ' + start + ' delta ' + dy
      );
      assert.deepEqual(await buffer(), sizes, 'canvas reallocated during drag');
    }
    await finger(handle, cancel ? 'Cancel' : 'End', x, y - offsets.at(-1));
    await tick();
    assert.ok(
      Math.abs((await height()) - start - (cancel ? 0 : offsets.at(-1))) <= 2,
      'sheet moved on release'
    );
    console.log(
      engine,
      cancel ? 'cancelled resize' : 'live heights',
      start,
      samples.join(' '),
      await height()
    );
  }

  await page.goto(url.href);
  await handle.waitFor();
  await tap('category:0');
  await tap('preset:plate');
  await tap('project');
  await page.locator('#rename').fill('봄 접시');
  await page.locator('#rename').blur();
  await page.locator('#dialog [data-act=close]').first().tap();
  await tap('view:top');
  await tick();
  const symmetry = inside.locator('[data-key=symmetry]');
  assert.equal(await symmetry.isChecked(), true);
  assert.equal(await symmetry.evaluate((el) => !!el.closest('details')), false);
  await tap('tool:section');
  assert.ok(await act('symmetry').isVisible(), 'a collapsed sheet hid the symmetry switch');
  await tap('symmetry');
  assert.equal(await act('symmetry').getAttribute('aria-pressed'), 'false');
  await tap('undo');
  await tap('tool:section');
  assert.equal(await symmetry.isChecked(), true);
  assert.equal(await summary(), '수정 내역');
  await resize([12, 25, 39, 52, 67, 81, 100]);
  await resize([-15, -33, -46], true);
  const raised = await height();
  const list = await inside.boundingBox();
  const sx = list.x + 9,
    sy = list.y + list.height - 24;
  if (cdp) {
    await finger(inside, 'Start', sx, sy);
    for (let i = 1; i <= 8; i++) await finger(inside, 'Move', sx, sy - 15 * i);
    await finger(inside, 'End', sx, sy - 120);
  } else {
    // Mobile WebKit has neither wheel nor touch-move injection in Playwright.
    // Use its native scroll container; interaction.mjs also drives a real
    // wheel against the narrow layout from a desktop WebKit context.
    await inside.evaluate((el) => el.scrollBy(0, 145));
  }
  await page.waitForFunction(() => document.getElementById('inspector').scrollTop > 30);
  await tick();
  assert.equal(await height(), raised);
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.equal(await summary(), '수정 내역');
  console.log(engine, 'inner scroll', await scroll(), 'panel', raised);
  // Stop any fling and put the inspector at a reproducible scroll position.
  await inside.evaluate((el) => {
    el.scrollTop = 0;
  });
  await tap('kind:flower');
  const countTrack = inside.locator('input[type=range][data-key=count]');
  async function dragTrack(vertical) {
    await inside.evaluate((el) => (el.scrollTop = 75));
    await tick();
    const r = await countTrack.boundingBox();
    const x = r.x + r.width * 0.4,
      y = r.y + r.height / 2;
    await finger(countTrack, 'Start', x, y);
    // Replay the provisional native track input on the synthetic pointer path.
    if (wk)
      await countTrack.evaluate((el) => {
        el.value = '8';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    for (let i = 1; i <= 10; i++)
      await finger(countTrack, 'Move', x + (vertical ? 0 : i * 9), y - (vertical ? i * 7 : 0));
    await finger(
      countTrack,
      vertical && wk ? 'Cancel' : 'End',
      x + (vertical ? 0 : 90),
      y - (vertical ? 70 : 0)
    );
    await tick();
  }
  await dragTrack(true);
  if (!wk) assert.ok((await scroll()) > 90, 'a swipe over a slider should still scroll');
  assert.equal(await input('count').inputValue(), '6', 'vertical swipe edited the flower');
  assert.equal(await summary(), '수정 1개');
  assert.equal(await height(), raised);
  await dragTrack(false);
  assert.ok(Number(await input('count').inputValue()) > 6);
  await tap('undo');
  assert.equal(await input('count').inputValue(), '6', 'slider must be a single transaction');
  await countTrack.tap();
  await tick();
  assert.ok(Number(await input('count').inputValue()) > 6, 'direct slider taps must still work');
  await tap('undo');
  assert.equal(await input('count').inputValue(), '6');
  console.log(engine, 'slider scroll, horizontal gesture, tap and undo passed');
  await enter('aspect', 78);
  await enter('rotation', 38);
  await page.locator('summary').filter({ hasText: '높이별' }).tap();
  await enter('twist', -9);

  // Repainting the same path can round one antialiased pixel differently.
  // Compare every rendered handle center before rasterization. The selected
  // handle and its halo share a center. The drag below still uses real pixels.
  async function positionsAfter(action) {
    await canvas.evaluate((el) => {
      const ctx = el.getContext('2d');
      const arc = ctx.arc;
      el.centers = new Map();
      ctx.arc = function (x, y, ...args) {
        el.centers.set([x, y].join(','), { x, y });
        return arc.call(this, x, y, ...args);
      };
    });
    await action();
    await tick();
    const positions = await canvas.evaluate((el) => {
      const points = [...el.centers.values()];
      delete el.getContext('2d').arc;
      delete el.centers;
      return points.sort((a, b) => a.x - b.x || a.y - b.y);
    });
    assert.equal(positions.length, 12);
    return positions;
  }
  const original = await positionsAfter(() => enter('slice', 80));
  assert.equal(await page.locator('.slice-value').innerText(), '80% · 12.8 mm');
  assert.equal(await page.locator('.mini-height').innerText(), '80%');
  const switchBox = await symmetry.boundingBox();
  const scroller = await inside.boundingBox();
  assert.ok(switchBox.y >= scroller.y && switchBox.y + switchBox.height <= scroller.y + scroller.height);
  assert.equal(await summary(), '수정 4개');
  assert.equal(
    await panel.locator('#num-rotation').evaluate((el) => el.closest('.field').dataset.edited),
    'changed'
  );
  await shot('editing');
  const model = await save();
  assert.deepEqual([model.section.rotation, model.section.aspect, model.section.twist], [38, 0.78, -9]);
  const aligned = await positionsAfter(() => tap('fit'));
  assert.notDeepEqual(original, aligned, 'rotated top view did not realign');
  assert.ok(Math.abs(aligned[0].y - aligned.at(-1).y) < 1e-6, 'opposite tips are not horizontal');
  assert.deepEqual(await positionsAfter(() => tap('fit')), aligned, 'centering twice changed the axis');
  assert.deepEqual(await save(), model, 'camera changes leaked into model');
  await shot('aligned');
  await tap('undo');
  await tick();
  assert.equal((await save()).section.twist, 0, 'view reset consumed an undo');
  await tap('redo');
  await tick();
  assert.deepEqual(await save(), model);
  // The first ray of this rotated six-petal model must actually be
  // horizontal. Pull its visible tip, then check the radial edit in JSON.
  const tip = await canvas.evaluate((el) => {
    const rect = el.getBoundingClientRect(),
      w = el.width,
      h = el.height;
    const pixels = el.getContext('2d').getImageData(0, 0, w, h).data;
    for (let x = w - 1; x > w / 2; x--) {
      for (let y = Math.floor(h * 0.4); y < h * 0.69; y++) {
        const i = 4 * (y * w + x);
        if (
          Math.abs(pixels[i] - 170) < 4 &&
          Math.abs(pixels[i + 1] - 88) < 4 &&
          Math.abs(pixels[i + 2] - 57) < 4 &&
          pixels[i + 3] > 245
        )
          return { x: rect.x + (x * rect.width) / w - 4, y: rect.y + (y * rect.height) / h };
      }
    }
    throw Error('Missing aligned control');
  });
  await finger(canvas, 'Start', tip.x, tip.y);
  for (let delta = 3; delta <= 12; delta += 3) await finger(canvas, 'Move', tip.x - delta, tip.y);
  await finger(canvas, 'End', tip.x - 12, tip.y);
  await tick();
  const pulled = (await save()).section;
  assert.ok(pulled.points[0].radius < 0.98, 'drag missed the aligned point');
  assert.ok(pulled.points.every((p, i) => p.radius === (i % 2 ? 1 : pulled.points[0].radius)));
  assert.equal(pulled.rotation, 38);
  await tap('undo');
  await tick();
  assert.deepEqual(await save(), model);
  await tap('changes');
  const items = page.locator('#diff-list button');
  assert.equal(await items.count(), 4);
  const link = items.filter({ hasText: '패턴 회전' });
  assert.deepEqual(await link.locator('span').allTextContents(), ['패턴 회전', '0°', '38°']);
  await shot('changes');
  await link.tap();
  await tick();
  assert.equal(await page.locator('dialog').isVisible(), false);
  const target = await input('rotation').boundingBox(),
    current = await inside.boundingBox();
  assert.ok(
    target.y >= current.y - 1 && target.y + target.height < current.y + current.height + 1,
    'revealed control is clipped'
  );
  assert.equal(await height(), raised);
  await shot('jump');
  const savedScroll = await scroll();
  await resize([-13, -28, -44]);
  assert.ok(Math.abs(savedScroll - (await scroll())) <= 2, 'changed scroll offset during drag');
  const editHeight = await height();
  const layers = inside.locator('details').filter({ hasText: '높이별 단면' });
  if (!(await layers.evaluate((el) => el.open))) await layers.locator('summary').tap();
  const rotationY = async () => (await input('rotation').boundingBox()).y;
  const initialY = await rotationY();
  const checkEditor = async (view, tool) => {
    assert.equal(await act('view:' + view).getAttribute('aria-pressed'), 'true', 'view changed on reset');
    assert.equal(await act('tool:' + tool).getAttribute('aria-pressed'), 'true', 'tool changed on reset');
    assert.equal(await height(), editHeight);
    assert.equal(await inside.locator('.gallery').count(), 0);
  };
  await tap('reset');
  await page.locator('#dialog [data-act=close]').first().tap();
  await tick();
  assert.deepEqual(await save(), model);
  await tap('reset');
  await shot('reset');
  await tap('confirm-reset');
  await tick();
  await checkEditor('top', 'section');
  assert.equal(await layers.evaluate((el) => el.open), true);
  assert.equal(await input('slice').inputValue(), '80');
  assert.equal(await input('rotation').inputValue(), '0');
  assert.ok(Math.abs((await rotationY()) - initialY) <= 2, 'reset scrolled away from the edited field');
  assert.ok(await page.locator('.mini-preview').isVisible());
  await shot('reset-top');
  const fresh = await save();
  assert.equal(fresh.preset, 'plate');
  assert.equal(fresh.name, '봄 접시');
  assert.equal(fresh.section.kind, 'circle');
  assert.equal(await summary(), '수정 내역');
  await tap('undo');
  await tick();
  await checkEditor('top', 'section');
  assert.equal(await input('rotation').inputValue(), '38');
  assert.ok(Math.abs((await rotationY()) - initialY) <= 2, 'undo scrolled away from the edited field');
  assert.deepEqual(await save(), model);
  assert.equal(await summary(), '수정 4개');
  await tap('redo');
  await tick();
  await checkEditor('top', 'section');
  assert.deepEqual(await save(), fresh);
  await tap('undo');
  await tap('tool:profile');
  const point = await inside.locator('.step b').innerText();
  await tap('project');
  await page.locator('#dialog [data-act=reset]').tap();
  await tap('confirm-reset');
  await tick();
  await checkEditor('front', 'profile');
  assert.equal(await page.locator('.mini-height').textContent(), '');
  assert.equal(await input('below').isVisible(), false);
  assert.equal(await act('lock:both').isVisible(), false);
  assert.equal(await inside.locator('.step b').innerText(), point);
  assert.deepEqual(await save(), fresh);
  await tap('undo');
  await tap('tool:dimensions');
  await tap('compare');
  await tap('reset');
  await tap('confirm-reset');
  await tick();
  await checkEditor('perspective', 'dimensions');
  assert.equal(await input('floor').isVisible(), false);
  assert.equal(await act('compare').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await save(), fresh);
  await tap('undo');
  assert.deepEqual(await save(), model);
  await input('wall').fill('4.8');
  const keyboard = await save(() => page.keyboard.press('Control+s'));
  assert.equal(keyboard.wall, 4.8);
  await input('wall').fill('4.2');
  const direct = await save();
  assert.equal(direct.wall, 4.2);
  await page.reload();
  await handle.waitFor();
  assert.equal(await summary(), '수정 5개');
  assert.deepEqual(await save(), direct);
  // Open a slice, cross the phone landscape and tablet breakpoints and return.
  await tap('view:top');
  if (!(await layers.evaluate((el) => el.open))) await layers.locator('summary').tap();
  await enter('slice', 52);
  const initialSize = page.viewportSize();
  for (const size of [{ width: 915, height: 412 }, { width: 1024, height: 768 }, initialSize]) {
    await page.setViewportSize(size);
    await tick();
    assert.equal(await layers.evaluate((el) => el.open), true);
    assert.equal(await input('slice').inputValue(), '52');
    assert.equal(await page.locator('.mini-height').innerText(), '52%');
  }
  assert.deepEqual(await save(), direct);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    engine,
    'axis, unchanged JSON, navigation, reset, undo, keyboard and direct save, reload'
  );
} finally {
  await browser.close();
}
