import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  afterEffects,
  afterLoading,
  beginLoading,
  ENDED_BY_MS,
  GIVE_UP_MS,
  HOLD_MS,
  LEAVE_MS,
  loadingProgress,
  PLANS,
  resetLoadingForTests,
  stopLoading,
} from './loading';

class FakeProgress extends HTMLElement {
  values: number[] = [];
  resets = 0;
  set(n: number) {
    this.values.push(n);
  }
  reset() {
    this.resets += 1;
  }
}

const BOOT =
  '<div class="boot-card"><sakuga-progress label="Loading my-home"></sakuga-progress></div>';
const boot = () => document.getElementById('boot');
const bar = () => boot()?.querySelector('sakuga-progress') as FakeProgress;
const last = () => bar().values.at(-1);
const reduceMotion = (on: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: on })),
  );

beforeAll(() => customElements.define('sakuga-progress', FakeProgress));

beforeEach(() => {
  vi.useFakeTimers();
  reduceMotion(false);
  document.body.innerHTML = `<div id="root"></div><div id="boot" class="boot">${BOOT}</div>`;
});

afterEach(() => {
  resetLoadingForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const finishViewer = () => {
  for (const step of ['homes', 'home', 'views', 'scene'] as const) loadingProgress(step);
};
const published = () => document.documentElement.getAttribute('data-app-boot');

describe('the loading screen', () => {
  it('plans add up to the whole bar', () => {
    for (const plan of Object.values(PLANS))
      expect(Object.values(plan).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it('starts with the main chunk loaded and moves only with real steps', () => {
    beginLoading('viewer');
    expect(last()).toBeCloseTo(PLANS.viewer.app);
    loadingProgress('homes');
    loadingProgress('home');
    expect(last()).toBeCloseTo(PLANS.viewer.app + PLANS.viewer.homes + PLANS.viewer.home);
    vi.advanceTimersByTime(10_000);
    expect(last()).toBeCloseTo(PLANS.viewer.app + PLANS.viewer.homes + PLANS.viewer.home);
  });

  it('moves once for a step, however often it comes', () => {
    beginLoading('viewer');
    loadingProgress('home');
    loadingProgress('home');
    expect(bar().values).toEqual([PLANS.viewer.app, PLANS.viewer.app + PLANS.viewer.home]);
  });

  it('ignores a step the current plan does not have', () => {
    beginLoading('page');
    loadingProgress('scene');
    expect(bar().values).toEqual([PLANS.page.app]);
  });

  it('is full once the first frame is drawn, and waits for no texture', () => {
    beginLoading('viewer');
    for (const step of ['homes', 'home', 'views'] as const) loadingProgress(step);
    expect(last()).toBeLessThan(1);
    expect(boot()!.hasAttribute('data-backdrop')).toBe(false);
    loadingProgress('scene');
    expect(last()).toBe(1);
    expect(boot()!.getAttribute('data-backdrop')).toBe('off');
    expect(boot()).not.toBeNull();
  });

  it('publishes ending from the moment it is full until it has gone', () => {
    beginLoading('viewer');
    expect(published()).toBe('loading');
    loadingProgress('views');
    expect(published()).toBe('loading');
    finishViewer();
    expect(published()).toBe('ending');
    bar().dispatchEvent(new CustomEvent('sakuga:done'));
    vi.advanceTimersByTime(HOLD_MS + LEAVE_MS - 1);
    expect(published()).toBe('ending');
    vi.advanceTimersByTime(1);
    expect(boot()).toBeNull();
    expect(published()).toBe('gone');
  });

  it('fills, plays its end, then shrinks away', () => {
    beginLoading('viewer');
    finishViewer();
    expect(last()).toBe(1);
    vi.advanceTimersByTime(HOLD_MS + LEAVE_MS);
    expect(boot()).not.toBeNull();
    bar().dispatchEvent(new CustomEvent('sakuga:done'));
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(boot()!.hasAttribute('data-leaving')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(boot()!.hasAttribute('data-leaving')).toBe(true);
    vi.advanceTimersByTime(LEAVE_MS);
    expect(boot()).toBeNull();
  });

  it('with reduced motion still fills, and goes as soon as it is full', () => {
    reduceMotion(true);
    beginLoading('page');
    loadingProgress('page');
    expect(last()).toBe(1);
    bar().dispatchEvent(new CustomEvent('sakuga:done'));
    expect(boot()).toBeNull();
  });

  it('goes at once, unfilled, when the load fails', () => {
    beginLoading('viewer');
    loadingProgress('homes');
    stopLoading();
    expect(boot()).toBeNull();
  });

  it('stopping one plan leaves the load of another alone', () => {
    beginLoading('viewer');
    beginLoading('page');
    stopLoading('viewer');
    expect(boot()).not.toBeNull();
    stopLoading('page');
    expect(boot()).toBeNull();
  });

  it('is made again for a later load, and starts from nothing', () => {
    beginLoading('page');
    stopLoading();
    beginLoading('viewer');
    expect(boot()).not.toBeNull();
    expect(bar().resets).toBe(1);
    expect(bar().values).toEqual([PLANS.viewer.app]);
  });

  it('a second begin of the same plan while loading changes nothing', () => {
    beginLoading('viewer');
    loadingProgress('home');
    beginLoading('viewer');
    expect(bar().resets).toBe(1);
    expect(last()).toBeCloseTo(PLANS.viewer.app + PLANS.viewer.home);
  });

  it("holds on Sakuga's clock when the core is there, so the card waits for its ドン!", () => {
    const later = vi.fn();
    vi.stubGlobal('SakugaFX', { later });
    const run = vi.fn();
    const cancel = afterEffects(HOLD_MS, run);
    expect(later).toHaveBeenCalledWith(HOLD_MS, expect.any(Function));
    vi.advanceTimersByTime(HOLD_MS);
    expect(run).not.toHaveBeenCalled();
    later.mock.calls[0]![1]();
    expect(run).toHaveBeenCalledOnce();
    cancel();
    later.mock.calls[0]![1]();
    expect(run).toHaveBeenCalledOnce();
  });

  it('leaves no wait behind once a load that ended is reset', () => {
    beginLoading('page');
    loadingProgress('page');
    bar().dispatchEvent(new Event('sakuga:done'));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    resetLoadingForTests();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('goes once loaded even when its own clock stands still, as on a page whose frames come seconds apart', () => {
    const later = vi.fn();
    vi.stubGlobal('SakugaFX', { later });
    beginLoading('viewer');
    finishViewer();
    vi.advanceTimersByTime(ENDED_BY_MS - 1);
    expect(boot()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(boot()).toBeNull();
    expect(published()).toBe('gone');
  });

  it('gets out of the way when a step never comes', () => {
    beginLoading('viewer');
    vi.advanceTimersByTime(GIVE_UP_MS);
    expect(boot()).toBeNull();
  });
});

describe('what waits for the loading screen', () => {
  it('runs at once when no screen is up', () => {
    document.body.innerHTML = '';
    const run = vi.fn();
    afterLoading(run);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('waits while the page still holds the screen it came with, before the app has begun', () => {
    const run = vi.fn();
    afterLoading(run);
    expect(run).not.toHaveBeenCalled();
    stopLoading();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs once, when the screen has gone after a load', () => {
    const run = vi.fn();
    beginLoading('viewer');
    afterLoading(run);
    finishViewer();
    vi.advanceTimersByTime(ENDED_BY_MS - 1);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(boot()).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
    beginLoading('page');
    stopLoading();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs when a failure takes the screen away, and never once it is cancelled', () => {
    const run = vi.fn();
    const cancelled = vi.fn();
    beginLoading('viewer');
    afterLoading(run);
    afterLoading(cancelled)();
    stopLoading();
    expect(run).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });
});
