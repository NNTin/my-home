#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { isInfrastructure, answeredInfrastructure } = await import(
  pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'infrastructure.mjs')).href
);
const host = 'home-staging.nntin.xyz';
let passed = 0;
const check = (name, run) => {
  run();
  passed += 1;
  console.log(`ok    ${name}`);
};

check("Cloudflare's beacon and its other endpoints on the environment's host are infrastructure", () => {
  assert.equal(isInfrastructure(`https://${host}/cdn-cgi/rum`, host), true);
  assert.equal(isInfrastructure(new URL(`https://${host}/cdn-cgi/challenge-platform/x?y=1`), host), true);
});

check('nothing of the app is: its api, its pages, a path that only contains the name', () => {
  for (const pathname of [
    '/api/homes/home/placements',
    '/api/homes/home/photos',
    '/',
    '/catalog',
    '/cdn-cgi',
    '/assets/cdn-cgi/rum',
    '/api/cdn-cgi/rum',
  ])
    assert.equal(isInfrastructure(`https://${host}${pathname}`, host), false, pathname);
});

check("the script Cloudflare injects into a page is infrastructure too, on its own host and nowhere else", () => {
  const script = 'https://static.cloudflareinsights.com/beacon.min.js';
  assert.equal(isInfrastructure(script, host), true);
  assert.equal(isInfrastructure(`${script}/vce70182?x=1`, host), true);
  assert.equal(isInfrastructure('https://static.cloudflareinsights.com/other.js', host), false);
  assert.equal(isInfrastructure('https://static.cloudflareinsights.com/beacon.min.js.map', host), false);
  assert.equal(isInfrastructure('https://cloudflareinsights.com/beacon.min.js', host), false);
  assert.equal(isInfrastructure('https://static.cloudflareinsights.com.example.org/beacon.min.js', host), false);
  assert.equal(isInfrastructure(`https://${host}/beacon.min.js`, host), false);
});

check('nor is the same path on another host', () => {
  assert.equal(isInfrastructure('https://example.org/cdn-cgi/rum', host), false);
  assert.equal(isInfrastructure('https://home.nntin.xyz/cdn-cgi/rum', host), false);
});

/** A Playwright route that records what is done with it. */
const route = (url, method = 'POST') => {
  const done = [];
  return {
    done,
    request: () => ({ url: () => url, method: () => method }),
    fulfill: (answer) => done.push(['fulfill', answer]),
    abort: (reason) => done.push(reason ? ['abort', reason] : ['abort']),
    continue: (options) => done.push(['continue', options]),
  };
};

check('the beacon is answered inside the browser with nothing: not sent on, not aborted', () => {
  const beacon = route(`https://${host}/cdn-cgi/rum`);
  assert.equal(answeredInfrastructure(beacon, host), true);
  assert.deepEqual(beacon.done, [['fulfill', { status: 204, body: '' }]]);
});

check('a write of the app is left to the caller, untouched: the read-only guard still refuses it', () => {
  for (const [url, method] of [
    [`https://${host}/api/homes/home/placements`, 'POST'],
    [`https://${host}/api/homes/home/photos/1`, 'DELETE'],
    [`https://${host}/api/homes/home/seed`, 'PUT'],
  ]) {
    const write = route(url, method);
    assert.equal(answeredInfrastructure(write, host), false, url);
    assert.deepEqual(write.done, []);
  }
});

check("the injected script is cancelled inside the browser: its tag has an integrity attribute no other answer satisfies, and no page waits on Cloudflare's host", () => {
  const script = route('https://static.cloudflareinsights.com/beacon.min.js/vce70182', 'GET');
  assert.equal(answeredInfrastructure(script, host), true);
  assert.deepEqual(script.done, [['abort', 'aborted']]);
  const other = route('https://static.cloudflareinsights.com/other.js', 'GET');
  assert.equal(answeredInfrastructure(other, host), false);
  assert.deepEqual(other.done, []);
});

console.log(`${passed} passed, 0 failed`);
JS

fail=0
for script in "$scripts"/*.mjs; do
  guards=$(grep -c "host !== host) return route.continue();" "$script" || true)
  filters=$(grep -c "if (answeredInfrastructure(route, host)) return;" "$script" || true)
  if [[ $guards -ne $filters ]]; then
    echo "FAIL  ${script##*/}: $guards request guards, $filters with the infrastructure filter"
    fail=1
  fi
  late=$(grep -A1 "host !== host) return route.continue();" "$script" | grep -c "answeredInfrastructure(route, host)" || true)
  if [[ $late -ne 0 ]]; then
    echo "FAIL  ${script##*/}: $late guards let another host through before the infrastructure filter, which answers Cloudflare's script on its own host"
    fail=1
  fi
done
[[ $fail -eq 0 ]] && echo "ok    every request guard of the scripts uses the filter, and uses it first"
exit "$fail"
