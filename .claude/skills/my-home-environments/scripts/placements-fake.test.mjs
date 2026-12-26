import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addPlacements,
  PLACEMENTS_SENT,
  sendsPlacements,
  withPlacements,
} from './placements-fake.mjs';

const add = (items, homeId) => [...items, { id: 'extra', homeId }];

test('the placements list and the bootstrap both send placements, nothing else does', () => {
  for (const path of ['/api/bootstrap', '/api/homes/a/placements']) {
    assert.equal(sendsPlacements(path), true, path);
    assert.match(`https://home.test${path}?include=removed`, PLACEMENTS_SENT);
    assert.match(`https://home.test${path}`, PLACEMENTS_SENT);
  }
  for (const path of ['/api/homes/a', '/api/homes/a/placements/p1', '/api/bootstrapped']) {
    assert.equal(sendsPlacements(path), false, path);
    assert.doesNotMatch(`https://home.test${path}`, PLACEMENTS_SENT);
  }
});

test('the list is changed with the home of its address', () => {
  assert.deepEqual(withPlacements('/api/homes/a%20b/placements', { items: [{ id: 'p' }] }, add), {
    items: [{ id: 'p' }, { id: 'extra', homeId: 'a b' }],
  });
});

test('the bootstrap is changed in its home, and keeps everything else', () => {
  const body = {
    homes: [{ id: 'a' }],
    home: { model: { id: 'a' }, openingOverrides: [], placements: [{ id: 'p' }] },
  };
  assert.deepEqual(withPlacements('/api/bootstrap', body, add), {
    homes: [{ id: 'a' }],
    home: {
      model: { id: 'a' },
      openingOverrides: [],
      placements: [{ id: 'p' }, { id: 'extra', homeId: 'a' }],
    },
  });
  const bare = { homes: [{ id: 'a' }], home: { model: { id: 'a' } } };
  assert.deepEqual(withPlacements('/api/bootstrap', bare, add).home.placements, [
    { id: 'extra', homeId: 'a' },
  ]);
});

test('a bootstrap without a home, and any other answer, is left as it is', () => {
  const empty = { homes: [] };
  assert.equal(withPlacements('/api/bootstrap', empty, add), empty);
  const other = { id: 'a' };
  assert.equal(withPlacements('/api/homes/a', other, add), other);
});

test('a page gets extra placements in what the api sends, with the token, until they are taken off', async () => {
  const routes = [];
  const page = {
    route: async (pattern, handler) => routes.push([pattern, handler]),
    unroute: async (pattern) =>
      routes.splice(0, routes.length, ...routes.filter(([p]) => p !== pattern)),
  };
  const without = await addPlacements(page, 'secret', [{ id: 'extra' }]);
  assert.equal(routes.length, 1);
  const sent = [];
  const route = (method, url, ok = true) => ({
    request: () => ({ method: () => method, url: () => url, headers: () => ({ accept: 'x' }) }),
    abort: () => 'aborted',
    fetch: async ({ headers }) => {
      sent.push(headers);
      return { ok: () => ok, json: async () => ({ items: [{ id: 'p' }] }) };
    },
    fulfill: (answer) => answer,
  });
  const [, handler] = routes[0];
  const answer = await handler(
    route('GET', 'https://home.test/api/homes/a/placements?include=removed'),
  );
  assert.deepEqual(answer.json, { items: [{ id: 'p' }, { id: 'extra', homeId: 'a' }] });
  assert.deepEqual(sent, [{ accept: 'x', authorization: 'Bearer secret' }]);
  assert.equal(await handler(route('POST', 'https://home.test/api/homes/a/placements')), 'aborted');
  const failed = await handler(route('GET', 'https://home.test/api/bootstrap', false));
  assert.equal(failed.json, undefined);
  await without();
  assert.equal(routes.length, 0);
});
