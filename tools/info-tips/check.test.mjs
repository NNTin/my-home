import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { checkImages, imageName, readPoses, SIDES, webpSize } from './check.mjs';

const poses = {
  ...readPoses(),
  image: { width: 64, height: 40, quality: 80 },
  poses: [
    { control: 'bloom', view: '/', why: 'test', off: { label: 'Off' }, on: { label: 'On' } },
    { control: 'tufts', view: '/', why: 'test', off: { label: 'Off' }, on: { label: 'On' } },
  ],
};

const picture = (grey, width = 64, height = 40, lossless = false) =>
  sharp({ create: { width, height, channels: 3, background: { r: grey, g: grey, b: grey } } })
    .webp({ quality: 80, lossless })
    .toBuffer();

let dir = '';
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function folder(write) {
  dir = mkdtempSync(path.join(tmpdir(), 'info-tips-'));
  await write((name, bytes) => writeFileSync(path.join(dir, name), bytes));
  return dir;
}

const complete = async (put) => {
  for (const { control } of poses.poses)
    for (const [i, side] of SIDES.entries())
      put(imageName(control, side), await picture(40 + i * 150));
};

describe('the info-tip images of a build', () => {
  it('pass with both images of every pose at the size of the list', async () => {
    assert.deepEqual(checkImages(await folder(complete), poses), []);
  });

  it('name a missing image, a wrong size, an image that is no WebP and a stray file', async () => {
    const at = await folder(async (put) => {
      await complete(put);
      rmSync(path.join(dir, 'tufts.on.webp'));
      put('bloom.off.webp', await picture(10, 32, 20));
      put('bloom.on.webp', Buffer.from('not a picture at all, but long enough'));
      put('old.on.webp', await picture(10));
    });
    assert.deepEqual(checkImages(at, poses), [
      'bloom.off.webp: 32×20, not 64×40',
      'bloom.on.webp: not a WebP image',
      'tufts.on.webp: missing',
      'old.on.webp: no pose in apps/web/info-tips/poses.json',
    ]);
  });

  it('fail a pose whose two images are the same picture', async () => {
    const at = await folder(async (put) => {
      await complete(put);
      put('tufts.on.webp', await picture(40));
    });
    assert.deepEqual(checkImages(at, poses), [
      'tufts: off and on are the same picture; pick a pose that shows it',
    ]);
  });

  it('fail a build without the folder', () => {
    assert.match(checkImages('/nowhere/info-tips', poses)[0], /no info-tip images/);
  });

  it('read the size of lossy, lossless and extended WebP', async () => {
    assert.deepEqual(webpSize(await picture(9, 640, 400)), { width: 640, height: 400 });
    assert.deepEqual(webpSize(await picture(9, 333, 77, true)), { width: 333, height: 77 });
    const extended = await sharp({
      create: { width: 50, height: 30, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } },
    })
      .webp()
      .toBuffer();
    assert.deepEqual(webpSize(extended), { width: 50, height: 30 });
  });

  it('reads the real list', () => {
    const real = readPoses();
    assert.ok(real.poses.length > 0);
    assert.deepEqual(Object.keys(real.image).sort(), ['height', 'quality', 'width']);
  });

  it('runs as a command that fails on a problem', async () => {
    const at = await folder(async () => {});
    const tool = fileURLToPath(new URL('./check.mjs', import.meta.url));
    const run = spawnSync(process.execPath, [tool, at], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /info-tips: preset\.off\.webp: missing/);
    assert.equal(spawnSync(process.execPath, [tool]).status, 2);
  });
});
