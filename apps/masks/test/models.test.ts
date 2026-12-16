import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchModels } from '../models/fetch.mjs';
import { PINNED } from '../models/pinned.mjs';
import { bestMask, checkedQuiet, loadModels, prompt } from '../src/models';

describe('the prompt for a mask', () => {
  it('is the pet’s box and the point in its middle, in the model’s pixels', () => {
    const { input_boxes, input_points, input_labels } = prompt([0.25, 0.5, 0.5, 0.25]);
    expect([...(input_boxes.data as Float32Array)]).toEqual([256, 512, 768, 768]);
    expect([...(input_points.data as Float32Array)]).toEqual([512, 640]);
    expect([...(input_labels.data as BigInt64Array)]).toEqual([1n]);
    expect([input_boxes.dims, input_points.dims, input_labels.dims]).toEqual([
      [1, 1, 4],
      [1, 1, 1, 2],
      [1, 1, 1],
    ]);
  });
});

describe('the mask of several proposals', () => {
  it('is the one the model is surest of, inside where its value is above zero', () => {
    const data = Float32Array.from([9, 9, 9, 9, -1, 0.1, 0, 3, 9, 9, 9, 9]);
    const scores = Float32Array.from([0.2, 0.75, 0.5]);
    expect(bestMask(scores, { data, dims: [1, 1, 3, 2, 2] })).toEqual({
      width: 2,
      height: 2,
      confidence: 0.75,
      inside: Uint8Array.from([0, 1, 0, 1]),
    });
  });
});

describe('the models', () => {
  it('are loaded only with the telemetry of ONNX Runtime switched off', async () => {
    vi.stubEnv('ORT_DISABLE_TELEMETRY', undefined);
    await expect(loadModels('no-such-folder', 1)).rejects.toThrow('would send telemetry');
    vi.unstubAllEnvs();
    expect(() => checkedQuiet({ ORT_DISABLE_TELEMETRY: '0' })).toThrow('would send telemetry');
    expect(() => checkedQuiet({ ORT_DISABLE_TELEMETRY: '1' })).not.toThrow();
  });
});

describe('the model files of the image', () => {
  const bytes = new TextEncoder().encode('a model');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const pinned = [{ file: 'a.onnx', url: 'https://example.test/a.onnx', sha256 }];
  let folder = '';
  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'model-files-'));
  });
  afterEach(() => rm(folder, { recursive: true }));

  it('are each pinned to a commit and a checksum, under a name of their own', () => {
    for (const { url, sha256: sum } of PINNED) {
      expect(url).toMatch(/^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\//);
      expect(sum).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(PINNED.map(({ file }) => file)).size).toBe(PINNED.length);
  });

  it('are fetched once, and again only when a file on disk is another', async () => {
    const get = vi.fn(async () => bytes);
    expect(await fetchModels(folder, { pinned, get })).toEqual(['a.onnx']);
    expect(await fetchModels(folder, { pinned, get })).toEqual([]);
    await writeFile(path.join(folder, 'a.onnx'), 'cut off');
    expect(await fetchModels(folder, { pinned, get })).toEqual(['a.onnx']);
    expect(await readFile(path.join(folder, 'a.onnx'), 'utf8')).toBe('a model');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('are refused, and not kept, when their checksum is another', async () => {
    const get = async () => new TextEncoder().encode('another model');
    await expect(fetchModels(folder, { pinned, get })).rejects.toThrow('a.onnx: SHA-256');
    expect(await readdir(folder)).toEqual([]);
  });
});
