#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.env.SCRIPTS_DIR;
const lib = pathToFileURL(path.join(dir, 'browser.mjs')).href;
const { browserErrors, watched, siteScript, BROWSER_CHECK } = await import(lib);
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

await check('every browser check launches Chromium through browser.mjs, and nothing else asks for Playwright', () => {
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'browser.mjs')) {
    const text = readFileSync(path.join(dir, file), 'utf8');
    assert.ok(!/require\(['"]playwright/.test(text), `${file} requires Playwright itself`);
    assert.ok(!/chromium\.launch/.test(text), `${file} launches Chromium itself`);
    assert.ok(!/addInitScript\(/.test(text), `${file}: an init script goes through addSiteScript`);
    if (/\blaunch\(/.test(text))
      assert.match(text, /import \{[^}]*\blaunch\b[^}]*\} from '\.\/browser\.mjs'/, `${file}: launch from browser.mjs`);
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

await check('every page of every context is watched, and closing the browser reports', async () => {
  const context = Object.assign(new EventEmitter(), { pages: () => [] });
  const browser = {
    newContext: async () => context,
    newPage: async () => fakePage(),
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
});

await check('a check that passed fails when the browser logged an error', () => {
  const program = `
    import { EventEmitter } from 'node:events';
    import { watched } from ${JSON.stringify(lib)};
    const page = Object.assign(new EventEmitter(), { url: () => 'https://site.test/' });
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
