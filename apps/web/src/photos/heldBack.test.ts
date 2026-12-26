import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginLoading, resetLoadingForTests, stopLoading } from '../loading/loading';
import { fakeApi } from '../test/fakeApi';
import { useGeneratedImages } from './useGeneratedImages';
import { usePhotos } from './usePhotos';

const FIRST_VIEW = ['/api/homes/mock-home/photos', '/api/homes/mock-home/photo-requests'];
const HELD = [
  '/api/homes/mock-home/trash',
  '/api/homes/mock-home/generated-images',
  '/api/image-generation/limit',
];

function mounted() {
  const { fetch } = fakeApi();
  const hooks = renderHook(() => {
    const photos = usePhotos('mock-home');
    return { photos, generated: useGeneratedImages('mock-home', photos.reload) };
  });
  const asked = () => fetch.mock.calls.map(([url]) => String(url).split('?')[0]);
  return { ...hooks, asked };
}

describe('what the first view does not need', () => {
  afterEach(() => {
    resetLoadingForTests();
    document.getElementById('boot')?.remove();
    vi.unstubAllGlobals();
  });

  it('waits for the loading screen to go: the trash, the generated images and their limit', async () => {
    beginLoading('viewer');
    const { result, asked } = mounted();
    await waitFor(() => expect(asked()).toEqual(expect.arrayContaining(FIRST_VIEW)));
    await waitFor(() => expect(result.current.photos.error).toBeUndefined());
    expect(asked().filter((url) => HELD.includes(url ?? ''))).toEqual([]);
    expect(result.current.photos.trash).toBeUndefined();

    stopLoading();
    await waitFor(() => expect(asked()).toEqual(expect.arrayContaining(HELD)));
    await waitFor(() => expect(result.current.photos.trash).toBeDefined());
    await waitFor(() => expect(result.current.generated.limit).toBeDefined());
  });

  it('is asked for at once when no loading screen is up', async () => {
    const { result, asked } = mounted();
    await waitFor(() => expect(asked()).toEqual(expect.arrayContaining([...FIRST_VIEW, ...HELD])));
    await waitFor(() => expect(result.current.photos.trash).toBeDefined());
  });
});
