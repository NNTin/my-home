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
    fulfill: ({ body }) => JSON.parse(body),
    abort: () => 'aborted',
  });

assert.equal(await ask('PUT', proposalUrl, {}), 'aborted');
assert.deepEqual(fetched, []);
const baseline = await ask('GET', layout);
assert.deepEqual(baseline.model, model);
const revision = baseline.revision;
const chair = {
  kind: 'create', id: 'new-1',
  body: { typeId: 'furniture.chair', levelId: 'floor', position: { x: 0, z: 0 } },
};
const draft = { baseRevision: revision, version: 0, operations: [], placements: [chair], source: { kind: 'manual' } };
const proposed = await ask('PUT', proposalUrl, draft);
assert.equal(proposed.status, 'pending');
assert.deepEqual(proposed.placements, [chair]);
assert.deepEqual(await ask('GET', layout + '/proposals?source=ar&status=pending'), { items: [] });
assert.deepEqual(
  (await ask('GET', layout + '/proposals?status=pending')).items.map(({ id, changes }) => [id, changes]),
  [['proposal-test', 1]],
);
assert.deepEqual(fixture.active(), []);
assert.equal(fixture.decisions(), 0);
assert.deepEqual(await ask('GET', home + '/placements'), { items: [] });

const decisionUrl = proposalUrl + '/decision';
assert.equal(await ask('POST', decisionUrl, { action: 'accept', version: 2 }), 'aborted');
assert.deepEqual(fixture.active(), []);
const accepted = await ask('POST', decisionUrl, { action: 'accept', version: 1 });
assert.equal(accepted.status, 'accepted');
assert.equal(fixture.decisions(), 1);
assert.deepEqual(accepted.createdPlacements, { 'new-1': 'mobile-smoke-1' });
assert.deepEqual(await ask('GET', home + '/placements'), { items: fixture.active() });
assert.equal(await ask('POST', home + '/placements', chair.body), 'aborted');
assert.deepEqual(blocked, ['PUT ' + proposalUrl, 'POST ' + decisionUrl, 'POST ' + home + '/placements']);
assert.deepEqual(fetched, [['GET', home], ['GET', home + '/placements'], ['GET', home + '/placements']]);
console.log('ok    the mobile fixture stages a proposal locally, lists it, and applies it only on an exact accept');
JS
