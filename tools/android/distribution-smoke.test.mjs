// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getter, main, smoke } from './distribution-smoke.mjs';

const apk = Buffer.alloc(4096, 7);
const kept = Buffer.alloc(2048, 3);
/** @param {string} file @param {Buffer} body */
const entry = (file, body, environment = 'staging') => ({
  environment,
  apk: { path: file, size: body.length },
  apkSha256: createHash('sha256').update(body).digest('hex'),
});
const released = Buffer.from(JSON.stringify(entry('my-home-staging-0.0.4.apk', apk)));
const statements = Buffer.from('[{"relation":["delegate_permission/common.handle_all_urls"]}]');
const list = [entry('my-home-staging-0.0.3.apk', kept)];

/**
 * @param {Record<string, (headers: import('node:http').IncomingHttpHeaders) => [number, Record<string, string>, Buffer?]>} [changed]
 */
async function served(changed = {}) {
  /** @type {Record<string, (headers: import('node:http').IncomingHttpHeaders) => [number, Record<string, string>, Buffer?]>} */
  const routes = {
    '/.well-known/assetlinks.json': () => [200, { 'content-type': 'application/json' }, statements],
    '/downloads/android/release.json': () => [
      200,
      { 'content-type': 'application/json', 'cache-control': 'no-store' },
      released,
    ],
    '/downloads/android/latest.apk': () => [
      302,
      { 'cache-control': 'no-store', location: '/downloads/android/my-home-staging-0.0.4.apk' },
    ],
    '/downloads/android/my-home-staging-0.0.4.apk': (headers) =>
      headers.range === 'bytes=0-99'
        ? [206, { 'content-type': 'application/vnd.android.package-archive' }, apk.subarray(0, 100)]
        : [
            200,
            {
              'content-type': 'application/vnd.android.package-archive',
              'content-disposition': 'attachment; filename="my-home-staging-0.0.4.apk"',
              'cache-control': 'public, max-age=31536000, immutable',
            },
            apk,
          ],
    '/downloads/android/my-home-staging-0.0.3.apk': () => [200, {}, kept],
    ...changed,
  };
  const server = createServer((request, response) => {
    const route = routes[request.url ?? ''];
    const [status, headers, body] = route ? route(request.headers) : [404, {}];
    response.writeHead(status, headers).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  const run = () =>
    smoke(getter(`http://127.0.0.1:${address.port}`), {
      environment: 'staging',
      statements,
      released,
      kept: list,
    });
  try {
    await run();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    server.close();
  }
}

describe('the distribution smoke', () => {
  it('passes an image that serves its statements and its release set, and nothing else', async () => {
    assert.equal(await served(), null);
  });

  it('fails each way the image can serve the wrong thing', async () => {
    const cases = {
      'the statements are not served as JSON': {
        '/.well-known/assetlinks.json': () => [200, { 'content-type': 'text/plain' }, statements],
      },
      "the image does not serve staging's statements": {
        '/.well-known/assetlinks.json': () => [
          200,
          { 'content-type': 'application/json' },
          Buffer.from('[]'),
        ],
      },
      '/index.html answers 200, not 404': { '/index.html': () => [200, {}, Buffer.from('x')] },
      'release.json may be kept by a cache': {
        '/downloads/android/release.json': () => [
          200,
          { 'content-type': 'application/json' },
          released,
        ],
      },
      'the redirect of latest.apk may be kept by a cache, and would then name an older file': {
        '/downloads/android/latest.apk': () => [
          302,
          { location: '/downloads/android/my-home-staging-0.0.4.apk' },
        ],
      },
      'latest.apk does not redirect to my-home-staging-0.0.4.apk on the same origin': {
        '/downloads/android/latest.apk': () => [
          302,
          {
            'cache-control': 'no-store',
            location: 'https://elsewhere.example/my-home-staging-0.0.4.apk',
          },
        ],
      },
      'the APK cannot be fetched in ranges': {
        '/downloads/android/my-home-staging-0.0.4.apk': () => [
          200,
          {
            'content-type': 'application/vnd.android.package-archive',
            'content-disposition': 'attachment',
            'cache-control': 'immutable',
          },
          apk,
        ],
      },
      'the kept release my-home-staging-0.0.3.apk answers 404': {
        '/downloads/android/my-home-staging-0.0.3.apk': () => [404, {}],
      },
      '/latest.conf answers 200, not 404': { '/latest.conf': () => [200, {}, Buffer.from('x')] },
    };
    for (const [message, changed] of Object.entries(cases))
      assert.equal(await served(/** @type {never} */ (changed)), message);
  });

  it('is started by its launcher with the image and the environment', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const ran = spawnSync('bash', [path.join(here, 'distribution-smoke.sh')], { encoding: 'utf8' });
    assert.equal(ran.status, 2);
    assert.match(ran.stderr, /^usage: distribution-smoke\.sh <image> <environment>/);
    assert.equal(await main(['only-one'], here), 2);
  });
});
