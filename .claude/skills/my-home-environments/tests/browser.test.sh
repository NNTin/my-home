#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.env.SCRIPTS_DIR;
const lib = pathToFileURL(path.join(dir, 'browser.mjs')).href;
const { browserErrors, watched, petsAtRest, siteScript, probeOrigin, reachedInBrowser, neverAnswered, BROWSER_CHECK, OUTSIDE, PROBES } =
  await import(lib);
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`ok    ${name}`);
};

const fakePage = (url = 'https://site.test/') => Object.assign(new EventEmitter(), { url: () => url });
const consoleError = (text, location = { url: 'https://site.test/assets/main.js', lineNumber: 9, columnNumber: 4 }) => ({
  type: () => 'error',
  text: () => text,
  location: () => location,
});
const failedRequest = (url, errorText) => ({
  method: () => 'GET',
  url: () => url,
  failure: () => ({ errorText }),
});

await check('every browser script of every skill launches Chromium through browser.mjs, and nothing else asks for Playwright', () => {
  const skills = path.join(dir, '../..');
  const files = readdirSync(skills, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
    .map((entry) => path.join(skills, entry.name, 'scripts'))
    .filter((scripts) => existsSync(scripts))
    .flatMap((scripts) => readdirSync(scripts).map((f) => path.join(scripts, f)))
    .filter((f) => f.endsWith('.mjs') && f !== path.join(dir, 'browser.mjs'));
  assert.ok(files.some((f) => f.endsWith(path.join('my-home-photo-modelling', 'scripts', 'overlay-shots.mjs'))));
  for (const full of files) {
    const file = path.relative(skills, full);
    const text = readFileSync(full, 'utf8');
    assert.ok(!/require\(['"]playwright/.test(text), `${file} requires Playwright itself`);
    assert.ok(!/chromium\.launch/.test(text), `${file} launches Chromium itself`);
    assert.ok(!/addInitScript\(/.test(text), `${file}: an init script goes through addSiteScript`);
    if (/\blaunch\(/.test(text))
      assert.match(text, /import \{[^}]*\blaunch\b[^}]*\} from '(\.|\.\.\/\.\.\/my-home-environments\/scripts)\/browser\.mjs'/, `${file}: launch from browser.mjs`);
  }
});

await check("a check's init script skips the page's first about:blank, whose origin is opaque", () => {
  const ran = [];
  const script = siteScript((args) => ran.push(args), ['key', { view: 'first' }]);
  new Function('self', 'ran', script)({ origin: 'null' }, ran);
  assert.deepEqual(ran, []);
  new Function('self', 'ran', script)({ origin: 'https://site.test' }, ran);
  assert.deepEqual(ran, [['key', { view: 'first' }]]);
  new Function('self', 'ran', siteScript(() => ran.push('bare')))({ origin: 'https://site.test' }, ran);
  assert.equal(ran.at(-1), 'bare');
});

await check('a console error, a page error and a failed request are errors, with message, source and page', () => {
  const watch = browserErrors();
  const page = fakePage('https://site.test/?home=a');
  watch.watchPage(page);
  page.emit('console', { type: () => 'warning', text: () => 'slow', location: () => ({}) });
  page.emit('console', consoleError('Access to fetch at https://auth.test/ has been blocked by CORS policy'));
  const error = new Error('boom');
  error.stack = 'Error: boom\n    at draw (https://site.test/assets/scene.js:3:7)';
  page.emit('pageerror', error);
  page.emit('requestfailed', failedRequest('https://site.test/api/homes', 'net::ERR_FAILED'));
  page.emit('requestfailed', failedRequest('https://site.test/assets/a.webp', 'net::ERR_ABORTED'));
  const lines = [];
  assert.equal(watch.report((line) => lines.push(line)), false);
  assert.equal(lines[0], `FAIL  ${BROWSER_CHECK}: 3`);
  assert.match(lines[1], /console: Access to fetch .* blocked by CORS policy \| at https:\/\/site\.test\/assets\/main\.js:10:5 \| page https:\/\/site\.test\/\?home=a/);
  assert.match(lines[2], /pageerror: boom \| at draw \(https:\/\/site\.test\/assets\/scene\.js:3:7\)/);
  assert.match(lines[3], /request: GET net::ERR_FAILED \| at https:\/\/site\.test\/api\/homes/);
  assert.match(lines[4], /a deployment shows no browser error/);
  assert.equal(lines.length, 5);
});

await check('a request that got no answer for a long time is named when the check reports; a quick or finished one, or one of a closed page, is not', () => {
  let clock = 0;
  const watch = browserErrors(() => clock);
  const page = fakePage('https://site.test/?quality=fast');
  watch.watchPage(page);
  const request = (url) => ({ method: () => 'GET', url: () => url, failure: () => null });
  const hung = request('https://site.test/assets/wood.webp');
  const finished = request('https://site.test/api/homes');
  const failed = request('https://site.test/api/whoami');
  page.emit('request', hung);
  page.emit('request', finished);
  page.emit('request', failed);
  clock = 59_000;
  page.emit('requestfinished', finished);
  page.emit('requestfailed', Object.assign(failed, { failure: () => ({ errorText: 'net::ERR_ABORTED' }) }));
  page.emit('request', request('https://site.test/assets/late.webp'));
  const closed = fakePage('https://site.test/catalog');
  watch.watchPage(closed);
  closed.emit('request', request('https://site.test/assets/thumb.webp'));
  clock = 61_000;
  closed.emit('close');
  const lines = [];
  assert.equal(watch.report((line) => lines.push(line)), true);
  assert.equal(lines[0], `ok    ${BROWSER_CHECK}`);
  assert.equal(
    lines[1],
    '      still unanswered  GET https://site.test/assets/wood.webp, 61 s | page https://site.test/?quality=fast',
  );
  assert.equal(lines.length, 2);
});

await check('a request the network never answered is reported with where it stopped: the browser\'s last phase and a probe of the same origin', () => {
  process.env.SITE_TOKEN = 'secret-token-123';
  process.env.SITE_EDGE_LOCATION = 'DFW';
  const asked = [];
  const watch = browserErrors(
    () => 0,
    (origin) => (asked.push(origin), 'curl from this machine, right after: edge 192.0.2.1 secret-token-123'),
  );
  const page = fakePage('about:blank');
  watch.watchPage(page);
  const timedOut = (url, timing) =>
    Object.assign(failedRequest(url, 'net::ERR_TIMED_OUT'), { timing: () => timing });
  page.emit(
    'requestfailed',
    timedOut('https://site.test/catalog', {
      domainLookupStart: 0, domainLookupEnd: 3.2, connectStart: 3.2, secureConnectionStart: 21.6,
      connectEnd: -1, requestStart: -1, responseStart: -1,
    }),
  );
  page.emit('requestfailed', failedRequest('https://site.test/api/homes', 'net::ERR_FAILED'));
  page.emit('requestfailed', failedRequest('https://site.test/assets/a.webp', 'net::ERR_ABORTED'));
  for (let i = 0; i < PROBES + 2; i++) page.emit('requestfailed', timedOut(`https://site.test/assets/${i}.js`));
  assert.deepEqual(asked, Array(PROBES).fill('https://site.test'));
  const lines = [];
  watch.report((line) => lines.push(line));
  const where = lines.filter((line) => line.startsWith('      where it stopped  '));
  assert.equal(where.length, PROBES);
  assert.equal(
    where[0],
    '      where it stopped  https://site.test/catalog: the browser got as far as: the TLS handshake started, 22 ms in; ' +
      "curl from this machine, right after: edge 192.0.2.1 [redacted] | this machine's Cloudflare location: DFW",
  );
  assert.match(where[1], /assets\/0\.js: the browser recorded no phase of this request; curl/);
  delete process.env.SITE_TOKEN;
  delete process.env.SITE_EDGE_LOCATION;
  const unknown = browserErrors(() => 0, () => 'curl from this machine, right after: nothing');
  const other = fakePage();
  unknown.watchPage(other);
  other.emit('requestfailed', timedOut('https://site.test/catalog'));
  const said = [];
  unknown.report((line) => said.push(line));
  assert.match(said.at(-2), /this machine's Cloudflare location: not known$/);
  assert.equal(said.at(-1), `      ${OUTSIDE}`);
  assert.match(OUTSIDE, /GitHub's or Cloudflare's .* name it; one that recurs still gets a fix in CI, since a re-run never closes it$/);
});

await check('which failures count as never answered, and what the probe says when curl fails or cannot start', () => {
  for (const failure of ['net::ERR_TIMED_OUT', 'net::ERR_CONNECTION_RESET', 'net::ERR_NAME_NOT_RESOLVED', 'net::ERR_SSL_PROTOCOL_ERROR', 'net::ERR_QUIC_PROTOCOL_ERROR'])
    assert.equal(neverAnswered(failure), true, failure);
  for (const failure of ['net::ERR_ABORTED', 'net::ERR_FAILED', 'net::ERR_BLOCKED_BY_CLIENT', 'failed'])
    assert.equal(neverAnswered(failure), false, failure);
  assert.equal(reachedInBrowser(undefined), 'the browser recorded no phase of this request');
  const calls = [];
  const answered = probeOrigin('https://site.test', (command, args) => {
    calls.push([command, ...args]);
    return { stdout: 'edge 192.0.2.1, HTTP 200', stderr: '' };
  });
  assert.equal(answered, 'curl from this machine, right after: edge 192.0.2.1, HTTP 200');
  assert.equal(calls[0][0], 'curl');
  assert.equal(calls[0].at(-1), 'https://site.test/api/health/live');
  assert.ok(calls[0].includes('--max-time'));
  assert.ok(calls[0].includes('-v'));
  const verbose = [
    '* Host site.test:443 was resolved.',
    '* IPv4: 192.0.2.1, 192.0.2.2',
    '*   Trying 192.0.2.1:443...',
    '> GET /api/health/live HTTP/2',
    '> authorization: Bearer never-shown',
    'curl: (28) Connection timed out after 15002 milliseconds',
  ].join('\n');
  assert.equal(
    probeOrigin('https://site.test', () => ({ stdout: 'edge , HTTP 000', stderr: verbose })),
    'curl from this machine, right after: edge , HTTP 000 | Host site.test:443 was resolved. | IPv4: 192.0.2.1, 192.0.2.2 | ' +
      'Trying 192.0.2.1:443... | curl: (28) Connection timed out after 15002 milliseconds',
  );
  assert.equal(
    probeOrigin('https://site.test', () => ({ stdout: '', stderr: '', error: new Error('spawn curl ENOENT') })),
    'curl from this machine, right after: no output (spawn curl ENOENT)',
  );
});

await check('only the failure status a check answered itself, for that url, is not an error', () => {
  const watch = browserErrors();
  const page = fakePage();
  watch.watchPage(page);
  const mine = 'https://site.test/api/homes/a/opening-overrides/w';
  watch.answeredWithFailure(mine);
  const status = 'Failed to load resource: the server responded with a status of 500 ()';
  page.emit('console', consoleError(status, { url: mine }));
  page.emit('console', consoleError(status, { url: 'https://site.test/api/homes' }));
  page.emit('console', consoleError('TypeError: x is undefined', { url: mine }));
  assert.equal(watch.errors.length, 2);
});

await check('a repeated error is shown once with its count, and the site token is redacted', () => {
  process.env.SITE_TOKEN = 'secret-token-123';
  const watch = browserErrors();
  const page = fakePage();
  watch.watchPage(page);
  for (let i = 0; i < 3; i++) page.emit('console', consoleError('bad secret-token-123'));
  const lines = [];
  watch.report((line) => lines.push(line));
  assert.equal(lines.length, 3);
  assert.match(lines[1], /bad \[redacted\] .*\(3 times\)$/);
});

await check('every page of every context is watched and holds the pets at rest, and closing the browser reports', async () => {
  const scripts = [];
  const addInitScript = async ({ content }) => void scripts.push(content);
  const context = Object.assign(new EventEmitter(), { pages: () => [], addInitScript });
  const browser = {
    newContext: async () => context,
    newPage: async () => Object.assign(fakePage(), { addInitScript }),
    close: async () => undefined,
  };
  const watch = browserErrors();
  watched(browser, watch);
  await browser.newContext();
  const later = fakePage();
  context.emit('page', later);
  later.emit('pageerror', new Error('late'));
  (await browser.newPage()).emit('pageerror', new Error('own'));
  assert.equal(watch.errors.length, 2);
  watch.errors.length = 0;
  assert.equal(scripts.length, 2);
  for (const script of scripts) assert.match(script, /^if \(self\.origin !== 'null'\) \(function petsAtRest/);
  const stored = new Map();
  globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) };
  petsAtRest();
  assert.deepEqual(JSON.parse(stored.get('my-home.pets')), { v: 1, value: 'rest' });
  stored.set('my-home.pets', '{"v":1,"value":"wander"}');
  petsAtRest();
  assert.deepEqual(JSON.parse(stored.get('my-home.pets')), { v: 1, value: 'wander' });
  delete globalThis.localStorage;
  petsAtRest();
});

await check('a check that passed fails when the browser logged an error', () => {
  const program = `
    import { EventEmitter } from 'node:events';
    import { watched } from ${JSON.stringify(lib)};
    const page = Object.assign(new EventEmitter(), { url: () => 'https://site.test/', addInitScript: async () => {} });
    const browser = watched({ newContext: async () => {}, newPage: async () => page, close: async () => {} });
    await browser.newPage();
    page.emit('pageerror', new Error('boom'));
    await browser.close();
    process.exit(0);
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', program], { encoding: 'utf8' });
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stdout, /FAIL  no console, page or request errors in the browser: 1/);
  const clean = program.replace("page.emit('pageerror', new Error('boom'));", '');
  const ok = spawnSync(process.execPath, ['--input-type=module', '-e', clean], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^ok    no console, page or request errors in the browser$/m);
});

console.log(`${passed} passed, 0 failed`);
JS
