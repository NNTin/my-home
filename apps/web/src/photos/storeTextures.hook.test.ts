import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetStoreTextures, storeServes } from '../finishes/storeTextures';
import { fakeApi } from '../test/fakeApi';
import { testGeneratedImage } from '../test/fixtures';
import { useGeneratedImages } from './useGeneratedImages';

const TEXTURE = 'ai-00000000-0000-4000-8000-000000000001';
const texture = testGeneratedImage({ id: TEXTURE, kind: 'texture', sources: [] });

afterEach(() => {
  forgetStoreTextures();
  vi.unstubAllGlobals();
});

describe('the store textures the home’s list of generated images names', () => {
  it('a list that fails leaves no texture waiting, and a later list serves it', async () => {
    const { fetch } = fakeApi({ generated: [texture] });
    const answer = fetch.getMockImplementation();
    let fails = true;
    fetch.mockImplementation((input: string, init?: RequestInit) =>
      fails && input.includes('/generated-images')
        ? Promise.reject(new Error('offline'))
        : (answer?.(input, init) ?? Promise.reject(new Error('no fake'))),
    );
    const waiting = storeServes(TEXTURE);
    const { result } = renderHook(() => useGeneratedImages('mock-home', async () => undefined));
    await expect(waiting).resolves.toBe(false);
    await waitFor(() => expect(result.current.error).toBeDefined());
    fails = false;
    await result.current.reload();
    expect(storeServes(TEXTURE)).toBe(true);
  });

  it('serves the textures of a list that loaded although the generation limit did not', async () => {
    const { fetch } = fakeApi({ generated: [texture] });
    const answer = fetch.getMockImplementation();
    fetch.mockImplementation((input: string, init?: RequestInit) =>
      input.includes('/image-generation/limit')
        ? Promise.reject(new Error('offline'))
        : (answer?.(input, init) ?? Promise.reject(new Error('no fake'))),
    );
    const waiting = storeServes(TEXTURE);
    const { result } = renderHook(() => useGeneratedImages('mock-home', async () => undefined));
    await expect(waiting).resolves.toBe(true);
    await waitFor(() => expect(result.current.error).toBeDefined());
    expect(storeServes(TEXTURE)).toBe(true);
  });

  it('forgets the textures of a home when another opens', async () => {
    fakeApi({ generated: [texture] });
    const { rerender } = renderHook(({ home }) => useGeneratedImages(home, async () => undefined), {
      initialProps: { home: 'mock-home' },
    });
    await waitFor(() => expect(storeServes(TEXTURE)).toBe(true));
    rerender({ home: 'other-home' });
    await waitFor(() => expect(storeServes(TEXTURE)).toBe(false));
  });
});
