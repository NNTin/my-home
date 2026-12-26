import { afterEach, describe, expect, it, vi } from 'vitest';
import { publish } from '../published/states';
import { ON_TWOS, paceEffects, paceFor } from './pace';

function fakeCore() {
  const fx = { pace: -1 };
  vi.stubGlobal('SakugaFX', fx);
  return fx;
}

afterEach(() => {
  vi.unstubAllGlobals();
  publish('boot', undefined);
  publish('view', undefined);
});

describe('the pace of the effects', () => {
  it('is on twos while the page loads or the view moves, and every frame at rest', () => {
    expect(paceFor('loading', null)).toBe(ON_TWOS);
    expect(paceFor('gone', 'moving')).toBe(ON_TWOS);
    expect(paceFor('loading', 'settled')).toBe(ON_TWOS);
    expect(paceFor('gone', 'settled')).toBe(0);
    expect(paceFor(null, null)).toBe(ON_TWOS);
    expect(paceFor('gone', null)).toBe(0);
  });

  it('is set from what the page publishes when it starts', () => {
    publish('boot', 'loading');
    const fx = fakeCore();
    paceEffects();
    expect(fx.pace).toBe(ON_TWOS);
  });

  it('follows the loading screen and the view', async () => {
    const fx = fakeCore();
    paceEffects();
    expect(fx.pace).toBe(ON_TWOS);
    publish('boot', 'gone');
    await vi.waitFor(() => expect(fx.pace).toBe(0));
    publish('view', 'moving');
    await vi.waitFor(() => expect(fx.pace).toBe(ON_TWOS));
    publish('view', 'settled');
    await vi.waitFor(() => expect(fx.pace).toBe(0));
    publish('boot', 'loading');
    await vi.waitFor(() => expect(fx.pace).toBe(ON_TWOS));
  });

  it('does nothing without the HUD core', () => {
    expect(() => paceEffects()).not.toThrow();
  });
});
