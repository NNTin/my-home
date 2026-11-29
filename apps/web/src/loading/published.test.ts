import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publishedStates } from '../published/states';
import {
  beginLoading,
  GIVE_UP_MS,
  loadingProgress,
  resetLoadingForTests,
  stopLoading,
} from './loading';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: true })),
  );
  document.body.innerHTML =
    '<div id="root"></div><div id="boot" class="boot"><sakuga-progress></sakuga-progress></div>';
  document.documentElement.removeAttribute('data-app-boot');
});

afterEach(() => {
  resetLoadingForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the loading screen publishes', () => {
  it('loading while it is shown, and gone once it is removed', () => {
    beginLoading('page');
    expect(publishedStates().boot).toBe('loading');
    loadingProgress('page');
    expect(document.getElementById('boot')).toBeNull();
    expect(publishedStates().boot).toBe('gone');
  });

  it('gone when the load fails', () => {
    beginLoading('viewer');
    stopLoading('viewer');
    expect(publishedStates().boot).toBe('gone');
  });

  it('gone when it gives up on a step that never comes', () => {
    beginLoading('viewer');
    vi.advanceTimersByTime(GIVE_UP_MS);
    expect(document.getElementById('boot')).toBeNull();
    expect(publishedStates().boot).toBe('gone');
  });

  it('gone when the page stops a screen it never began', () => {
    stopLoading();
    expect(publishedStates().boot).toBe('gone');
  });
});
