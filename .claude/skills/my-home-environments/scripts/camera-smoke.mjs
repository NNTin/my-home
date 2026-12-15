import { answeredInfrastructure } from './infrastructure.mjs';
import { siteBase } from './site-base.mjs';
import { loadingScreenGone } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { figureStill, holding, settled, WALK_HUD } from './waits.mjs';
import { addSiteScript, launch } from './browser.mjs';

const { SITE_TOKEN: token = '' } = process.env;
const base = siteBase();
const host = new URL(base).host;
const out = process.argv[2];
const redact = (text) => {
  let safe = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) safe = safe.split(token).join('[redacted]');
  return safe;
};

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail === '' ? '' : `: ${redact(detail)}`}`);
  if (!ok) failures.push(name);
};
const errors = [];

function parseMultipart(body, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType ?? '');
  const parts = {};
  if (!boundary || !body) return parts;
  const marker = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
  let start = body.indexOf(marker);
  while (start !== -1) {
    const next = body.indexOf(marker, start + marker.length);
    if (next === -1) break;
    const part = body.subarray(start + marker.length + 2, next - 2);
    const split = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, split).toString('utf8');
    const name = /name="([^"]*)"/.exec(head)?.[1];
    if (name) {
      parts[name] = {
        type: /content-type:\s*([^\r\n]+)/i.exec(head)?.[1],
        data: part.subarray(split + 4),
      };
    }
    start = next;
  }
  return parts;
}

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

function checkUpload(label, request, homeId) {
  const parts = parseMultipart(request.postDataBuffer(), request.headers()['content-type']);
  let meta;
  try {
    meta = JSON.parse(parts.meta?.data.toString('utf8') ?? '');
  } catch {
    meta = undefined;
  }
  const pose = meta?.pose;
  check(
    `${label}: the "meta" part has a valid pose`,
    Boolean(
      pose &&
      ['x', 'y', 'z'].every((k) => finite(pose.position?.[k])) &&
      finite(pose.yaw) &&
      finite(pose.pitch) &&
      Math.abs(pose.pitch) <= Math.PI / 2 &&
      (pose.fovH === undefined || (pose.fovH > 0 && pose.fovH < Math.PI)) &&
      typeof meta.takenAt === 'string' &&
      meta.sensors?.source,
    ),
    JSON.stringify(pose),
  );
  const image = parts.image?.data ?? Buffer.alloc(0);
  check(
    `${label}: the "image" part is a JPEG of a sensible size`,
    image.length > 1000 &&
      image.length < 25 * 1024 * 1024 &&
      image[0] === 0xff &&
      image[1] === 0xd8 &&
      /^image\/jpeg/.test(parts.image?.type ?? ''),
    `${parts.image?.type}, ${image.length} bytes`,
  );
  const now = new Date().toISOString();
  const stored = { contentType: 'image/webp', width: 320, height: 240, byteSize: 1 };
  return {
    id: `camera-smoke-${label}-not-stored`.replace(/\W+/g, '-'),
    homeId,
    levelId: meta?.levelId ?? null,
    pose,
    capturedRoomId: null,
    capturedRoomName: null,
    capturedRoomStatus: 'none',
    room: null,
    levelInModel: true,
    takenAt: meta?.takenAt ?? now,
    note: meta?.note ?? '',
    tags: meta?.tags ?? [],
    requestId: null,
    image: stored,
    thumbnail: stored,
    sensors: meta?.sensors ?? null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    purgeAt: null,
  };
}

async function open(browser, label, { denyCamera = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  if (!denyCamera) await context.grantPermissions(['camera'], { origin: base });
  const uploads = [];
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (request.method() === 'POST' && /\/api\/homes\/[^/]+\/photos$/.test(request.url())) {
      const homeId = decodeURIComponent(request.url().split('/').at(-2));
      const photo = checkUpload(`${label} #${uploads.length + 1}`, request, homeId);
      uploads.push(photo);
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(photo),
      });
    }
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  if (denyCamera) {
    await addSiteScript(context, () => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('refused', 'NotAllowedError'));
    });
  }
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`${label}: pageerror: ${error.message}`));
  await page.goto(new URL('/?walk=first&hints=off', base).href, {
    waitUntil: 'networkidle',
    timeout: TIMEOUT.PAGE,
  });
  if (new URL(page.url()).host !== host) throw new Error('ended on another host (login redirect?)');
  await page.locator(WALK_HUD).waitFor({ timeout: TIMEOUT.PAGE });
  await loadingScreenGone(page, TIMEOUT.PAGE);
  await settled(page);
  return { context, page, uploads };
}

async function syntheticJpeg(page) {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 4032;
    canvas.height = 3024;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, '#6a8caf');
    gradient.addColorStop(1, '#d9c7a3');
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return window.btoa(text);
  });
  return { name: 'camera.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
}

const steppedFrom = ([x, z]) => {
  const { dataset } = document.querySelector('[data-testid=walk-hud]');
  return dataset.x !== x || dataset.z !== z;
};

const saved = async (page) => {
  await page.getByRole('button', { name: 'Save photo' }).tap();
  return page
    .getByText('Photo saved')
    .waitFor({ timeout: TIMEOUT.PHOTO })
    .then(
      () => true,
      () => false,
    );
};

const SELF_CHECK_MS = 300_000;

async function measurementSelfCheck(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`measurement page: pageerror: ${error.message}`));
  await page.goto(new URL('/?android=measure', base).href, {
    waitUntil: 'domcontentloaded',
    timeout: TIMEOUT.PAGE,
  });
  if (new URL(page.url()).host !== host) throw new Error('ended on another host (login redirect?)');
  await page.getByRole('button', { name: /without AR/ }).tap({ timeout: TIMEOUT.PAGE });
  const result = page.locator(
    '[data-testid=objects-check][data-state=passed], [data-testid=objects-check][data-state=failed]',
  );
  const text = await result.textContent({ timeout: SELF_CHECK_MS }).then(
    (shown) => shown ?? '',
    () => 'the check did not finish',
  );
  const lines = text.split('\n');
  const about = (start) => lines.filter((line) => line.includes(start));
  const passed = (start) => about(start).length > 0 && about(start).every((l) => !/FAILED/.test(l));
  check(
    'the measurement page draws the home as Walk does, outside AR',
    passed('the home as Walk draws it'),
    about('the home as Walk draws it').join(' | ') || text,
  );
  check(
    'the detector, MagicTouch and the embedder load and run in the worker',
    [
      'detector in the worker',
      'MagicTouch in the worker',
      'embedder in the worker',
      'detector on a test picture',
      'MagicTouch on a test picture',
    ].every(passed),
    lines.filter((line) => /detector|MagicTouch|embedder/.test(line)).join(' | ') || text,
  );
  check(
    'EdgeTAM loads and makes a mask in the worker',
    passed('EdgeTAM in the worker') && passed('EdgeTAM on a test picture'),
    about('EdgeTAM').join(' | ') || text,
  );
  await context.close();
}

async function smoke() {
  const browser = await launch({
    args: [
      '--no-sandbox',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
    ],
  });
  try {
    {
      const { context, page, uploads } = await open(browser, 'in-page camera');
      await page.getByRole('button', { name: 'Take photo' }).tap();
      const shutter = page.getByRole('button', { name: 'Take the photo' });
      await page
        .waitForFunction(
          () => {
            const button = document.querySelector('.camera-shutter');
            return button !== null && !button.disabled;
          },
          null,
          { timeout: TIMEOUT.ANSWER },
        )
        .catch(() => undefined);
      const size = await page
        .locator('.camera-view video')
        .evaluate((video) => [video.videoWidth, video.videoHeight]);
      check('the viewfinder shows the camera', size[0] > 0 && size[1] > 0, size.join('x'));
      check('the shutter is ready once the camera runs', await shutter.isEnabled());
      await shutter.tap();
      await page.getByRole('region', { name: 'New photo' }).waitFor({ timeout: TIMEOUT.ANSWER });
      await page.getByLabel('Note').fill('camera-smoke: not stored');
      check('the photo of the page camera is saved', await saved(page));
      check('exactly one upload was sent', uploads.length === 1, String(uploads.length));
      await context.close();
    }

    {
      const { context, page, uploads } = await open(browser, 'camera app', { denyCamera: true });
      await page.getByRole('button', { name: 'Take photo' }).tap();
      const alert = await page
        .locator('.camera-view [role=alert]')
        .textContent({ timeout: TIMEOUT.REACTS })
        .catch(() => '');
      check('a refused camera is explained', /not allowed/.test(alert), alert);
      await page.getByLabel('Camera app').setInputFiles(await syntheticJpeg(page));
      await page.getByRole('region', { name: 'New photo' }).waitFor({ timeout: TIMEOUT.ANSWER });
      check('the photo of the camera app is saved', await saved(page));
      await page.getByRole('button', { name: 'Done' }).tap();
      await page.getByRole('button', { name: 'Take photo' }).tap();
      await page.getByLabel('Gallery').setInputFiles(await syntheticJpeg(page));
      await page.getByRole('region', { name: 'New photo' }).waitFor({ timeout: TIMEOUT.ANSWER });
      check('a photo from the gallery is saved', await saved(page));
      check('two uploads were sent', uploads.length === 2, String(uploads.length));
      await context.close();
    }

    {
      const { context, page } = await open(browser, 'reload', { denyCamera: true });
      const hud = page.locator(WALK_HUD);
      await page.getByRole('button', { name: 'Overview' }).tap();
      const start = await hud.evaluate((element) => ({ ...element.dataset }));
      await holding(page, 'w', 'the figure to walk forward', steppedFrom, [start.x, start.z]);
      await figureStill(page);
      const walked = await hud.evaluate((element) => ({ ...element.dataset }));
      await holding(page, 'a', 'the figure to step left', steppedFrom, [walked.x, walked.z]);
      await figureStill(page);
      const moved = await hud.evaluate((element) => ({ ...element.dataset }));
      check('the figure walked before the photo', moved.x !== start.x || moved.z !== start.z);
      await page.getByRole('button', { name: 'Take photo' }).tap();
      const chooser = page.waitForEvent('filechooser', { timeout: TIMEOUT.REACTS });
      await page.locator('label.camera-alt', { hasText: 'Camera app' }).tap();
      await chooser;
      const before = await hud.evaluate((element) => ({ ...element.dataset }));
      await page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
      const back = await hud.waitFor({ timeout: TIMEOUT.PAGE }).then(
        () => true,
        () => false,
      );
      check('walk mode is back after the reload', back);
      if (back) {
        const after = await hud.evaluate((element) => ({ ...element.dataset }));
        check(
          'the figure is back where the shutter was tapped',
          ['x', 'z', 'yaw', 'level'].every((k) => before[k] === after[k]),
          `${JSON.stringify(before)} -> ${JSON.stringify(after)}`,
        );
        check(
          'the overview is back',
          await page.getByRole('button', { name: 'First person' }).isVisible(),
        );
        const notice =
          (await page
            .getByRole('alert')
            .textContent()
            .catch(() => '')) ?? '';
        check('the lost photo is explained', /please take it again/.test(notice), notice);
      }
      await page.screenshot({ path: out, timeout: TIMEOUT.SHOT }).catch(() => undefined);
      await context.close();
    }
    await measurementSelfCheck(browser);
    check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
    console.log(`screenshot ${out}`);
  } finally {
    await browser.close();
  }
}

smoke().then(
  () => {
    console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'camera smoke test passed');
    process.exit(failures.length ? 1 : 0);
  },
  (error) => {
    console.error(`FAILED: ${redact(error.message)}`);
    process.exit(1);
  },
);
