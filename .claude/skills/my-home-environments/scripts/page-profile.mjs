import { addSiteScript, redact } from './browser.mjs';
import { TIMEOUT } from './timeouts.mjs';

const DEPTH = 5;

export async function hotStacks({ nodes, samples, timeDeltas }, top, sourceOf) {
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

export function stuckLines(where, tasks, answerSeconds) {
  if (tasks === null)
    return [`page main thread ${where}: no answer within ${answerSeconds} s, it is blocked`];
  const total = tasks.reduce((sum, { ms }) => sum + ms, 0);
  const longest = [...tasks].sort((a, b) => b.ms - a.ms).slice(0, 5);
  return [
    `long tasks ${where}: ${tasks.length}, ${(total / 1000).toFixed(1)} s; longest ${longest.map(({ at, ms }) => `${ms} ms at ${at}`).join(', ') || 'none'}`,
  ];
}

export async function explainStuck(page, stop, { where, answerMs, sourceOf, log, redact }) {
  for (const line of stuckLines(where, await longTasks(page, answerMs), answerMs / 1000)) log(line);
  for (const stack of await stop(sourceOf).catch(() => []))
    log(`page CPU ${where}: ${redact(stack)}`);
}

const MAIN = 'CrRendererMain';
const GPU_MAIN = 'CrGpuMain';
const BEFORE = 6;
const TIMELINE = new Set([
  'FunctionCall',
  'TimerFire',
  'FireAnimationFrame',
  'FireIdleCallback',
  'EventDispatch',
  'RunMicrotasks',
  'EvaluateScript',
  'v8.callFunction',
  'UpdateLayoutTree',
  'Layout',
  'Paint',
  'PrePaint',
  'Layerize',
  'UpdateLayer',
  'Commit',
  'BeginMainThreadFrame',
  'ImageDecodeTask',
  'Decode Image',
]);

function threadsNamed(traceEvents, name) {
  return new Set(
    traceEvents
      .filter((e) => e.ph === 'M' && e.name === 'thread_name' && e.args?.name === name)
      .map((e) => `${e.pid}:${e.tid}`),
  );
}

export function spansOf(traceEvents) {
  const spans = traceEvents.filter((e) => e.ph === 'X' && e.dur > 0);
  const open = new Map();
  for (const e of [...traceEvents].sort((a, b) => a.ts - b.ts)) {
    const thread = `${e.pid}:${e.tid}`;
    if (e.ph === 'B') open.set(thread, [...(open.get(thread) ?? []), e]);
    if (e.ph !== 'E') continue;
    const stack = open.get(thread) ?? [];
    const begin = stack.pop();
    if (begin && e.ts > begin.ts)
      spans.push({ ...begin, ph: 'X', dur: e.ts - begin.ts, args: { ...begin.args, ...e.args } });
  }
  return spans;
}

const fileOf = (url) => (url ?? '').split('?')[0].split('/').pop();

export function detailOf(event) {
  const data = event.args?.data ?? event.args?.beginData ?? {};
  const bits = [];
  if (data.functionName) bits.push(data.functionName);
  if (data.url) bits.push(`${fileOf(data.url)}:${(data.lineNumber ?? 0) + 1}`);
  if (data.type) bits.push(data.type);
  if (data.timerId !== undefined) bits.push(`timer ${data.timerId}`);
  if (data.id !== undefined && event.name === 'FireAnimationFrame') bits.push(`frame ${data.id}`);
  return bits.length ? `${event.name} (${bits.join(' ')})` : event.name;
}

export function longestTaskParts(traceEvents, top = 10) {
  const mains = threadsNamed(traceEvents, MAIN);
  const all = spansOf(traceEvents);
  const spans = all.filter((e) => mains.has(`${e.pid}:${e.tid}`));
  const task = spans.reduce((most, e) => (e.dur > (most?.dur ?? 0) ? e : most), undefined);
  if (!task) return [];
  const end = task.ts + task.dur;
  const sameThread = (e) => e.pid === task.pid && e.tid === task.tid && e !== task;
  const totals = new Map();
  for (const e of spans) {
    if (!sameThread(e) || e.ts < task.ts || e.ts + e.dur > end) continue;
    const name = TIMELINE.has(e.name) ? detailOf(e) : e.name;
    totals.set(name, (totals.get(name) ?? 0) + e.dur / 1000);
  }
  const parts = [...totals].sort((a, b) => b[1] - a[1]).slice(0, top);
  const ms = (us) => Math.round(us / 1000);
  const before = spans
    .filter((e) => sameThread(e) && TIMELINE.has(e.name) && e.ts < task.ts && e.ts + e.dur <= end)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, BEFORE)
    .map((e) => `  before: ${detailOf(e)} ${ms(e.dur)} ms, ${ms(task.ts - e.ts)} ms earlier`);
  const gpus = threadsNamed(traceEvents, GPU_MAIN);
  const busy = new Map();
  for (const e of all) {
    if (!gpus.has(`${e.pid}:${e.tid}`)) continue;
    const overlap = Math.min(end, e.ts + e.dur) - Math.max(task.ts, e.ts);
    if (overlap > 0) busy.set(e.name, (busy.get(e.name) ?? 0) + overlap / 1000);
  }
  const gpu = [...busy]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([name, total]) => `  gpu: ${Math.round(total)} ms ${name}`);
  return [
    `${detailOf(task)} ${ms(task.dur)} ms`,
    ...parts.map(([name, total]) => `  ${Math.round(total)} ms ${name}`),
    ...before,
    ...gpu,
    ...insideLongest(all, gpus, task, top),
  ];
}

function insideLongest(spans, threads, task, top) {
  const end = task.ts + task.dur;
  const held = spans.filter(
    (e) => threads.has(`${e.pid}:${e.tid}`) && e.ts < end && e.ts + e.dur > task.ts,
  );
  const longest = held.reduce((most, e) => (e.dur > (most?.dur ?? 0) ? e : most), undefined);
  if (!longest) return [];
  const totals = new Map();
  for (const e of held) {
    const inside = e.pid === longest.pid && e.tid === longest.tid && e !== longest;
    if (!inside || e.ts < longest.ts || e.ts + e.dur > longest.ts + longest.dur) continue;
    totals.set(e.name, (totals.get(e.name) ?? 0) + e.dur / 1000);
  }
  return [...totals]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([name, total]) => `  gpu, inside ${longest.name}: ${Math.round(total)} ms ${name}`);
}

const TRACED = [
  'toplevel',
  'devtools.timeline',
  'gpu',
  'gpu.service',
  'gpu.decoder',
  'gpu.angle',
  'cc',
  'blink',
];

async function traced(page) {
  const browser = page.context().browser();
  const started = await browser
    ?.startTracing(page, { categories: TRACED })
    .then(() => true)
    .catch(() => false);
  return async () => {
    if (!started) return [];
    const trace = JSON.parse((await browser.stopTracing()).toString());
    return longestTaskParts(trace.traceEvents ?? trace);
  };
}

const logging = new WeakSet();

const sourceOfSite = (url) =>
  fetch(url, { headers: { authorization: `Bearer ${process.env.SITE_TOKEN ?? ''}` } }).then((r) =>
    r.text(),
  );

export async function profiled(page, where, answers, load) {
  if (!logging.has(page)) {
    logging.add(page);
    await addSiteScript(page, longTaskLog);
  }
  const stop = await cpuProfile(page, { intervalUs: 5000 });
  const stopTrace = answers ? await traced(page) : async () => [];
  try {
    await load();
  } catch (error) {
    await explainStuck(page, stop, {
      where,
      answerMs: TIMEOUT.REACTS,
      sourceOf: sourceOfSite,
      log: (line) => console.log(line),
      redact,
    });
    for (const part of await stopTrace().catch(() => []))
      console.log(`page trace ${where}: ${part}`);
    throw error;
  }
  const answer = answers ? await answers() : [true];
  const parts = await stopTrace().catch(() => []);
  for (const part of parts) console.log(`page trace ${where}: ${part}`);
  if (answer[0]) await stop(async () => '', 0);
  else
    for (const stack of await stop(sourceOfSite, 8).catch(() => []))
      console.log(`page CPU ${where}: ${redact(stack)}`);
  return answer;
}

export function viewPath(homeId, view) {
  const query = new URLSearchParams(
    'quality=fast&perf=1&hints=off&graphics=default&stepdown=off&panel=view',
  );
  if (homeId) query.set('home', homeId);
  return `/?${query}&${view}`;
}

export async function mainThreadAnswers(page, settledIn) {
  const settled = await settledIn('fast');
  const tasks = (await longTasks(page, TIMEOUT.REACTS)) ?? [];
  const longest = tasks.reduce((most, { ms }) => Math.max(most, ms), 0);
  const late = await page.evaluate(() => window.__myHomePerf?.().lateLinks ?? []).catch(() => []);
  return [
    longest < TIMEOUT.REACTS,
    `${tasks.length} long tasks, longest ${longest} ms; linked after the compile: ${late.join(', ') || 'none'}`,
    settled,
  ];
}
