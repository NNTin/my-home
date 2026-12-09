const BUDGET_TIMES = 3;

export function shuffler(jitterMs) {
  const pending = new Set();
  let spent = 0;
  const budget = jitterMs * BUDGET_TIMES;
  return {
    watch(page) {
      const done = (request) => pending.delete(request);
      page.on('requestfinished', done);
      page.on('requestfailed', done);
    },
    pass(route, options) {
      const request = route.request();
      const others = pending.size;
      pending.add(request);
      const delay = others > 0 ? Math.min(Math.random() * jitterMs, budget - spent) : 0;
      if (delay <= 0) return route.continue(options);
      spent += delay;
      return void setTimeout(() => void route.continue(options), delay);
    },
  };
}

const metric = (metrics, name) => metrics.find((m) => m.name === name)?.value ?? 0;

export async function costMeter(context, page, path) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const seen = [];
  page.on('requestfinished', async (request) => {
    const timing = request.timing();
    const sizes = await request.sizes().catch(() => ({ responseBodySize: 0 }));
    seen.push({
      at: performance.now(),
      ms: timing.responseEnd > 0 ? timing.responseEnd : 0,
      bytes: sizes.responseBodySize,
      path: path(request.url()),
    });
  });
  const read = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return { task: metric(metrics, 'TaskDuration'), script: metric(metrics, 'ScriptDuration') };
  };
  let from = { at: performance.now(), ...(await read()) };
  return async (phase) => {
    const now = { at: performance.now(), ...(await read()) };
    const requests = seen.filter((r) => r.at >= from.at && r.at <= now.at);
    const longest = requests.reduce((a, b) => (b.ms > (a?.ms ?? -1) ? b : a), undefined);
    const kb = requests.reduce((sum, r) => sum + r.bytes, 0) / 1024;
    console.log(
      `cost  ${phase} at ${new Date().toISOString()}: ${((now.at - from.at) / 1000).toFixed(1)} s, ` +
        `${requests.length} requests, ${kb.toFixed(0)} kB, longest ${longest ? `${Math.round(longest.ms)} ms ${longest.path}` : 'none'}, ` +
        `page CPU ${(now.task - from.task).toFixed(1)} s (script ${(now.script - from.script).toFixed(1)} s)`,
    );
    from = now;
  };
}
