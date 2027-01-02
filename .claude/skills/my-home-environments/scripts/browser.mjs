import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { recordCheck } from './parts.mjs';

export const LAUNCH_ARGS = [
  '--no-sandbox',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
];
export const BROWSER_CHECK = 'no console, page or request errors in the browser';

const SHOWN = 20;
export const TEACHES =
  'a deployment shows no browser error: find the root cause of each and fix it in the app, or in the check if the check is wrong; never hide or defer one';
export const OUTSIDE =
  "when the cause is GitHub's or Cloudflare's (their status pages, the runner's region, this location): name it, wait or run the job again, and build no workaround";
const ANSWERED_FAILURE = /^Failed to load resource: the server responded with a status of \d+/;

export function playwright() {
  const require = createRequire(import.meta.url);
  return require('playwright');
}

export function redact(text, token = process.env.SITE_TOKEN ?? '') {
  let out = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) out = out.split(token).join('[redacted]');
  return out;
}

const at = (location) =>
  location?.url
    ? `${location.url}:${(location.lineNumber ?? 0) + 1}:${(location.columnNumber ?? 0) + 1}`
    : 'no source';

const frameOf = (stack = '') =>
  stack
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('at '))
    ?.slice(3) ?? 'no stack';

export const SLOW_REQUEST_MS = 20_000;
export const PROBES = 3;
const PROBE_SECONDS = 15;
const NEVER_ANSWERED =
  /^net::ERR_(TIMED_OUT|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|EMPTY_RESPONSE|INTERNET_DISCONNECTED|(CONNECTION|NETWORK|SSL|QUIC|HTTP2|DNS|TUNNEL)_\w+)$/;
export const neverAnswered = (failure) => NEVER_ANSWERED.test(failure);

const PHASES = [
  ['domainLookupStart', 'the name lookup started'],
  ['domainLookupEnd', 'the name was resolved'],
  ['connectStart', 'the connection started'],
  ['secureConnectionStart', 'the TLS handshake started'],
  ['connectEnd', 'the connection was made'],
  ['requestStart', 'the request was sent'],
  ['responseStart', 'the answer started'],
];

export function reachedInBrowser(timing) {
  const reached = PHASES.filter(([key]) => (timing?.[key] ?? -1) >= 0);
  const last = reached.at(-1);
  return last
    ? `the browser got as far as: ${last[1]}, ${Math.round(timing[last[0]])} ms in`
    : 'the browser recorded no phase of this request';
}

const PROBE_FORMAT =
  'edge %{remote_ip}, HTTP %{http_code} over HTTP/%{http_version}, name %{time_namelookup} s, ' +
  'connected %{time_connect} s, TLS %{time_appconnect} s, first byte %{time_starttransfer} s, ' +
  'ray %header{cf-ray}';

const TRIED =
  /^\* +(Trying |Connected to |connect to |Failed to connect|Host .* was resolved|IPv[46]: |Immediate connect fail|ipv[46] connect timeout)/;

export function probeOrigin(origin, run = spawnSync) {
  const result = run(
    'curl',
    [
      '-sS',
      '-v',
      '-o',
      '/dev/null',
      '--max-time',
      String(PROBE_SECONDS),
      '-w',
      PROBE_FORMAT,
      `${origin}/api/health/live`,
    ],
    { encoding: 'utf8' },
  );
  const trace = (result.stderr ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => TRIED.test(line) || line.startsWith('curl: '))
    .map((line) => line.replace(/^\* +/, ''));
  const said = [(result.stdout ?? '').trim(), ...trace].filter(Boolean);
  return `curl from this machine, right after: ${said.join(' | ') || `no output (${result.error?.message ?? result.status})`}`;
}

export function browserErrors(now = () => Date.now(), probe = probeOrigin) {
  const errors = [];
  const stopped = [];
  const answered = new Set();
  const pending = new Map();
  const pageUrl = (page) => {
    try {
      return page.url();
    } catch {
      return 'closed page';
    }
  };
  const add = (page, kind, message, source) =>
    errors.push({
      kind,
      message: redact(message),
      source: redact(source),
      page: redact(pageUrl(page)),
    });

  const watchPage = (page) => {
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const location = message.location();
      if (answered.has(location?.url) && ANSWERED_FAILURE.test(message.text())) return;
      add(page, 'console', message.text(), at(location));
    });
    page.on('pageerror', (error) => add(page, 'pageerror', error.message, frameOf(error.stack)));
    page.on('request', (request) => pending.set(request, { page, since: now() }));
    page.on('requestfinished', (request) => pending.delete(request));
    page.on('close', () => {
      for (const [request, held] of pending) if (held.page === page) pending.delete(request);
    });
    page.on('requestfailed', (request) => {
      pending.delete(request);
      const failure = request.failure()?.errorText ?? 'failed';
      if (failure === 'net::ERR_ABORTED') return;
      add(page, 'request', `${request.method()} ${failure}`, request.url());
      if (!neverAnswered(failure) || stopped.length >= PROBES) return;
      stopped.push(
        `${redact(request.url())}: ${reachedInBrowser(request.timing?.())}; ` +
          redact(probe(new URL(request.url()).origin)),
      );
    });
  };

  const watchContext = (context) => {
    for (const page of context.pages()) watchPage(page);
    context.on('page', watchPage);
    return context;
  };

  const lines = () => {
    const counted = new Map();
    for (const e of errors) {
      const line = `${e.kind}: ${e.message} | at ${e.source} | page ${e.page}`;
      counted.set(line, (counted.get(line) ?? 0) + 1);
    }
    return [...counted].map(([line, n]) => (n > 1 ? `${line} (${n} times)` : line));
  };

  const unanswered = () =>
    [...pending]
      .map(([request, { page, since }]) => ({ request, page, seconds: (now() - since) / 1000 }))
      .filter(({ seconds }) => seconds * 1000 >= SLOW_REQUEST_MS)
      .sort((a, b) => b.seconds - a.seconds)
      .map(
        ({ request, page, seconds }) =>
          `${request.method()} ${redact(request.url())}, ${seconds.toFixed(0)} s | page ${redact(pageUrl(page))}`,
      );

  let reported = false;
  const report = (log = console.log) => {
    if (reported) return errors.length === 0;
    reported = true;
    const ok = errors.length === 0;
    log(`${ok ? 'ok   ' : 'FAIL '} ${BROWSER_CHECK}${ok ? '' : `: ${errors.length}`}`);
    recordCheck(BROWSER_CHECK, ok);
    const all = lines();
    for (const line of all.slice(0, SHOWN)) log(`      browser error  ${line}`);
    if (all.length > SHOWN) log(`      … and ${all.length - SHOWN} more`);
    if (!ok) log(`      ${TEACHES}`);
    const location = process.env.SITE_EDGE_LOCATION ?? 'not known';
    for (const line of stopped)
      log(`      where it stopped  ${line} | this machine's Cloudflare location: ${location}`);
    if (stopped.length > 0) log(`      ${OUTSIDE}`);
    const waiting = unanswered();
    for (const line of waiting.slice(0, SHOWN)) log(`      still unanswered  ${line}`);
    if (waiting.length > SHOWN) log(`      … and ${waiting.length - SHOWN} more unanswered`);
    return ok;
  };

  return {
    errors,
    watchPage,
    watchContext,
    report,
    answeredWithFailure: (url) => answered.add(url),
  };
}

export function petsAtRest() {
  try {
    if (localStorage.getItem('my-home.pets') === null)
      localStorage.setItem('my-home.pets', '{"v":1,"value":"rest"}');
  } catch {
    return;
  }
}

export function watched(browser, watch = browserErrors()) {
  const newContext = browser.newContext.bind(browser);
  const newPage = browser.newPage.bind(browser);
  const close = browser.close.bind(browser);
  browser.newContext = async (...args) => {
    const context = watch.watchContext(await newContext(...args));
    await addSiteScript(context, petsAtRest);
    return context;
  };
  browser.newPage = async (...args) => {
    const page = await newPage(...args);
    await page.addInitScript({ content: siteScript(petsAtRest) });
    watch.watchPage(page);
    return page;
  };
  browser.close = async (...args) => {
    await close(...args);
    watch.report();
  };
  browser.answeredWithFailure = watch.answeredWithFailure;
  browser.browserErrors = watch.errors;
  process.on('exit', (code) => {
    if (!watch.report() && code === 0) process.exitCode = 1;
  });
  return browser;
}

export async function launch(options = {}) {
  const { chromium } = playwright();
  return watched(await chromium.launch({ args: LAUNCH_ARGS, ...options }));
}

export function playwrightVersion() {
  const require = createRequire(import.meta.url);
  return require('playwright/package.json').version;
}

export function siteScript(run, arg) {
  return `if (self.origin !== 'null') (${run})(${arg === undefined ? '' : JSON.stringify(arg)});`;
}

export function addSiteScript(context, run, arg) {
  return context.addInitScript({ content: siteScript(run, arg) });
}

export const OPEN_SHOWN = 8;
const PLACE_SHOWN = 120;

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

function placeOf(url, host) {
  let asked;
  try {
    asked = new URL(url);
  } catch {
    return 'a URL that does not parse';
  }
  if (asked.protocol !== 'http:' && asked.protocol !== 'https:') return asked.protocol;
  const place = asked.host === host ? asked.pathname : `${asked.host}${asked.pathname}`;
  return place.length > PLACE_SHOWN ? `${place.slice(0, PLACE_SHOWN)}…` : place;
}

const howFar = ({ sent, answered }) => {
  if (answered) return 'answer started, not finished';
  if (sent === undefined) return 'not known if sent';
  return sent ? 'sent, no answer' : 'not sent';
};

export function openRequests(requests, { now, host, token } = {}) {
  const lines = [...requests]
    .sort((a, b) => a.since - b.since)
    .map((request) =>
      redact(
        `${request.type} ${request.method} ${placeOf(request.url, host)}, open ${((now - request.since) / 1000).toFixed(1)} s, ${howFar(request)}`,
        token,
      ),
    );
  if (lines.length <= OPEN_SHOWN) return lines;
  return [...lines.slice(0, OPEN_SHOWN), `… and ${lines.length - OPEN_SHOWN} more`];
}

const wireKey = (method, url) => {
  const { origin, pathname } = new URL(url);
  return `${method} ${origin}${pathname}`;
};

export async function explainedLoad(page, load, now = () => performance.now()) {
  const asked = [];
  const open = new Map();
  const ask = (request) => {
    asked.push(request);
    open.set(request, now());
  };
  const done = (request) => open.delete(request);
  const answered = new Set();
  const began = (response) => answered.add(response.request());
  page.on('request', ask);
  page.on('response', began);
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  const wire = { keys: new Map(), sent: new Set(), protocols: new Map() };
  const cdp = await page
    .context()
    .newCDPSession(page)
    .catch(() => undefined);
  if (cdp) {
    cdp.on('Network.requestWillBeSent', ({ requestId, request }) =>
      wire.keys.set(requestId, wireKey(request.method, request.url)),
    );
    cdp.on('Network.requestWillBeSentExtraInfo', ({ requestId }) => wire.sent.add(requestId));
    cdp.on('Network.responseReceived', ({ response }) =>
      wire.protocols.set(response.protocol, (wire.protocols.get(response.protocol) ?? 0) + 1),
    );
    await cdp.send('Network.enable').catch(() => undefined);
  }
  const onWire = (request) => {
    const key = wireKey(request.method(), request.url());
    return [...wire.keys].some(([id, sent]) => sent === key && wire.sent.has(id));
  };
  const from = now();
  try {
    return await load();
  } catch (error) {
    const at = now();
    const host = hostOf(page.url());
    const pathOf = (request) => `${request.method()} ${placeOf(request.url(), host)}`;
    const counts = new Map();
    for (const request of asked)
      counts.set(pathOf(request), (counts.get(pathOf(request)) ?? 0) + 1);
    const busiest = [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([path, n]) => `${path} ×${n}`);
    const waiting = openRequests(
      [...open].map(([request, since]) => ({
        method: request.method(),
        url: request.url(),
        type: request.resourceType(),
        since,
        sent: cdp ? onWire(request) : undefined,
        answered: answered.has(request),
      })),
      { now: at, host },
    );
    const seconds = ((at - from) / 1000).toFixed(0);
    const navigation = [...open.keys()].find(
      (request) => request.isNavigationRequest() && request.frame() === page.mainFrame(),
    );
    throw new Error(
      `${error.message.split('\n')[0]}\n` +
        `requests during the wait: ${asked.length} in ${seconds} s, most asked ${busiest.join(', ') || 'none'}\n` +
        `still unanswered: ${waiting.length ? `${open.size}${waiting.map((line) => `\n  ${line}`).join('')}` : 'none'}\n` +
        (navigation
          ? `the page never answered: document ${new URL(navigation.url()).pathname}\n`
          : '') +
        `answers by protocol: ${[...wire.protocols].map(([protocol, n]) => `${protocol} ×${n}`).join(', ') || 'none'}`,
      { cause: error },
    );
  } finally {
    page.off('request', ask);
    page.off('response', began);
    page.off('requestfinished', done);
    page.off('requestfailed', done);
    await cdp?.detach().catch(() => undefined);
  }
}

export function explainLoads(page) {
  for (const name of ['goto', 'reload']) {
    const load = page[name].bind(page);
    page[name] = (...args) => explainedLoad(page, () => load(...args));
  }
  return page;
}
