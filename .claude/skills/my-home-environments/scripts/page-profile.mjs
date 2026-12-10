const DEPTH = 5;

async function hotStacks({ nodes, samples, timeDeltas }, top, sourceOf) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parent = new Map();
  for (const node of nodes) for (const child of node.children ?? []) parent.set(child, node.id);
  const self = new Map();
  samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (timeDeltas[i + 1] ?? 0) / 1000));
  const totals = new Map();
  for (const [id, ms] of self) {
    if (byId.get(id).callFrame.functionName === '(idle)') continue;
    const frames = [];
    for (let at = id; at !== undefined && frames.length < DEPTH; at = parent.get(at))
      frames.push(byId.get(at).callFrame);
    const key = JSON.stringify(frames);
    totals.set(key, (totals.get(key) ?? 0) + ms);
  }
  const sources = new Map();
  const frameText = async ({ functionName, url, lineNumber, columnNumber }) => {
    if (!url) return functionName || '(anonymous)';
    if (!sources.has(url))
      sources.set(
        url,
        sourceOf(url).catch(() => ''),
      );
    const text = (await sources.get(url)).split('\n')[lineNumber] ?? '';
    const file = url.split('/').pop();
    return `${functionName || '(anonymous)'}@${file}:${lineNumber + 1}:${columnNumber + 1} «${text.slice(columnNumber, columnNumber + 50)}»`;
  };
  const hottest = [...totals].sort((a, b) => b[1] - a[1]).slice(0, top);
  return Promise.all(
    hottest.map(async ([key, ms]) => {
      const frames = await Promise.all(JSON.parse(key).map(frameText));
      return `${Math.round(ms)} ms ${frames.join(' < ')}`;
    }),
  );
}

export async function cpuProfile(page, { intervalUs = 2000 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: intervalUs });
  await cdp.send('Profiler.start');
  return async (sourceOf, top = 5) => {
    const { profile } = await cdp.send('Profiler.stop');
    await cdp.detach();
    return hotStacks(profile, top, sourceOf);
  };
}

export const longTaskLog = () => {
  const tasks = [];
  window.__longTasks = tasks;
  new PerformanceObserver((list) => {
    for (const task of list.getEntries())
      tasks.push({ at: Math.round(task.startTime), ms: Math.round(task.duration) });
  }).observe({ type: 'longtask', buffered: true });
};

export const longTasks = (page, timeout) =>
  page
    .waitForFunction(() => window.__longTasks, null, { timeout, polling: 100 })
    .then(
      (handle) => handle.jsonValue(),
      () => null,
    );

export const glCallLog = () => {
  const totals = {};
  window.__glCalls = totals;
  const gl = WebGL2RenderingContext.prototype;
  const pixels = (name, args) => {
    const source = args.find((a) => a && typeof a === 'object' && 'width' in a && 'height' in a);
    if (source) return source.width * source.height;
    const at = name === 'texSubImage2D' ? 4 : 3;
    return typeof args[at] === 'number' && typeof args[at + 1] === 'number'
      ? args[at] * args[at + 1]
      : 0;
  };
  for (const name of Object.getOwnPropertyNames(gl)) {
    const original = Object.getOwnPropertyDescriptor(gl, name)?.value;
    if (typeof original !== 'function' || name === 'constructor') continue;
    gl[name] = function (...args) {
      const start = performance.now();
      try {
        return original.apply(this, args);
      } finally {
        const ms = performance.now() - start;
        const total = (totals[name] ??= { n: 0, ms: 0, max: 0, maxAt: 0, px: 0 });
        total.n += 1;
        total.ms += ms;
        if (ms > total.max) {
          total.max = ms;
          total.maxAt = start;
        }
        if (/^(tex|compressedTex)/.test(name)) total.px += pixels(name, args);
      }
    };
  }
};

export const glCalls = (page, timeout) =>
  page
    .waitForFunction(() => window.__glCalls, null, { timeout, polling: 100 })
    .then(
      (handle) => handle.jsonValue(),
      () => null,
    );
