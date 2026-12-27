// Optional local integration test. Run node server.mjs, then
// node tests/order.mjs [--webkit]. All service calls are intercepted.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(resolve('package.json'));
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const wk = process.argv.includes('--webkit');
const origin = 'http://127.0.0.1:4173';
const sampleLink = 'https://images.invalid/studio/mock.png';
const browser = wk
  ? await webkit.launch()
  : await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--enable-unsafe-swiftshader', '--disable-background-networking'],
    });

try {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    locale: 'ko-KR',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const errors = [],
    uploads = [];
  let failNextBoot = false,
    failNextUpload = false;

  // Replace the two service IDs before the first script can use them.
  await context.addInitScript(() => {
    let config;
    Object.defineProperty(window, 'OrderConfig', {
      get: () => config,
      set: (value) => {
        config = { ...value, CHANNEL_TALK_PLUGIN_KEY: 'test-channel', IMGBB_API_KEY: 'test-image' };
      },
    });
    window.mockChannel = { boots: 0, callbacks: 0, messages: [] };
  });
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
    if (url.host === 'cdn.jsdelivr.net' && req.resourceType() === 'stylesheet') {
      return route.fulfill({ contentType: 'text/css', body: '' });
    }
    if (url.href === 'https://cdn.channel.io/plugin/ch-plugin-web.js') {
      const reject = failNextBoot;
      failNextBoot = false;
      return route.fulfill({
        contentType: 'application/javascript',
        body: `
        window.ChannelIO = (command,options,arg) => {
          const calls = window.mockChannel;
          if (command==='boot') {
            if (options.pluginKey!=='test-channel') throw Error('Expected mock channel key');
            calls.boots++;
            const complete=() => {
              calls.callbacks++;
              arg(${reject ? "new Error('Simulated SDK failure')" : 'null'});
            };
            if (arg && calls.hold) calls.release=complete;
            else if (arg) setTimeout(complete,0);
          } else if (command==='openChat') calls.messages.push(arg);
          else throw Error('Unexpected channel operation');
        };
      `,
      });
    }
    if (url.href === 'https://api.imgbb.com/1/upload') {
      const headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'OPTIONS, POST',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
      const form = req.postData() || '';
      const field = (name) => form.split('name="' + name + '"\r\n\r\n')[1]?.split('\r\n')[0];
      if (req.method() !== 'POST' || field('key') !== 'test-image')
        errors.push('Unexpected upload parameters');
      uploads.push({ name: field('name'), image: field('image') });
      const reject = failNextUpload;
      failNextUpload = false;
      return route.fulfill({
        headers,
        json: reject ? { success: false } : { success: true, data: { display_url: sampleLink } },
      });
    }
    errors.push('Rejected external request to ' + url.host);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', async (d) => {
    errors.push(d.message());
    await d.dismiss();
  });

  const act = (scope, name) =>
    scope
      .locator('[data-act="' + name + '"]:visible')
      .first()
      .click();
  const setNumber = async (scope, key, value) => {
    const el = scope.locator('#num-' + key);
    await el.fill(String(value));
    await el.blur();
    assert.equal(Number(await el.inputValue()), value);
  };
  const inspectPhoto = async (scope) => {
    const photo = scope.locator('#photo');
    const result = await photo.evaluate(async (img) => {
      await img.decode();
      // Check for a rendered object rather than an empty capture.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, 32, 32);
      const reds = ctx.getImageData(0, 0, 32, 32).data.filter((_, i) => i % 4 === 0);
      return [img.naturalWidth, img.naturalHeight, Math.max(...reds) - Math.min(...reds)];
    });
    assert.deepEqual(result.slice(0, 2), [1024, 1024]);
    assert.ok(result[2] > 15);
    const png = await photo.getAttribute('src');
    assert.ok(png.startsWith('data:image/png;base64,'));
    return png;
  };
  const verifyUpload = async (upload, png) => {
    assert.ok(upload?.image && upload.image.length > 1000);
    // The shared uploader may compress larger PNG captures to WebP/JPEG.
    if (upload.image === png.split(',')[1]) return;
    const size = await page.evaluate(async (bytes) => {
      const image = new Image();
      image.src = 'data:image/' + (bytes.startsWith('UklG') ? 'webp' : 'jpeg') + ';base64,' + bytes;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }, upload.image);
    assert.deepEqual(size, [1024, 1024]);
  };

  await page.goto(origin + '/index.html');
  await page.locator('#btnStartOrder').click();
  await page.locator('#estimateNoticeConfirm').click();
  await page.locator('[data-tier-id="standard"]').click();
  const next = () => page.locator('#btnNext').click();
  await next();
  await page.locator('[data-image-source="none"]').click();
  const frame = page.frameLocator('#studioFrame');
  const open = async () => {
    await page.locator('#btnOpenStudio').click();
    await frame.locator('#viewport canvas[aria-label]').waitFor();
    assert.equal(await frame.locator('#topbar [data-act="quote"]').innerText(), '주문서에 담기');
  };
  await open();
  const unwanted = await page.evaluate(() => {
    const frame = document.querySelector('#studioFrame').contentWindow;
    const send = (origin, source, data) =>
      window.dispatchEvent(new MessageEvent('message', { origin, source, data }));
    const fake = { type: 'studio-complete', widthCm: 1, depthCm: 2, heightCm: 3, shape: 'etc' };
    send(location.origin, window, fake);
    send('https://example.invalid', frame, fake);
    send(location.origin, frame, { type: 'unknown' });
    send(location.origin, frame, null);
    send(location.origin, window, { type: 'studio-cancel' });
    return [document.querySelector('#studioOverlay').hidden, OrderState.getState().dims.x];
  });
  assert.deepEqual(unwanted, [false, '']);
  await act(frame, 'cancel');
  await page.locator('#studioOverlay').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#imageList img').count(), 0);
  await open();
  await act(frame, 'category:0');
  await act(frame, 'preset:curve-plate');
  await setNumber(frame, 'width', 190.3);
  await setNumber(frame, 'depth', 147.6);
  await setNumber(frame, 'height', 21.6);
  await act(frame, 'quote');
  const design = await inspectPhoto(frame);
  assert.ok((await frame.locator('#dialog').innerText()).includes('190.3 × 147.6 × 21.6 mm'));
  await act(frame, 'photo-action');
  await page.locator('#studioOverlay').waitFor({ state: 'hidden' });
  await page.locator('#imageList img').waitFor();
  const matches = await page.evaluate(async (data) => {
    const [item] = OrderState.getState().images;
    const actual = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(item.file);
    });
    return actual === data && item.file.type === 'image/png';
  }, design);
  assert.equal(matches, true);
  assert.equal(uploads.length, 0, 'Returning to the form must not upload anything');
  await next();
  await page.locator('#description').fill('Local simulated order');
  await next();
  assert.equal(await page.locator('[data-shape="etc"]').getAttribute('aria-checked'), 'true');
  const dims = await Promise.all(['X', 'Y', 'Z'].map((axis) => page.locator('#dim' + axis).inputValue()));
  assert.deepEqual(dims, ['190', '148', '22']);
  await next();
  await page.locator('#contactEmail').fill('local-test@example.invalid');
  await next();
  const getChat = async () => {
    await page.waitForFunction(() => window.mockChannel.messages.length > 0);
    const chat = await page.evaluate(() => window.mockChannel);
    assert.equal(chat.messages.length, 1);
    assert.ok(chat.messages[0].includes(sampleLink));
    return chat;
  };
  const order = await getChat();
  assert.ok(order.messages[0].includes('190 × 148 × 22 mm'));
  assert.equal(uploads.length, 1);
  await verifyUpload(uploads[0], design);
  console.log('PASS iframe cancel, unexpected messages, PNG transfer, order form mm and mock chat');

  await page.goto(origin + '/studio.html');
  await page.locator('#viewport canvas[aria-label]').waitFor();
  await act(page, 'category:1');
  await act(page, 'preset:foot-cup');
  await setNumber(page, 'width', 97.5);
  await setNumber(page, 'wall', 3.3);
  await act(page, 'quote');
  const photo = await inspectPhoto(page);
  assert.equal(uploads.length, 1);
  assert.equal(await page.evaluate(() => window.mockChannel.boots), 0);
  const confirm = () => act(page, 'photo-action');
  const retry = async (text) => {
    await page.locator('#photo-note').filter({ hasText: text }).waitFor();
    assert.equal(await page.evaluate(() => window.mockChannel.messages.length), 0);
  };
  failNextBoot = true;
  await confirm();
  await retry('채널톡에 연결할 수 없습니다');
  assert.equal(uploads.length, 1);
  failNextUpload = true;
  await confirm();
  await retry('업로드하지 못했습니다');
  await confirm();
  const standalone = await getChat();
  assert.equal(standalone.boots, 2);
  assert.equal(standalone.callbacks, 2);
  assert.equal(uploads.length, 3);
  assert.match(uploads[2].name, /^studio_quote_\d+$/);
  await verifyUpload(uploads[2], photo);
  for (const text of ['97.5 × 97.5 × 65 mm', '벽 두께 3.3 mm', '바닥 두께 5 mm', '굽 높이 9 mm']) {
    assert.ok(standalone.messages[0].includes(text), text);
  }
  // Cancel while the SDK is still connecting, then deliver the late callback.
  await page.reload();
  await page.locator('#viewport canvas[aria-label]').waitFor();
  await page.evaluate(() => {
    window.mockChannel.hold = true;
  });
  await act(page, 'quote');
  await confirm();
  await page.waitForFunction(() => Boolean(window.mockChannel.release));
  await page.locator('#dialog .actions [data-act="close"]').click();
  await page.evaluate(() => window.mockChannel.release());
  await page.waitForTimeout(400);
  assert.equal(uploads.length, 3, 'cancelled inquiry must not upload');
  assert.deepEqual(await page.evaluate(() => window.mockChannel.messages), []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS standalone SDK and upload failure retries, image and mm, ' + (wk ? 'WebKit' : 'Chrome')
  );
} finally {
  await browser.close();
}
