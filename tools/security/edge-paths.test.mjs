import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PUBLIC_PATHS } from '../ci/edge-stand-in.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const OPEN = new Set(['public', 'bearer']);

export function documentedPaths(markdown) {
  const section = markdown.split(/^## /m).find((part) => part.startsWith('The public paths'));
  assert.ok(section, 'docs/security.md has a section "The public paths"');
  const rows = [...section.matchAll(/^\| `(\/[^`]*)` +\| `([a-z-]+)` +\|/gm)];
  return Object.fromEntries(rows.map(([, path, access]) => [path, access]));
}

export function manifestPaths(manifest) {
  const open = {};
  for (const [key, { access }] of Object.entries(manifest)) {
    if (!OPEN.has(access)) continue;
    const path = key.slice(key.indexOf(' ') + 1);
    assert.equal(open[path] ?? access, access, `${path} has one access for all its methods`);
    open[path] = access;
  }
  return open;
}

const sorted = (object) =>
  Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));

test('the public paths of docs/security.md are those the manifest serves without an identity', () => {
  const documented = documentedPaths(read('docs/security.md'));
  const served = manifestPaths(JSON.parse(read('apps/api/route-access.json')));
  assert.ok(Object.keys(documented).length > 0);
  assert.deepEqual(sorted(served), sorted(documented));
});

test("the preview's edge stand-in lets exactly the documented paths through", () => {
  const documented = Object.keys(documentedPaths(read('docs/security.md'))).sort();
  assert.deepEqual([...PUBLIC_PATHS].sort(), documented);
});

test('a documented path that is missing from the manifest, or one more in it, is found', () => {
  const table =
    '## The public paths\n\n| `/api/a` | `public` | x |\n| `/api/b` | `bearer` | y |\n\n## Next\n| `/api/c` | `public` | z |\n';
  assert.deepEqual(documentedPaths(table), { '/api/a': 'public', '/api/b': 'bearer' });
  const manifest = {
    'GET /api/a': { access: 'public' },
    'ALL /api/b': { access: 'bearer' },
    'GET /api/c': { access: 'signed-in' },
  };
  assert.deepEqual(manifestPaths(manifest), documentedPaths(table));
  assert.notDeepEqual(
    manifestPaths({ ...manifest, 'POST /api/new': { access: 'public' } }),
    documentedPaths(table),
  );
  assert.throws(
    () =>
      manifestPaths({ 'GET /api/a': { access: 'public' }, 'POST /api/a': { access: 'bearer' } }),
    /one access for all its methods/,
  );
});
