import { createHash } from 'node:crypto';
import { capture, hostScript, mount, mounted, PAGE } from './page.mjs';

export const LIMITS = Object.freeze({
  waiting: 3,
  openMs: 90_000,
  waitMs: 50_000,
  timeoutMs: 20_000,
  idleMs: 1_800_000,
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
const superseded = () => new RenderProblem('busy', 'Another view or a shutdown replaced this one');

export function checkedView(body) {
  if (body === null || typeof body !== 'object') throw refused('The request is no object');
  const { viewer, host, scene } = body;
  if (typeof viewer !== 'string' || !viewer.includes('<head')) throw refused('viewer is no HTML');
  if (typeof host !== 'string' || !host.includes('mountHost'))
    throw refused('host is no host page');
  if (scene === null || typeof scene !== 'object') throw refused('scene is no object');
  return { viewer, host, scene };
}

export function checkedRequest(body) {
  const { viewer, host, scene } = checkedView(body);
  const { shots } = body;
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

async function opened(context, { viewer, host, scene }) {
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
  return { page, wrong };
}

const keyOf = ({ viewer, host, scene }) =>
  createHash('sha256').update(viewer).update(host).update(JSON.stringify(scene)).digest('hex');

const within = (work, ms, problem) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(problem()), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

const seconds = (ms) => `${Math.round(ms / 1000)} s`;

export function createCapturer({
  launch,
  openMs = LIMITS.openMs,
  waitMs = LIMITS.waitMs,
  timeoutMs = LIMITS.timeoutMs,
  idleMs = LIMITS.idleMs,
}) {
  let held;
  let kept;
  let idle;
  const browser = () => {
    held ??= launch().then(
      (started) => {
        const mine = held;
        started.on('disconnected', () => {
          if (held !== mine) return;
          held = undefined;
          kept = undefined;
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
    clearTimeout(idle);
    const running = held;
    held = undefined;
    kept = undefined;
    if (!running) return;
    const started = await running.catch(() => undefined);
    await started?.close().catch(() => {});
  };
  const rest = () => {
    clearTimeout(idle);
    idle = setTimeout(() => void close(), idleMs);
    idle.unref();
  };
  const problemOf = (error) => {
    if (error instanceof RenderProblem) return error;
    const says = String(error?.message ?? error).split('\n')[0];
    return new RenderProblem('view', `The view failed: ${says}`);
  };
  const viewOf = (request) => {
    const key = keyOf(request);
    if (kept?.key === key) return kept;
    const before = kept;
    const view = { key, context: undefined };
    const opening = (async () => {
      await before?.context?.close().catch(() => {});
      if (kept !== view) throw superseded();
      const context = await (await browser()).newContext({ viewport: VIEWPORT, offline: true });
      if (kept !== view) {
        await context.close().catch(() => {});
        throw superseded();
      }
      view.context = context;
      view.context.setDefaultTimeout(0);
      view.context.setDefaultNavigationTimeout(0);
      return opened(view.context, request);
    })();
    view.ready = within(
      opening,
      openMs,
      () => new RenderProblem('timeout', `The view did not open within ${seconds(openMs)}`),
    ).catch(async (error) => {
      const problem = problemOf(error);
      if (kept === view) {
        kept = undefined;
        if (!(error instanceof RenderProblem) || problem.kind === 'timeout') await close();
      }
      await view.context?.close().catch(() => {});
      throw problem;
    });
    view.ready.catch(() => {});
    kept = view;
    return view;
  };
  return {
    close,
    warm(request) {
      viewOf(request);
      rest();
    },
    async shots(request) {
      clearTimeout(idle);
      const view = viewOf(request);
      try {
        const { page, wrong } = await within(
          view.ready,
          waitMs,
          () => new RenderProblem('starting', 'The view is still starting'),
        );
        const images = [];
        for (const shot of request.shots) {
          const taking = page.evaluate(capture, shot);
          taking.catch(() => {});
          try {
            images.push(
              await within(
                taking,
                timeoutMs,
                () => new RenderProblem('timeout', `A capture took over ${seconds(timeoutMs)}`),
              ),
            );
          } catch (error) {
            await close();
            throw problemOf(error);
          }
        }
        if (wrong.length > 0) {
          if (kept === view) kept = undefined;
          await view.context?.close().catch(() => {});
          throw new RenderProblem('view', `The view failed: ${wrong[0]}`);
        }
        return images;
      } finally {
        rest();
      }
    },
  };
}
