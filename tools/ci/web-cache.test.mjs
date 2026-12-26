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

describe('which encoding the web server answers a built asset in (apps/web/nginx)', () => {
  const all = locations(conf);
  const precompressed = all.filter(({ path }) => path.includes('/precompressed'));
  const accepts = (header) => {
    const pattern = conf.match(
      /map \$http_accept_encoding \$precompressed \{[\s\S]*?"~([^"]+)" 1;/,
    )?.[1];
    assert.ok(pattern, 'the map of Accept-Encoding');
    return new RegExp(pattern).test(header);
  };

  it('takes brotli only from a browser that accepts it', () => {
    for (const header of ['br', 'gzip, deflate, br, zstd', 'gzip,br', 'br;q=1.0, gzip;q=0.8'])
      assert.ok(accepts(header), header);
    for (const header of ['', 'gzip, deflate', 'gzip, brotli', 'vibr, gzip', 'identity'])
      assert.ok(!accepts(header), header);
  });

  it('sends a script or a stylesheet of /assets/ to its .br file, and nothing else', () => {
    const assets = all.find(({ path }) => path === '/assets/')?.body ?? '';
    const rewrite = assets.match(
      /if \(\$precompressed\) \{\s*rewrite (\S+) \/precompressed\$1 last;/,
    )?.[1];
    assert.ok(rewrite, 'the rewrite of /assets/');
    const sent = new RegExp(rewrite);
    for (const uri of ['/assets/vendor-ab12.js', '/assets/main-ab12.css'])
      assert.ok(sent.test(uri), uri);
    for (const uri of ['/assets/frames-ab12.webp', '/assets/a.js.br', '/assets/sub/a.js', '/a.js'])
      assert.ok(!sent.test(uri), uri);
  });

  it('answers a .br file as what it is: its type, br, never gzipped again, only from inside', () => {
    assert.deepEqual(
      precompressed.map(({ body }) => body.match(/default_type (\S+);/)?.[1]).sort(),
      ['application/javascript', 'text/css'],
    );
    for (const { path, body } of precompressed) {
      for (const line of ['internal;', 'gzip off;', 'types { }', 'add_header Content-Encoding br;'])
        assert.ok(body.includes(line), `${path}: ${line}`);
      assert.match(body, /add_header Vary Accept-Encoding;/, path);
      assert.match(body, /try_files \$asset\.br =404;/, path);
      assert.deepEqual(cacheOf(body), ['private, max-age=31536000, immutable'], path);
    }
    assert.match(conf, /^ {4}gzip_vary on;$/m);
  });
});
