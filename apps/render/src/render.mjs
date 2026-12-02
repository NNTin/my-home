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
const PAGE = '<!doctype html><html><body style="margin:0"><div id="view"></div></body></html>';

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
  if (typeof host !== 'string' || !host.includes('mountHost')) throw refused('host is no host page');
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

async function shoot(browser, { viewer, host, scene, shots }) {
  const context = await browser.newContext({ viewport: VIEWPORT, offline: true });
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
  await page.addScriptTag({ type: 'module', content: `${host}\nwindow.myHomeMount = mountHost;` });
  await page.waitForFunction(() => typeof window.myHomeMount === 'function');
  await page.evaluate(
    ({ html, scene, height }) => {
      window.myHome = window.myHomeMount(document.getElementById('view'), {
        html,
        input: {},
        context: {
          theme: 'light',
          displayMode: 'inline',
          availableDisplayModes: ['inline'],
          platform: 'web',
          containerDimensions: { height },
        },
        callTool: async ({ name }) => {
          if (name !== 'get_viewer_scene') throw new Error('The render service holds the scene only');
          return { structuredContent: scene };
        },
      });
    },
    { html: viewer, scene, height: VIEWPORT.height },
  );
  const view = page.frameLocator('iframe').locator('.mcp-view');
  await view.and(page.frameLocator('iframe').locator('[data-phase="ready"], [data-phase="problem"]')).waitFor();
  if ((await view.getAttribute('data-phase')) !== 'ready') {
    const says = await view.innerText().catch(() => '');
    throw new RenderProblem('view', `The view drew no scene: ${says.split('\n')[0] ?? ''}`);
  }
  await page.frameLocator('iframe').locator('canvas[data-frame="settled"]').waitFor();
  const images = [];
  for (const shot of shots) {
    images.push(await page.evaluate((asked) => window.myHome.host.capture(asked), shot));
  }
  if (wrong.length > 0) throw new RenderProblem('view', `The view failed: ${wrong[0]}`);
  return images;
}

export async function renderShots(request, { launch, timeoutMs = LIMITS.timeoutMs } = {}) {
  const browser = await launch();
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new RenderProblem('timeout', `The capture took over ${timeoutMs / 1000} s`)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([shoot(browser, request), late]);
  } catch (error) {
    if (error instanceof RenderProblem) throw error;
    throw new RenderProblem('view', `The view failed: ${String(error?.message ?? error).split('\n')[0]}`);
  } finally {
    clearTimeout(timer);
    await browser.close().catch(() => {});
  }
}
