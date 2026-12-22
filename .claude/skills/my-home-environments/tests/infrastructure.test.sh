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
    abort: () => done.push(['abort']),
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

check('a viewer of the feed gets an empty one, so a concurrent check never draws into the picture', () => {
  const stream = route(`https://${host}/api/homes/home/live/stream`, 'GET');
  assert.equal(answeredInfrastructure(stream, host), true);
  const [[how, answer]] = stream.done;
  assert.equal(how, 'fulfill');
  assert.equal(answer.contentType, 'text/event-stream');
  assert.match(answer.body, /^retry: 86400000\ndata: \{"type":"snapshot","entities":\[\]\}\n\n$/);
});

check('the check of the feed itself watches the real one, and the feed\'s writes are left to the caller', () => {
  const stream = route(`https://${host}/api/homes/home/live/stream`, 'GET');
  assert.equal(answeredInfrastructure(stream, host, { live: true }), false);
  const write = route(`https://${host}/api/homes/home/live/leases`, 'POST');
  assert.equal(answeredInfrastructure(write, host, { live: true }), false);
  assert.deepEqual([...stream.done, ...write.done], []);
});

/** The same route with a body, for the feed's writes. */
const sent = (url, method, body) => ({
  ...route(url, method),
  request: () => ({ url: () => url, method: () => method, postDataJSON: () => body }),
});

check('a walk sharing its position in any other check is answered in the browser, so nothing is written', () => {
  const leases = `https://${host}/api/homes/home/live/leases`;
  const done = [];
  const answer = (url, method, body) => {
    const write = sent(url, method, body);
    write.fulfill = (answer) => done.push(answer);
    assert.equal(answeredInfrastructure(write, host), true, `${method} ${url}`);
    return done.at(-1);
  };
  const made = answer(leases, 'POST', { entities: [{ category: 'person', source: 'walk' }] });
  assert.equal(made.status, 201);
  const lease = JSON.parse(made.body);
  assert.match(lease.leaseId, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(lease.entityIds.length, 1);
  assert.ok(lease.secret.length >= 16);
  const written = answer(`${leases}/${lease.leaseId}`, 'PUT', { seq: 3, poses: [] });
  assert.deepEqual(JSON.parse(written.body), { outcome: 'accepted', accepted: true, seq: 3 });
  assert.equal(answer(`${leases}/${lease.leaseId}`, 'DELETE', null).status, 204);
  const door = sent(`https://${host}/api/homes/home/live/doors/door-a`, 'PUT', { angle: 3 });
  assert.equal(answeredInfrastructure(door, host), false);
});

console.log(`${passed} passed, 0 failed`);
JS

fail=0
for script in "$scripts"/*.mjs; do
  guards=$(grep -c "host !== host) return route.continue();" "$script" || true)
  filters=$(grep -cE "if \(answeredInfrastructure\(route, host(, \{ live(: true)? \})?\)\) return;" "$script" || true)
  if [[ $guards -ne $filters ]]; then
    echo "FAIL  ${script##*/}: $guards request guards, $filters with the infrastructure filter"
    fail=1
  fi
done
[[ $fail -eq 0 ]] && echo "ok    every request guard of the scripts uses the filter"
exit "$fail"
