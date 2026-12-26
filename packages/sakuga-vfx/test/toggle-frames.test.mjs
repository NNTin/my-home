// The toggle's frame files are fetched and decoded off the main thread (#832): a sheet of 43 frames that an <img>
// loads is decoded on the main thread when it is first drawn, about a quarter of a second on a phone.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakePage } from './fake-page.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(path.join(root, 'toggle/toggle.js'), 'utf8');
const settle = () => new Promise((done) => setImmediate(done));

function page({ bitmaps = true, answer } = {}) {
  const made = fakePage({ width: 390, height: 844, dpr: 2 });
  const seen = { fetched: [], decoded: [], images: [] };
  made.window.fetch = async (url) => {
    seen.fetched.push(url);
    return answer ? answer(url) : { ok: true, blob: async () => `blob of ${url}` };
  };
  if (bitmaps)
    made.window.createImageBitmap = async (blob) => {
      seen.decoded.push(blob);
      return { width: 2400, height: 1950, of: blob };
    };
  made.window.Image = class {
    constructor() {
      seen.images.push(this);
    }
    addEventListener() {}
  };
  made.run(source);
  return { toggle: made.window.customElements.get('sakuga-toggle'), seen };
}

test('all the frames are fetched and decoded as a bitmap, never through an <img>', async () => {
  const { toggle, seen } = page();
  toggle.frames = { rest: '/rest.webp', all: '/frames.webp' };
  toggle.warm();
  toggle.warm();
  await settle();
  assert.deepEqual(seen.fetched, ['/frames.webp']);
  assert.deepEqual(seen.decoded, ['blob of /frames.webp']);
  assert.deepEqual(seen.images, []);
});

test('a file that does not arrive is not decoded, and nothing is thrown', async () => {
  const { toggle, seen } = page({ answer: async () => ({ ok: false, status: 404 }) });
  toggle.frames = { rest: '/rest.webp', all: '/frames.webp' };
  toggle.warm();
  await settle();
  assert.deepEqual(seen.fetched, ['/frames.webp']);
  assert.deepEqual(seen.decoded, []);
});

test('a browser without createImageBitmap loads the frames with an <img>', async () => {
  const { toggle, seen } = page({ bitmaps: false });
  toggle.frames = { rest: '/rest.webp', all: '/frames.webp' };
  toggle.warm();
  await settle();
  assert.deepEqual(seen.fetched, []);
  assert.equal(seen.images.length, 1);
  assert.equal(seen.images[0].src, '/frames.webp');
});

test('a frame is drawn only once it is decoded', () => {
  const ready = /const ready = \(img\) => ([^;]+);/.exec(source)?.[1];
  assert.equal(ready, '!!img && img.width > 0 && img.complete !== false');
  assert.match(source, /const WAITING = \{\};/);
});
