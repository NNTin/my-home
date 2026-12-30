import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasExif, problem } from './check.mjs';

const script = fileURLToPath(new URL('./check.mjs', import.meta.url));
const work = mkdtempSync(path.join(tmpdir(), 'check-images-'));
after(() => rmSync(work, { recursive: true, force: true }));

const u16 = (value) => Buffer.from([value >> 8, value & 0xff]);
const segment = (marker, body) =>
  Buffer.concat([Buffer.from([0xff, marker]), u16(body.length + 2), body]);
const jpeg = (...segments) =>
  Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3])]);
const JFIF = segment(0xe0, Buffer.from('JFIF\0\x01\x01', 'latin1'));
const EXIF = segment(0xe1, Buffer.from('Exif\0\0MM\0*\0\0\0\x08Make\0Phone', 'latin1'));

const chunk = (type, body) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  return Buffer.concat([length, Buffer.from(type, 'latin1'), body, Buffer.alloc(4)]);
};
const png = (...chunks) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.alloc(13)),
    ...chunks,
    chunk('IEND', Buffer.alloc(0)),
  ]);

const riff = (type, body) => {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from(type, 'latin1'), length, body, Buffer.alloc(body.length % 2)]);
};
const webp = (...chunks) => {
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...chunks]);
  return Buffer.concat([riff('RIFF', body).subarray(0, 8), body]);
};
const VP8 = riff('VP8 ', Buffer.from('EXIF inside pixel data is no metadata', 'latin1'));

describe('camera metadata', () => {
  it('is found in a JPEG, a PNG and a WebP', () => {
    assert.equal(hasExif(jpeg(JFIF, EXIF)), true);
    assert.equal(hasExif(png(chunk('eXIf', Buffer.from('MM\0*', 'latin1')))), true);
    assert.equal(hasExif(webp(VP8, riff('EXIF', Buffer.from('MM\0*', 'latin1')))), true);
  });

  it('is not found in a render or a texture without it, even where the bytes spell it', () => {
    assert.equal(hasExif(jpeg(JFIF)), false);
    assert.equal(hasExif(png(chunk('tEXt', Buffer.from('Exif\0\0', 'latin1')))), false);
    assert.equal(hasExif(webp(VP8)), false);
  });
});

describe('an image in the repository', () => {
  it('passes in the folders for icons, artworks, textures, design renders and the HUD art', () => {
    for (const file of [
      'apps/web/public/icons/icon-512.png',
      'apps/web/src/models/assets/pepper-coat.webp',
      'apps/web/src/finishes/artworks/a-1024.webp',
      'apps/web/src/finishes/textures/a/color-1024.webp',
      'docs/design/hud/a.jpg',
      'packages/sakuga-vfx/toggle/frames.webp',
    ])
      assert.equal(problem(file, jpeg(JFIF)), undefined, file);
  });

  it('fails anywhere else, naming the photo store', () => {
    assert.match(problem('docs/kitchen.jpg', jpeg(JFIF)), /outside .*photo store, named by id/);
    assert.match(problem('apps/web/src/a.png', png()), /outside/);
    assert.match(problem('apps/web/src/models/assets/photo.webp', webp(VP8)), /outside/);
  });

  it('fails with camera metadata even in an allowed folder', () => {
    assert.match(problem('docs/design/view.jpg', jpeg(JFIF, EXIF)), /camera metadata \(EXIF\)/);
  });

  it("fails in a camera's own formats", () => {
    for (const file of [
      'docs/design/a.heic',
      'docs/design/a.HEIF',
      'docs/design/a.dng',
      'docs/design/a.tif',
    ])
      assert.match(problem(file, Buffer.alloc(0)), /a camera's format/, file);
  });
});

describe('the check', () => {
  const run = (files) => {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work);
    spawnSync('git', ['init', '-q'], { cwd: work });
    for (const [file, bytes] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      writeFileSync(path.join(work, file), bytes);
    }
    spawnSync('git', ['add', '-A'], { cwd: work });
    return spawnSync(process.execPath, [script], { cwd: work, encoding: 'utf8' });
  };

  it('passes a repository of renders and textures', () => {
    const result = run({ 'docs/design/a.jpg': jpeg(JFIF), 'README.md': '# a\n' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /1 files, none a photo/);
  });

  it('fails a phone photo committed beside a doc', () => {
    const result = run({ 'docs/photos/kitchen.jpg': jpeg(JFIF, EXIF) });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /docs\/photos\/kitchen\.jpg: an image outside/);
  });
});
