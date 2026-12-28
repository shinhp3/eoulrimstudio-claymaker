import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const wk = process.argv.includes('--webkit');
const b = wk
  ? await webkit.launch()
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const url = 'http://127.0.0.1:4173/studio.html';
const errors = [];
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  p.setDefaultTimeout(7000);
  p.on('pageerror', (err) => errors.push(err.message));
  await p.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin === new URL(url).origin || ['data:', 'blob:'].includes(target.protocol))
      return route.continue();
    errors.push(target.host);
    return route.abort();
  });
  const act = (a) => p.locator('[data-act="' + a + '"]:visible').first();
  const click = (a) => act(a).click();
  const num = (k) => p.locator('#num-' + k);
  const tick = () =>
    p.evaluate(() => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))));
  const enter = async (k, v) => {
    await num(k).fill(String(v));
    await num(k).blur();
    await tick();
  };
  const value = async (k) => Number(await num(k).inputValue());
  await p.goto(url);
  await num('height').fill('175');
  await num('wall').click();
  assert.equal(await p.evaluate(() => document.activeElement.id), 'num-wall');
  await num('wall').fill('6');
  await click('view:front');
  await num('r').fill('49');
  await click('type:sharp');
  assert.equal(await act('type:sharp').getAttribute('aria-pressed'), 'true');
  await p.locator('summary').filter({ hasText: '세부 설정' }).click();
  await click('lock:z');
  assert.equal(await num('z').isDisabled(), true);
  await click('lock:none');
  await click('add');
  assert.match(await p.locator('.step b').innerText(), /11$/);
  await click('remove');
  assert.match(await p.locator('.step b').innerText(), /10$/);
  const step = await p.locator('.step b').innerText();
  const resetModel = async () => {
    await click('reset');
    await click('confirm-reset');
    await tick();
  };
  await resetModel();
  assert.equal(await act('view:front').getAttribute('aria-pressed'), 'true');
  assert.equal(await act('tool:profile').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('.step b').innerText(), step);
  assert.equal(await act('type:smooth').getAttribute('aria-pressed'), 'true');
  await click('undo');
  await click('view:perspective');
  assert.equal(await value('height'), 175);
  assert.equal(await value('wall'), 6);
  await enter('wall', 999);
  assert.equal(await value('wall'), 6);
  await click('view:top');
  await click('kind:flower');
  await enter('count', 8);
  await p.locator('summary').filter({ hasText: '높이별' }).click();
  await click('mode:rise');
  await enter('from', 20);
  await enter('twist', 55);
  await enter('slice', 72);
  await click('cut');
  assert.equal(await act('cut').getAttribute('aria-pressed'), 'false');
  await resetModel();
  assert.equal(await act('view:top').getAttribute('aria-pressed'), 'true');
  assert.equal(await act('tool:section').getAttribute('aria-pressed'), 'true');
  assert.equal(await act('cut').getAttribute('aria-pressed'), 'false');
  assert.equal(await value('slice'), 72);
  assert.ok(await num('slice').isVisible());
  assert.equal(await value('twist'), 0);
  await click('undo');
  assert.equal(await value('twist'), 55);
  await click('cut');
  // The auxiliary camera has no right to change the photo or the main lens.
  const photo = async () => {
    await click('capture');
    const image = await p.locator('#photo').getAttribute('src');
    await click('close');
    return image;
  };
  const original = await photo();
  const miniature = p.locator('.mini-turn');
  await miniature.press('ArrowRight');
  await miniature.press('ArrowDown');
  await tick();
  assert.ok((await photo()) === original, 'A miniature rotation leaked into the photo');
  await miniature.press('Enter');
  await click('view:perspective');
  assert.equal(await miniature.isVisible(), false);
  await click('compare');
  await click('fit');
  const centered = await photo();
  await resetModel();
  assert.equal(await act('compare').getAttribute('aria-pressed'), 'true');
  assert.equal(await value('height'), 162);
  await click('undo');
  assert.equal(await value('height'), 175);
  assert.ok((await photo()) === centered, 'reset and undo lost the 3D viewing angle');
  await click('capture');
  assert.equal(
    await p.locator('#photo').evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth;
    }),
    1024
  );
  await click('close');
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [393, 659],
    [412, 839],
    [412, 915],
    [768, 1024],
    [844, 390],
    [915, 412],
    [1024, 768],
    [1280, 720],
    [1920, 1080],
  ]) {
    await p.setViewportSize({ width, height });
    await p.reload();
    await tick();
    const issues = await p.evaluate(() => {
      const list = ['topbar', 'mobileTools', 'inspector', 'views', 'left', 'right'].map((id) =>
        document.getElementById(id)
      );
      return [document.body, document.documentElement, ...list]
        .filter((el) => el.clientWidth && el.scrollWidth - el.clientWidth > 1)
        .map((el) => el.id || el.tagName);
    });
    assert.deepEqual(issues, [], width + '×' + height + ' overflow');
    for (const action of ['json', 'changes', 'reset'])
      assert.ok(await act(action).isVisible(), action + ' ' + width);
    for (const view of ['front', 'top']) {
      await click('view:' + view);
      await tick();
      await miniature.waitFor();
      const overlaps = await p.evaluate(() => {
        const rect = (sel) => document.querySelector(sel).getBoundingClientRect();
        const a = rect('.mini-preview'),
          stage = rect('#stage');
        const conflicts = ['#views', '#stageTools', '#zoom'].filter((sel) => {
          const b = rect(sel);
          return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        });
        const nav = rect('#views');
        if (nav.right > stage.right + 1 || a.left < stage.left || a.bottom > stage.bottom)
          conflicts.push('outside');
        return conflicts;
      });
      assert.deepEqual(overlaps, [], view + ' ' + width + '×' + height + ' preview bounds');
      assert.equal(
        await p.locator('#viewport canvas').count(),
        2,
        'Only one WebGL canvas and its 2D overlay'
      );
    }
    if (width === 375) {
      await click('view:front');
      const grip = p.locator('.grip');
      const box = await p.locator('#inspector').boundingBox();
      const sheetHeight = (await p.locator('#right').boundingBox()).height;
      await p.mouse.move(box.x + 8, box.y + box.height * 0.55);
      await p.mouse.wheel(0, 110);
      await p.waitForFunction(() => document.getElementById('inspector').scrollTop > 10);
      assert.equal((await p.locator('#right').boundingBox()).height, sheetHeight);
      await p.locator('#inspector').evaluate((el) => (el.scrollTop = 0));
      const swipe = async (dy) => {
        const { x, y, width } = await grip.boundingBox();
        await p.mouse.move(x + width / 2, y + 10);
        await p.mouse.down();
        await p.mouse.move(x + width / 2, y + 10 + dy, { steps: 3 });
        await p.mouse.up();
        await tick();
      };
      const heightOfPanel = async () => (await p.locator('#right').boundingBox()).height;
      const start = await heightOfPanel();
      await swipe(-60);
      assert.ok(Math.abs((await heightOfPanel()) - start - 60) < 2);
      await swipe(35);
      assert.ok(Math.abs((await heightOfPanel()) - start - 25) < 2);
      await swipe(start);
      assert.equal(await p.locator('#right').isVisible(), false);
      await click('tool:profile');
      assert.ok(await num('r').isVisible());
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    wk ? 'WebKit' : 'Chrome',
    'focus transfer, lock, add/delete, invalid input, bands, independent capture, sheet gestures and 11 preview sizes'
  );
} finally {
  await b.close();
}
