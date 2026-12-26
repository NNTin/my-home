import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { all, rest } from 'virtual:sakuga-toggle-frames';
import { beginLoading, resetLoadingForTests, stopLoading } from '../loading/loading';
import { decodedFrames, provideToggleFrames } from './toggle';

class FakeToggle extends HTMLElement {
  static frames: { rest: string; all: string } | null = null;
  static decode: unknown = null;
  static warm = vi.fn();
}

describe('the frames of the toggle', () => {
  beforeEach(() => {
    FakeToggle.frames = null;
    FakeToggle.decode = null;
    FakeToggle.warm.mockReset();
    vi.spyOn(customElements, 'get').mockImplementation((name) =>
      name === 'sakuga-toggle' ? FakeToggle : undefined,
    );
  });

  afterEach(() => {
    resetLoadingForTests();
    document.getElementById('boot')?.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('are not given while the loading screen is up, so none is fetched under it', () => {
    beginLoading('viewer');
    provideToggleFrames();
    expect(FakeToggle.frames).toBeNull();
    stopLoading();
    expect(FakeToggle.frames).toEqual({ rest, all });
  });

  it('are all fetched only in an idle moment after that', () => {
    const idle: (() => void)[] = [];
    vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run));
    provideToggleFrames();
    expect(FakeToggle.frames).toEqual({ rest, all });
    expect(FakeToggle.warm).not.toHaveBeenCalled();
    idle.forEach((run) => run());
    expect(FakeToggle.warm).toHaveBeenCalledTimes(1);
  });

  it('come with a decoder that fetches a file and decodes it off the main thread', async () => {
    const bitmap = { width: 2400, height: 1950 };
    const decode = vi.fn(async () => bitmap);
    vi.stubGlobal('createImageBitmap', decode);
    const blob = new Blob(['frames']);
    const fetched = vi.fn(async () => ({ ok: true, status: 200, blob: async () => blob }));
    vi.stubGlobal('fetch', fetched);
    provideToggleFrames();
    expect(FakeToggle.decode).toBe(decodedFrames);
    await expect(decodedFrames('/frames.webp')).resolves.toBe(bitmap);
    expect(fetched).toHaveBeenCalledWith('/frames.webp');
    expect(decode).toHaveBeenCalledWith(blob);
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 404 }));
    await expect(decodedFrames('/frames.webp')).rejects.toThrow('/frames.webp answered 404');
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('come without a decoder where the browser has no createImageBitmap: the toggle loads an <img>', () => {
    vi.stubGlobal('createImageBitmap', undefined);
    provideToggleFrames();
    expect(FakeToggle.decode).toBeNull();
    expect(FakeToggle.frames).toEqual({ rest, all });
  });
});
