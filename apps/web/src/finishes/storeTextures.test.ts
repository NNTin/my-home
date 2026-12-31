import { afterEach, describe, expect, it, vi } from 'vitest';
import { testGeneratedImage } from '../test/fixtures';
import {
  forgetStoreTextures,
  onStoreTextures,
  serveStoreTextures,
  storeServes,
  storeTexturesFailed,
} from './storeTextures';

const TEXTURE = 'ai-00000000-0000-4000-8000-000000000001';
const TRASHED = 'ai-00000000-0000-4000-8000-000000000002';
const CLEANUP = 'ai-00000000-0000-4000-8000-000000000003';
const GONE = 'ai-00000000-0000-4000-8000-000000000004';

afterEach(() => forgetStoreTextures());

describe('the textures the image store serves', () => {
  it('waits for the list of generated images, then says which textures it serves', async () => {
    const asked = storeServes(TEXTURE);
    expect(asked).toBeInstanceOf(Promise);
    serveStoreTextures([
      testGeneratedImage({ id: TEXTURE, kind: 'texture', sources: [] }),
      testGeneratedImage({
        id: TRASHED,
        kind: 'texture',
        sources: [],
        deletedAt: '2026-12-30T10:00:00.000Z',
      }),
      testGeneratedImage({ id: CLEANUP, kind: 'cleanup', sources: [] }),
    ]);
    await expect(asked).resolves.toBe(true);
    expect([TEXTURE, TRASHED, CLEANUP, GONE].map(storeServes)).toEqual([true, false, false, false]);
  });

  it('settles the waiting ones as not served when the list fails, and tells the textures when a list arrives', async () => {
    const lists = vi.fn();
    const off = onStoreTextures(lists);
    const asked = storeServes(TEXTURE);
    storeTexturesFailed();
    await expect(asked).resolves.toBe(false);
    serveStoreTextures([testGeneratedImage({ id: TEXTURE, kind: 'texture', sources: [] })]);
    expect(storeServes(TEXTURE)).toBe(true);
    expect(lists).toHaveBeenCalledTimes(2);
    off();
  });

  it('waits again once forgotten, keeping the requests that wait', async () => {
    const first = storeServes(TEXTURE);
    forgetStoreTextures();
    serveStoreTextures([testGeneratedImage({ id: TEXTURE, kind: 'texture', sources: [] })]);
    await expect(first).resolves.toBe(true);
    forgetStoreTextures();
    const second = storeServes(TEXTURE);
    expect(second).toBeInstanceOf(Promise);
    serveStoreTextures([]);
    await expect(second).resolves.toBe(false);
  });

  it('serves nothing when the store has no generated image, as on a fresh environment', async () => {
    const asked = storeServes(TEXTURE);
    serveStoreTextures([]);
    await expect(asked).resolves.toBe(false);
  });
});
