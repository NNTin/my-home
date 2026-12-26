// The toggle's frame files are decoded by the page's decoder, off the main thread (#832): a sheet of 43 frames that an
// <img> loads is decoded on the main thread when it is first drawn, about a quarter of a second on a phone. The file
// itself asks a network for nothing: the camera surface holds it and has no network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakePage } from './fake-page.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(path.join(root, 'toggle/toggle.js'), 'utf8');
const settle = () => new Promise((done) => setImmediate(done));

function page({ decode } = {}) {
  const made = fakePage({ width: 390, height: 844, dpr: 2 });
  const seen = { decoded: [], images: [] };
  made.window.Image = class {
    constructor() {
      seen.images.push(this);
    }
    addEventListener() {}
  };
  made.run(source);
  const toggle = made.window.customElements.get('sakuga-toggle');
  if (decode)
    toggle.decode = (url) => {
      seen.decoded.push(url);
      return decode(url);
    };
  return { toggle, seen };
}

test('all the frames are decoded by the decoder the page gave, once, never through an <img>', async () => {
  const { toggle, seen } = page({
    decode: async (url) => ({ width: 2400, height: 1950, of: url }),
  });
  toggle.frames = { rest: '/rest.webp', all: '/frames.webp' };
  toggle.warm();
  toggle.warm();
  await settle();
  assert.deepEqual(seen.decoded, ['/frames.webp']);
  assert.deepEqual(seen.images, []);
});

test('a file that the decoder cannot give throws nothing, whether it rejects or throws', async () => {
  for (const decode of [
    async () => Promise.reject(new Error('404')),
    () => {
      throw new Error('no decoder here');
    },
  ]) {
    const { toggle, seen } = page({ decode });
    toggle.frames = { rest: '/rest.webp', all: '/frames.webp' };
    toggle.warm();
    await settle();
    assert.deepEqual(seen.decoded, ['/frames.webp']);
    assert.deepEqual(seen.images, []);
  }
});

test('without a decoder the frames are loaded with an <img>', async () => {
  const { toggle, seen } = page();
  toggle.frames = { rest: '/rest.webp', all: '/frames.webp' };
  toggle.warm();
  await settle();
  assert.equal(seen.images.length, 1);
  assert.equal(seen.images[0].src, '/frames.webp');
});

test('the file asks a network for nothing itself', () => {
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest/);
});

test('a frame is drawn only once it is decoded', () => {
  const ready = /const ready = \(img\) => ([^;]+);/.exec(source)?.[1];
  assert.equal(ready, '!!img && img.width > 0 && img.complete !== false');
  assert.match(source, /const WAITING = \{\};/);
});
