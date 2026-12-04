import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureModel, MODEL_SHA256, MODEL_URL, moduleSource } from './hand-landmarker-plugin';

const bytes = new TextEncoder().encode('a hand model');
const pinned = createHash('sha256').update(bytes).digest('hex');
const text = (read: Uint8Array) => new TextDecoder().decode(read);
const dirs: string[] = [];
const fresh = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'hand-landmarker-'));
  dirs.push(dir);
  return dir;
};

afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('the hand model of the build', () => {
  it('is pinned to one address and one SHA-256', () => {
    expect(MODEL_URL).toMatch(
      /^https:\/\/storage\.googleapis\.com\/mediapipe-models\/hand_landmarker\//,
    );
    expect(MODEL_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is downloaded once and then read from the cache', async () => {
    const dir = await fresh();
    const download = vi.fn(async () => bytes);
    expect(text(await ensureModel(dir, download, 'https://example.test/m', pinned))).toBe(
      'a hand model',
    );
    expect(text(await ensureModel(dir, download, 'https://example.test/m', pinned))).toBe(
      'a hand model',
    );
    expect(download).toHaveBeenCalledTimes(1);
    expect((await readdir(dir)).filter((name) => name.endsWith('.part'))).toEqual([]);
  });

  it('is downloaded again when the cached file is not the pinned one', async () => {
    const dir = await fresh();
    await writeFile(path.join(dir, `hand_landmarker-${pinned.slice(0, 16)}.task`), 'changed');
    const download = vi.fn(async () => bytes);
    expect(text(await ensureModel(dir, download, 'https://example.test/m', pinned))).toBe(
      'a hand model',
    );
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('fails the build on a file with another SHA-256', async () => {
    const dir = await fresh();
    const download = async () => new TextEncoder().encode('another model');
    await expect(ensureModel(dir, download, 'https://example.test/m', pinned)).rejects.toThrow(
      `not the pinned ${pinned}`,
    );
    expect(await readdir(dir)).toEqual([]);
  });

  it('names the three files to the page', () => {
    expect(moduleSource({ model: '/a.task', wasmLoader: '/b.js', wasmBinary: '/c.wasm' })).toBe(
      'export const model = "/a.task", wasmLoader = "/b.js", wasmBinary = "/c.wasm";',
    );
  });
});
