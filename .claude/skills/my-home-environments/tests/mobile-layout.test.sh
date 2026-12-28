#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { interceptMobileLayout } = await import(
  pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'mobile-layout.mjs')).href
);
const host = 'preview.example';
const blocked = [];
const fetched = [];
const model = { id: 'test-home' };
const home = '/api/homes/test-home';
const layout = home + '/layout';
const proposalUrl = layout + '/proposals/proposal-test';
let handle;
let status;
const fixture = await interceptMobileLayout(
  { route: async (_pattern, run) => { handle = run; } },
  { host, token: 'test-token', blocked },
);
const ask = (method, pathname, input = null) =>
  handle({
    request: () => ({
      url: () => `https://${host}${pathname}`,
      method: () => method,
      headers: () => ({}),
      postDataJSON: () => input,
    }),
    fetch: async ({ url = `https://${host}${pathname}` }) => {
      fetched.push([method, new URL(url).pathname]);
      return { ok: () => true, json: async () => ({ [home]: model, [home + '/placements']: { items: [] } })[new URL(url).pathname] };
    },
    fulfill: ({ body, status: answered }) => {
      status = answered;
      return JSON.parse(body);
    },
    abort: () => 'aborted',
  });

assert.equal(await ask('PUT', proposalUrl, {}), 'aborted');
assert.deepEqual(fetched, []);
const baseline = await ask('GET', layout);
assert.deepEqual(baseline.model, model);
const revision = baseline.revision;
const door = { kind: 'setOpening', openingId: 'door-1', offset: 1.2 };
const draft = { baseRevision: revision, version: 0, operations: [door], source: { kind: 'manual' } };
const chair = { typeId: 'furniture.chair', levelId: 'floor', position: { x: 0, z: 0 } };
const withFurniture = { ...draft, placements: [{ kind: 'create', id: 'new-1', body: chair }] };
assert.equal(await ask('PUT', proposalUrl, withFurniture), 'aborted');
const proposed = await ask('PUT', proposalUrl, draft);
assert.equal(proposed.status, 'pending');
assert.equal('placements' in proposed, false);
assert.deepEqual(await ask('GET', layout + '/proposals?source=ar&status=pending'), { items: [] });
assert.deepEqual(
  (await ask('GET', layout + '/proposals?status=pending')).items.map(({ id, changes }) => [id, changes]),
  [['proposal-test', 1]],
);

const decisionUrl = proposalUrl + '/decision';
assert.equal(await ask('POST', decisionUrl, { action: 'accept', version: 2 }), 'aborted');
const accepted = await ask('POST', decisionUrl, { action: 'accept', version: 1 });
assert.equal(accepted.status, 'accepted');
assert.equal('createdPlacements' in accepted, false);
assert.deepEqual(fixture.operations(), [door]);
assert.deepEqual(fixture.active(), []);
console.log('ok    the mobile fixture reviews a geometry proposal locally and refuses one with furniture');

const created = await ask('POST', home + '/placements', chair);
assert.deepEqual([status, created.id, created.version], [201, 'mobile-smoke-1', 1]);
const piece = home + '/placements/' + created.id;
const moved = await ask('PATCH', piece, { version: 1, position: { x: 1, z: 2 } });
assert.deepEqual([status, moved.version, moved.position], [200, 2, { x: 1, z: 2 }]);
const stale = await ask('PATCH', piece, { version: 1, rotationY: 1 });
assert.deepEqual([status, stale.kind, stale.currentVersion], [409, 'conflict', 2]);
assert.equal(fixture.active()[0].rotationY, 0);
assert.equal((await ask('DELETE', piece + '?version=2')).version, 3);
assert.deepEqual(fixture.active(), []);
assert.equal((await ask('POST', piece + '/restore')).version, 4);
assert.equal((await ask('POST', piece + '/restore')).kind, 'conflict');
assert.equal(fixture.writes(), 4);
assert.deepEqual(await ask('GET', home + '/placements'), { items: fixture.active() });
assert.equal(await ask('POST', home + '/notes', { body: 'x' }), 'aborted');
assert.deepEqual(blocked, [
  'PUT ' + proposalUrl,
  'PUT ' + proposalUrl,
  'POST ' + decisionUrl,
  'POST ' + home + '/notes',
]);
assert.deepEqual(fetched, [['GET', home], ['GET', home + '/placements']]);
console.log('ok    the mobile fixture answers each furniture write in the browser, with the version check');

const { pieceWritten, underToolbar } = await import(
  pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'mobile-layout.mjs')).href
);
const answer = (method, pathname, answered) => ({
  url: () => `https://${host}${pathname}`,
  status: () => answered,
  request: () => ({ method: () => method }),
});
for (const [method, pathname, answered] of [
  ['POST', home + '/placements', 201],
  ['PATCH', piece, 200],
  ['DELETE', piece + '?version=2', 200],
  ['POST', piece + '/restore', 200],
])
  assert.equal(pieceWritten(answer(method, pathname, answered)), true, `${method} ${pathname}`);
for (const [method, pathname, answered] of [
  ['GET', home + '/placements', 200],
  ['PATCH', piece, 409],
  ['PUT', proposalUrl, 200],
  ['PUT', home + '/opening-overrides/door-1', 200],
])
  assert.equal(pieceWritten(answer(method, pathname, answered)), false, `${method} ${pathname}`);
console.log('ok    a saved move, add, delete or undo is each a piece write the phone smoke waits for');

const toolbar = { x: 12, y: 195, width: 366, height: 83 };
const finger = underToolbar(toolbar);
assert.equal(finger.x, toolbar.x + toolbar.width / 2);
assert.ok(finger.y - (toolbar.y + toolbar.height) > 12 + 16, `${finger.y}`);
console.log('ok    the finger starts below the toolbar and its gap, on the piece, clear of its buttons');

const { toolbarAtRest } = await import(
  pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'mobile-layout.mjs')).href
);
const watched = (windows) => {
  let seen = 0;
  return { evaluate: async () => windows[Math.min(seen++, windows.length - 1)] };
};
const at = { ...toolbar, x: 12 };
const box = { boundingBox: async () => at };
assert.equal(
  await toolbarAtRest(watched([{ changes: 4, last: [1] }, { changes: 1, last: [2] }, { changes: 0, last: [2] }]), box),
  at,
);
await assert.rejects(
  toolbarAtRest(watched([{ changes: 3, last: [1] }]), box, { timeout: 0 }),
  /the piece and the camera to come to rest/,
);
await assert.rejects(toolbarAtRest(watched([{ changes: 0, last: undefined }]), box, { timeout: 0 }), /come to rest/);
console.log('ok    the finger waits for the piece and the camera to rest, not for the whole view');
JS
