import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { all, rest } from 'virtual:sakuga-toggle-frames';
import { beginLoading, resetLoadingForTests, stopLoading } from '../loading/loading';
import { provideToggleFrames } from './toggle';

class FakeToggle extends HTMLElement {
  static frames: { rest: string; all: string } | null = null;
  static warm = vi.fn();
}

describe('the frames of the toggle', () => {
  beforeEach(() => {
    FakeToggle.frames = null;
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
});
