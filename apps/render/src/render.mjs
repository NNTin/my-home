import { capture, hostScript, mount, mounted, PAGE } from './page.mjs';

export const LIMITS = Object.freeze({
  waiting: 3,
  timeoutMs: 20_000,
  shots: 4,
  side: { min: 64, max: 1024 },
  bodyBytes: 8 * 1024 * 1024,
});

export const BROWSER_ARGS = [
  '--no-sandbox',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-dev-shm-usage',
];

const VIEWPORT = { width: 1024, height: 768 };

export class RenderProblem extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

const refused = (message) => new RenderProblem('invalid', message);

export function checkedRequest(body) {
  if (body === null || typeof body !== 'object') throw refused('The request is no object');
  const { viewer, host, scene, shots } = body;
  if (typeof viewer !== 'string' || !viewer.includes('<head')) throw refused('viewer is no HTML');
  if (typeof host !== 'string' || !host.includes('mountHost'))
    throw refused('host is no host page');
  if (scene === null || typeof scene !== 'object') throw refused('scene is no object');
  if (!Array.isArray(shots) || shots.length < 1 || shots.length > LIMITS.shots)
    throw refused(`shots are 1 to ${LIMITS.shots}`);
  for (const shot of shots) {
    const sized = [shot?.width, shot?.height].every(
      (side) => Number.isInteger(side) && side >= LIMITS.side.min && side <= LIMITS.side.max,
    );
    if (!sized) throw refused(`a shot is ${LIMITS.side.min} to ${LIMITS.side.max} pixels a side`);
  }
  return { viewer, host, scene, shots };
}

export function createQueue({ waiting = LIMITS.waiting } = {}) {
  let running = false;
  const queued = [];
  const next = () => {
    const job = queued.shift();
    if (!job) {
      running = false;
      return;
    }
    job();
  };
  return {
    get size() {
      return queued.length + (running ? 1 : 0);
    },
    run(task) {
      if (running && queued.length >= waiting)
        return Promise.reject(new RenderProblem('busy', 'Too many captures are waiting'));
      return new Promise((resolve, reject) => {
        const start = async () => {
          running = true;
          try {
            resolve(await task());
          } catch (error) {
            reject(error);
          } finally {
            next();
          }
        };
        if (running) queued.push(start);
        else void start();
      });
    },
  };
}

async function shoot(context, { viewer, host, scene, shots }) {
  const page = await context.newPage();
  const wrong = [];
  page.on('pageerror', (error) => wrong.push(`error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') wrong.push(`console: ${message.text()}`);
  });
  page.on('request', (request) => {
    if (!/^(about|data):/.test(request.url())) wrong.push(`request: ${request.url()}`);
  });
  await context.route('**/*', (route) => route.abort());
  await page.setContent(PAGE);
  await page.addScriptTag({ type: 'module', content: hostScript(host) });
  await page.waitForFunction(mounted);
  await page.evaluate(mount, { html: viewer, scene, height: VIEWPORT.height });
  const inside = page.frameLocator('iframe');
  const view = inside.locator('.mcp-view');
  await view.and(inside.locator('[data-phase="ready"], [data-phase="problem"]')).waitFor();
  if ((await view.getAttribute('data-phase')) !== 'ready') {
    const says = await view.innerText().catch(() => '');
    throw new RenderProblem('view', `The view drew no scene: ${says.split('\n')[0] ?? ''}`);
  }
  await inside.locator('canvas[data-frame="settled"]').waitFor();
  const images = [];
  for (const shot of shots) images.push(await page.evaluate(capture, shot));
  if (wrong.length > 0) throw new RenderProblem('view', `The view failed: ${wrong[0]}`);
  return images;
}

export function createCapturer({ launch, timeoutMs = LIMITS.timeoutMs }) {
  let held;
  const browser = () => {
    held ??= launch().then(
      (started) => {
        const mine = held;
        started.on('disconnected', () => {
          if (held === mine) held = undefined;
        });
        return started;
      },
      (error) => {
        held = undefined;
        throw error;
      },
    );
    return held;
  };
  const close = async () => {
    const running = held;
    held = undefined;
    if (!running) return;
    const started = await running.catch(() => undefined);
    await started?.close().catch(() => {});
  };
  return {
    close,
    warm: () => browser().then(() => undefined),
    async shots(request) {
      let timer;
      let context;
      const late = new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new RenderProblem('timeout', `The capture took over ${timeoutMs / 1000} s`)),
          timeoutMs,
        );
      });
      const work = (async () => {
        context = await (await browser()).newContext({ viewport: VIEWPORT, offline: true });
        return shoot(context, request);
      })();
      work.catch(() => {});
      try {
        return await Promise.race([work, late]);
      } catch (error) {
        const known = error instanceof RenderProblem;
        if (!known || error.kind === 'timeout') await close();
        if (known) throw error;
        const says = String(error?.message ?? error).split('\n')[0];
        throw new RenderProblem('view', `The view failed: ${says}`);
      } finally {
        clearTimeout(timer);
        await context?.close().catch(() => {});
      }
    },
  };
}
