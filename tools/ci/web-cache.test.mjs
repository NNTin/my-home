import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const conf = readFileSync(
  new URL('../../apps/web/nginx/default.conf.template', import.meta.url),
  'utf8',
);

function locations(text) {
  const found = [];
  for (const match of text.matchAll(/^ {4}location ([^{]+) \{\n([\s\S]*?)^ {4}\}/gm))
    found.push({ path: match[1].trim(), body: match[2] });
  return found;
}

const cacheOf = (body) =>
  [...body.matchAll(/add_header Cache-Control "([^"]*)"/g)].map((match) => match[1]);

describe('what the web server lets a cache keep (apps/web/nginx)', () => {
  const all = locations(conf);

  it('reads every location of the file', () => {
    assert.ok(all.length >= 9, `${all.length} locations`);
    assert.equal(
      all.reduce((sum, { body }) => sum + cacheOf(body).length, 0),
      [...conf.matchAll(/add_header Cache-Control/g)].length,
    );
  });

  it('never lets a shared cache keep an answer: each is private or not stored at all', () => {
    for (const { path, body } of all)
      for (const value of cacheOf(body)) {
        assert.doesNotMatch(value, /public|s-maxage/, path);
        assert.ok(value === 'no-store' || value.startsWith('private, '), `${path}: ${value}`);
      }
  });

  it("keeps the browser's own cache: a hashed asset for a year, a page revalidated", () => {
    const cache = (path) => cacheOf(all.find((location) => location.path === path)?.body ?? '');
    assert.deepEqual(cache('/assets/'), ['private, max-age=31536000, immutable']);
    assert.deepEqual(cache('/'), ['private, no-cache']);
    assert.deepEqual(cache('/connect'), ['private, no-cache']);
    assert.deepEqual(cache('= /manifest.webmanifest'), ['private, no-cache']);
  });

  it('leaves no location that serves a file without a Cache-Control', () => {
    for (const { path, body } of all)
      if (/try_files|return 200/.test(body)) assert.ok(cacheOf(body).length === 1, path);
  });
});
