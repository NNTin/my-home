import { hostSource, mcpClient, readApp, VIEWER_TYPE } from './mcp-app.mjs';
import { launch } from './browser.mjs';
import { recordCheck } from './parts.mjs';
import { siteBase } from './site-base.mjs';
import { TIMEOUT } from './timeouts.mjs';

const base = siteBase();
const { MCP_KEY: key = '' } = process.env;
const [out] = process.argv.slice(2);
const ROOM = 'Kitchen';
const PICTURE = 'canvas[data-frame]';

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail === '' ? '' : `: ${detail}`}`);
  recordCheck(name, ok);
  if (!ok) failed += 1;
};

const spread = (data) => {
  let [low, high] = [255, 0];
  for (let i = 0; i < data.length; i += 4) {
    const light = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    if (light < low) low = light;
    if (light > high) high = light;
  }
  return (high - low) / 255;
};

async function pixelSpread(page, shot) {
  const decode = async (url, measure) => {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('cannot decode the shot of the picture'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const drawing = canvas.getContext('2d');
    drawing.drawImage(image, 0, 0);
    return measure(drawing.getImageData(0, 0, canvas.width, canvas.height).data);
  };
  const url = `data:image/png;base64,${shot.toString('base64')}`;
  return page.evaluate(`(${decode})(${JSON.stringify(url)}, ${spread})`);
}

const client = mcpClient(base, key);
const app = await readApp(client, ROOM);
check(
  'show_home is the one tool with a UI resource, and the scene is for the app only',
  app.tool === 'show_home' && app.appOnly.join() === 'get_viewer_scene',
  `${app.tool} names ${app.uri}; for the app only: ${app.appOnly.join(', ') || 'none'}`,
);
check(
  'resources/read answers the viewer as one HTML that declares nothing',
  app.resource.mimeType === VIEWER_TYPE &&
    typeof app.resource.text === 'string' &&
    JSON.stringify(app.resource._meta?.ui?.csp) === '{}',
  `${app.resource.mimeType}, ${Math.round((app.resource.text?.length ?? 0) / 1000)} kB`,
);
check(
  `show_home answers the ${ROOM}`,
  app.result.isError !== true && app.result.structuredContent?.focus?.id === app.room.id,
);

const other = app.rooms.find((room) => room.id !== app.room.id);
const browser = await launch();

const MAX_IMAGE_BYTES = 300_000;
const CAPTURE_MS = 5000;
const ANSWER_BYTES = 1_000_000;
const FIRST_RENDER_MS = 60_000;
const RENDER_MS = 20_000;
const ANGLES_MS = 60_000;
const measure = async (page, data, mimeType = 'image/png') => {
  const read = async (url, spreadOf) => {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('the capture is no image a browser can decode'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const drawing = canvas.getContext('2d');
    drawing.drawImage(image, 0, 0);
    const pixels = drawing.getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] + pixels[i + 1] + pixels[i + 2] < 150) dark += 1;
    return { width: canvas.width, height: canvas.height, spread: spreadOf(pixels), dark };
  };
  return page.evaluate(
    `(${read})(${JSON.stringify(`data:${mimeType};base64,${data}`)}, ${spread})`,
  );
};
{
  const page = await (await browser.newContext()).newPage();
  const capture = async (args) => {
    const from = performance.now();
    const result = await client.callTool({ name: 'capture_top_down', arguments: args });
    return { result, ms: performance.now() - from };
  };
  try {
    const { result, ms } = await capture({});
    const [text, image] = result.content ?? [];
    const stated = result.structuredContent?.images?.[0] ?? {};
    check(
      'capture_top_down answers what the plan shows, then the PNG',
      result.isError !== true &&
        image?.type === 'image' &&
        image.mimeType === 'image/png' &&
        text?.type === 'text',
      `${(result.content ?? []).map((c) => c.type).join(', ')} in ${Math.round(ms)} ms`,
    );
    const bytes = Buffer.from(image?.data ?? '', 'base64').length;
    check(
      'the picture is under its cap',
      bytes > 0 && bytes <= MAX_IMAGE_BYTES,
      `${Math.round(bytes / 1000)} kB`,
    );
    check('it came within its time', ms <= CAPTURE_MS, `${Math.round(ms)} ms`);
    const drawn = await measure(page, image.data);
    check(
      'it has the size its answer states, the asked long side',
      drawn.width === stated.width &&
        drawn.height === stated.height &&
        Math.max(drawn.width, drawn.height) === 1024,
      `${drawn.width} x ${drawn.height}`,
    );
    check('it is not empty: its pixels vary', drawn.spread > 0.5, drawn.spread.toFixed(2));
    const again = await capture({});
    check('the same call draws the same bytes', again.result.content?.[1]?.data === image.data);
    const plain = await capture({ labels: false });
    const unlabelled = await measure(page, plain.result.content[1].data);
    check(
      'the room names and areas are written in: a font is there',
      drawn.dark - unlabelled.dark > 500,
      `${drawn.dark - unlabelled.dark} more dark pixels with labels`,
    );
    const room = await capture({ roomId: app.room.id, width: 512 });
    const taken = room.result.structuredContent?.images?.[0]?.taken ?? {};
    const whole = stated.taken?.rectangle ?? {};
    check(
      `asked for the ${ROOM}, it covers that room's rectangle inside the plan's`,
      room.result.structuredContent?.room?.id === app.room.id &&
        taken.rectangle?.minX >= whole.minX &&
        taken.rectangle?.maxX <= whole.maxX &&
        taken.metresPerPixel < stated.taken?.metresPerPixel * 2,
      JSON.stringify(taken.rectangle),
    );
  } catch (error) {
    check('capture_top_down draws the plan', false, String(error.message).split('\n')[0]);
  }
  if (app.tools.includes('capture_current_view')) {
    const taken = async (name, args) => {
      const from = performance.now();
      const result = await client.callTool({ name, arguments: args });
      const ms = Math.round(performance.now() - from);
      if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text}`);
      const images = result.content.filter((c) => c.type === 'image');
      const drawn = [];
      for (const image of images) drawn.push(await measure(page, image.data, image.mimeType));
      const stated = result.structuredContent?.images ?? [];
      const said = result.content.filter((c) => c.type === 'text').map((c) => c.text);
      const sized =
        images.length === stated.length &&
        result.content.map((c) => c.type).join() ===
          stated.flatMap(() => ['text', 'image']).join() &&
        said.every((line, index) => line.startsWith(`${stated[index].label}: camera at [`)) &&
        JSON.stringify(result.structuredContent).length < 4000 &&
        images.every((image) => image.mimeType === 'image/jpeg') &&
        drawn.every(
          (one, index) => one.width === stated[index].width && one.height === stated[index].height,
        );
      const bytes = images.map((image) => Buffer.from(image.data, 'base64').length);
      return { result, images, drawn, stated, sized, bytes, ms };
    };
    const kB = (bytes) => bytes.map((b) => Math.round(b / 1000)).join(', ');
    try {
      const first = await taken('capture_current_view', {});
      check(
        'capture_current_view answers a JPEG of the stated size, under its cap, that is not empty',
        first.sized &&
          first.images.length === 1 &&
          first.drawn[0].width === 768 &&
          first.bytes[0] <= MAX_IMAGE_BYTES &&
          first.drawn[0].spread > 0.3,
        `${first.drawn[0]?.width} x ${first.drawn[0]?.height}, ${kB(first.bytes)} kB, spread ${first.drawn[0]?.spread.toFixed(2)}`,
      );
      const again = await taken('capture_current_view', { roomId: app.room.id });
      check(
        `asked for the ${ROOM}, it is another picture`,
        again.sized &&
          again.result.structuredContent?.room?.id === app.room.id &&
          again.images[0].data !== first.images[0].data,
      );
      const angles = await taken('capture_multiple_angles', {});
      check(
        'capture_multiple_angles answers four different pictures in one answer',
        angles.sized &&
          angles.images.length === 4 &&
          new Set(angles.images.map((image) => image.data)).size === 4 &&
          angles.drawn.every((one) => one.spread > 0.3) &&
          angles.bytes.reduce((sum, b) => sum + b, 0) <= ANSWER_BYTES,
        `${kB(angles.bytes)} kB`,
      );
      const scene = (await client.callTool({ name: 'get_viewer_scene', arguments: {} }))
        .structuredContent;
      const piece = scene.placements[0] ?? scene.home.openings[0];
      const close = await taken('capture_selected_object', { useId: piece.id });
      check(
        'capture_selected_object answers a close-up of one piece',
        close.sized &&
          close.result.structuredContent?.piece?.id === piece.id &&
          close.drawn[0].spread > 0.2,
        piece.name,
      );
      const above = await taken('capture_top_down', { style: 'render' });
      check(
        'capture_top_down with style "render" answers the model from above',
        above.sized && above.stated[0]?.taken?.kind === 'camera' && above.drawn[0].spread > 0.3,
      );
      check(
        'the first picture came within its time, one more and four within theirs',
        first.ms <= FIRST_RENDER_MS && again.ms <= RENDER_MS && angles.ms <= ANGLES_MS,
        `first ${first.ms} ms, one more ${again.ms} ms, four angles ${angles.ms} ms, a close-up ${close.ms} ms, from above ${above.ms} ms`,
      );
    } catch (error) {
      check(
        'the render service draws the 3D pictures',
        false,
        String(error.message).split('\n')[0],
      );
    }
  } else {
    check(
      'the 3D pictures are offered (is RENDER_URL set, and the render service running?)',
      process.env.MCP_RENDER !== 'required',
      'capture_current_view is not in the tool list',
    );
  }
  await page.context().close();
}
const DEVICES = [
  { name: 'desktop', viewport: { width: 1000, height: 800 }, touch: false, platform: 'web' },
  { name: 'phone', viewport: { width: 390, height: 844 }, touch: true, platform: 'mobile' },
];

for (const device of DEVICES) {
  const on = (name) => `${device.name}: ${name}`;
  const context = await browser.newContext({ viewport: device.viewport, hasTouch: device.touch });
  const page = await context.newPage();
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.setContent(
    '<!doctype html><html><body style="margin:0"><div id="view"></div></body></html>',
  );
  await page.exposeFunction('myHomeCallTool', (call) => client.callTool(call));
  await page.addScriptTag({
    type: 'module',
    content: `${hostSource()}\nwindow.myHomeMount = mountHost;`,
  });
  await page.waitForFunction(() => typeof window.myHomeMount === 'function');
  requests.length = 0;
  await page.evaluate(
    ({ html, input, result, device }) => {
      window.myHome = window.myHomeMount(document.getElementById('view'), {
        html,
        input,
        result,
        context: {
          theme: 'light',
          displayMode: 'inline',
          availableDisplayModes: ['inline', 'fullscreen'],
          platform: device.platform,
          deviceCapabilities: { touch: device.touch },
          containerDimensions: { maxHeight: 700 },
        },
        callTool: (call) => window.myHomeCallTool(call),
      });
    },
    { html: app.resource.text, input: app.input, result: app.result, device },
  );
  const told = () =>
    page.evaluate(() => window.myHome.host.modelContext.map((m) => m.content?.[0]?.text ?? ''));
  const frame = page.frameLocator('iframe');
  const view = frame.locator('.mcp-view');
  try {
    await frame
      .locator(`.mcp-view[data-focus="${app.room.id}"]`)
      .waitFor({ timeout: TIMEOUT.PAGE });
    await frame.locator(`${PICTURE}[data-frame="settled"]`).waitFor({ timeout: TIMEOUT.SETTLE });
    check(on(`the picture settles, focused on the ${ROOM}`), true);

    const shot = await frame.locator(PICTURE).screenshot({ timeout: TIMEOUT.SHOT });
    const varies = await pixelSpread(page, shot);
    check(on('the picture is not empty: its pixels vary'), varies > 0.2, varies.toFixed(2));
    if (device.name === 'desktop' && out) await page.screenshot({ path: out });

    const about = frame.getByRole('button', { name: 'About this view', exact: true });
    await about.click();
    const report = await frame.locator('.mcp-about').inputValue({ timeout: TIMEOUT.REACTS });
    const textures = /\| Texture files \| (\d+) loaded, (\d+) failed \|/.exec(report);
    check(
      on('the floors have their textures, inlined in the HTML: three files, none failed'),
      textures?.[1] === '3' && textures[2] === '0',
      textures ? `${textures[1]} loaded, ${textures[2]} failed` : 'the report has no texture row',
    );
    await about.click();
    await frame.locator('.mcp-about').waitFor({ state: 'detached', timeout: TIMEOUT.REACTS });

    const fits = await view.evaluate((element) => {
      const tools = element.querySelector('.mcp-tools').getBoundingClientRect();
      return tools.bottom <= element.getBoundingClientRect().bottom + 1;
    });
    check(on('the room buttons fit under the picture, inside the card'), fits);

    const held = await frame.locator(PICTURE).evaluate((canvas) => {
      const actions = [];
      for (let e = canvas; e && !e.classList.contains('mcp-view'); e = e.parentElement)
        actions.push(getComputedStyle(e).touchAction);
      return actions;
    });
    check(
      on(
        device.touch
          ? 'a finger on the picture scrolls the conversation: nothing holds the touch'
          : 'the picture takes the drag, to turn the view',
      ),
      held.includes('none') === !device.touch,
      `touch-action from the canvas up: ${held.join(', ')}`,
    );

    await page.waitForFunction(
      (id) => window.myHome.host.modelContext.some((m) => m.content?.[0]?.text?.includes(id)),
      app.room.id,
      { timeout: TIMEOUT.REACTS },
    );
    check(on(`the model is told the viewer shows the ${ROOM}`), true, (await told()).at(-1));

    await page.waitForFunction(() => window.myHome.host.viewerState?.camera, null, {
      timeout: TIMEOUT.REACTS,
    });
    const before = await page.evaluate(() => window.myHome.host.viewerState.camera);
    await frame.getByRole('button', { name: other.name, exact: true }).click();
    await frame.locator(`.mcp-view[data-focus="${other.id}"]`).waitFor({ timeout: TIMEOUT.REACTS });
    await page.waitForFunction(
      (id) => window.myHome.host.modelContext.at(-1)?.content?.[0]?.text?.includes(id),
      other.id,
      { timeout: TIMEOUT.SETTLE },
    );
    check(
      on(`a press on ${other.name} focuses it and tells the model`),
      true,
      (await told()).at(-1),
    );

    const calls = await page.evaluate(() => window.myHome.host.calls.map((call) => call.name));
    check(
      on('the view asked the host for the scene, once, and for nothing else'),
      calls.join() === 'get_viewer_scene',
      calls.join(', '),
    );
    const unknown = await page.evaluate(() => window.myHome.host.unknown);
    check(
      on('the view asked the host nothing it does not know'),
      unknown.length === 0,
      unknown.join(', '),
    );

    const states = await page.evaluate(
      (id) =>
        window.myHome.host.modelContext
          .map((m) => m.structuredContent)
          .filter((state) => state?.roomId === id),
      other.id,
    );
    const moved = (camera) =>
      camera &&
      camera.position.some((value, axis) => Math.abs(value - before.position[axis]) > 0.05);
    check(
      on(`the model is told the camera, and only where it stands once it looks at ${other.name}`),
      states.length > 0 && states.every((state) => moved(state.camera)),
      `before ${JSON.stringify(before.position)}, then ${states.map((state) => JSON.stringify(state.camera?.position)).join(' ')}`,
    );
    if (device.name === 'desktop') {
      const captured = await page.evaluate(() =>
        window.myHome.host.capture({ width: 640, height: 480 }),
      );
      const picture = await measure(page, captured.data, captured.mimeType);
      check(
        on('the view captures itself at the asked size, and the picture is not empty'),
        captured.mimeType === 'image/jpeg' &&
          picture.width === 640 &&
          picture.height === 480 &&
          picture.spread > 0.2,
        `${picture.width} x ${picture.height}, spread ${picture.spread.toFixed(2)}`,
      );
      await frame.locator(`${PICTURE}[data-frame="settled"]`).waitFor({ timeout: TIMEOUT.SETTLE });
    }

    await page.evaluate(() => window.myHome.host.teardown());
    await frame.locator('.mcp-view[data-phase="ended"]').waitFor({ timeout: TIMEOUT.REACTS });
    await frame.locator(PICTURE).waitFor({ state: 'detached', timeout: TIMEOUT.REACTS });
    check(on('teardown lets the picture and its WebGL context go'), true);
  } catch (error) {
    check(on('the view shows the home'), false, String(error.message).split('\n')[0]);
    const text = await frame
      .locator('body')
      .innerText()
      .catch(() => '');
    console.log(`      the view says: ${text.replaceAll('\n', ' | ').slice(0, 300)}`);
  }
  const made = requests.filter((url) => !/^(about|data):/.test(url));
  check(on('the frame made no request'), made.length === 0, made.slice(0, 3).join(', '));
  await context.close();
}

{
  const { tools } = await client.rpc('tools/list');
  const captures = tools.filter((tool) => tool.name.startsWith('capture_'));
  const named = [...new Set(captures.map((tool) => tool._meta?.ui?.resourceUri))];
  const [uri] = named;
  check(
    'every capture tool names the picture view, which is not the viewer',
    captures.length > 0 && named.length === 1 && typeof uri === 'string' && uri !== app.uri,
    `${captures.map((tool) => tool.name).join(', ')} name ${named.join(', ')}`,
  );
  const context = await browser.newContext({ viewport: { width: 700, height: 800 } });
  const page = await context.newPage();
  const requests = [];
  const wrong = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('pageerror', (error) => wrong.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') wrong.push(message.text());
  });
  try {
    const read = await client.rpc('resources/read', { uri });
    const resource = read.contents?.[0] ?? {};
    check(
      'resources/read answers the picture view: the same kind of HTML, marked to show pictures',
      resource.mimeType === VIEWER_TYPE &&
        /<html\b[^>]*\bdata-view="pictures"/.test(resource.text ?? '') &&
        JSON.stringify(resource._meta?.ui?.csp) === '{}',
    );
    const result = await client.callTool({
      name: 'capture_top_down',
      arguments: { roomId: app.room.id, width: 512 },
    });
    const [text, image] = result.content ?? [];
    const stated = result.structuredContent?.images?.[0] ?? {};
    check(
      'a capture answers in the shape a model and a client take: what the picture shows as text, then the image',
      result.isError !== true &&
        result.content?.length === 2 &&
        image?.type === 'image' &&
        typeof image.data === 'string' &&
        image.data.length > 1000 &&
        image.mimeType === stated.mimeType &&
        text?.type === 'text' &&
        text.text.startsWith(`${stated.label}: x `) &&
        text.text.endsWith(`${stated.taken?.metresPerPixel} m per pixel`) &&
        result._meta?.['my-home/pictures']?.[0]?.data === image.data &&
        !JSON.stringify(result.structuredContent).includes(image.data.slice(0, 60)),
      `${(result.content ?? []).map((c) => `${c.type}${c.mimeType ? ` ${c.mimeType}` : ''}`).join(', ')}`,
    );
    await page.setContent(
      '<!doctype html><html><body style="margin:0"><div id="view"></div></body></html>',
    );
    await page.addScriptTag({
      type: 'module',
      content: `${hostSource()}\nwindow.myHomeMount = mountHost;`,
    });
    await page.waitForFunction(() => typeof window.myHomeMount === 'function');
    requests.length = 0;
    await page.evaluate(
      ({ html, input, result }) => {
        window.myHome = window.myHomeMount(document.getElementById('view'), {
          html,
          input,
          result,
          context: {
            theme: 'light',
            displayMode: 'inline',
            availableDisplayModes: ['inline'],
            platform: 'web',
            containerDimensions: { maxHeight: 700 },
          },
          callTool: () => Promise.reject(new Error('the picture view calls no tool')),
        });
      },
      { html: resource.text, input: { roomId: app.room.id, width: 512 }, result },
    );
    const frame = page.frameLocator('iframe');
    await frame
      .locator('.mcp-view[data-view="pictures"][data-phase="shown"]')
      .waitFor({ timeout: TIMEOUT.PAGE });
    const shot = frame.locator('[data-shot="drawn"]');
    await shot.waitFor({ timeout: TIMEOUT.REACTS });
    const drawn = await shot.evaluate((canvas) => {
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let [low, high] = [255, 0];
      for (let i = 0; i < pixels.length; i += 4) {
        const light = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
        if (light < low) low = light;
        if (light > high) high = light;
      }
      return {
        width: canvas.width,
        height: canvas.height,
        shown: canvas.getBoundingClientRect().width,
        spread: (high - low) / 255,
        label: canvas.getAttribute('aria-label'),
      };
    });
    check(
      'the picture view shows the picture of the answer: its size, its label, pixels that vary',
      drawn.width === stated.width &&
        drawn.height === stated.height &&
        drawn.shown > 100 &&
        drawn.spread > 0.5 &&
        drawn.label === stated.label,
      `${drawn.width} x ${drawn.height}, shown ${Math.round(drawn.shown)} px wide, "${drawn.label}"`,
    );
    check(
      'it loads no scene and draws no 3D view',
      (await frame.locator(PICTURE).count()) === 0 &&
        (await page.evaluate(() => window.myHome.host.modelContext.length)) === 0,
    );
    const failing = await client.callTool({
      name: 'capture_top_down',
      arguments: { roomId: 'no-such-room' },
    });
    await page.evaluate((result) => window.myHome.host.sendResult(result), failing);
    await frame.locator('.mcp-view[data-phase="problem"]').waitFor({ timeout: TIMEOUT.REACTS });
    check(
      "for an answer that is an error it says the tool's sentence, and shows no picture",
      (await frame.locator('[data-shot]').count()) === 0 &&
        (await frame.locator('.mcp-status').innerText()).includes('not found'),
    );
    await page.evaluate(
      (answer) =>
        window.myHome.host.sendResult({
          ...answer,
          content: answer.content.filter((block) => block.type !== 'image'),
        }),
      result,
    );
    await frame.locator('[data-shot="drawn"]').waitFor({ timeout: TIMEOUT.REACTS });
    check('where a host passes on no image content, it shows the picture of the metadata', true);
  } catch (error) {
    check('the picture view shows a capture', false, String(error.message).split('\n')[0]);
  }
  const made = requests.filter((url) => !/^(about|data):/.test(url));
  check('the picture view made no request', made.length === 0, made.slice(0, 3).join(', '));
  check('the picture view logged no error', wrong.length === 0, wrong.slice(0, 2).join(' | '));
  await context.close();
}

await browser.close();
if (failed > 0) process.exitCode = 1;
