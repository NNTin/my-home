import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { publish } from '../published/states';
import { LOADING, ON_TWOS, paceEffects, paceFor } from './pace';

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
  it('is four drawings a second under the loading screen, on twos while the view moves, every frame at rest', () => {
    expect(paceFor('loading', null)).toBe(LOADING);
    expect(paceFor('loading', 'moving')).toBe(LOADING);
    expect(paceFor('loading', 'settled')).toBe(LOADING);
    expect(paceFor(null, null)).toBe(LOADING);
    expect(paceFor('gone', 'moving')).toBe(ON_TWOS);
    expect(paceFor('gone', 'settled')).toBe(0);
    expect(paceFor('gone', null)).toBe(0);
  });

  it('starts the page at the loading pace, before the main chunk runs', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    expect(Number(/data-sk-pace="([^"]+)"/.exec(html)?.[1])).toBe(LOADING);
  });

  it('is set from what the page publishes when it starts', () => {
    publish('boot', 'loading');
    const fx = fakeCore();
    paceEffects();
    expect(fx.pace).toBe(LOADING);
  });

  it('follows the loading screen and the view', async () => {
    const fx = fakeCore();
    paceEffects();
    expect(fx.pace).toBe(LOADING);
    publish('boot', 'gone');
    await vi.waitFor(() => expect(fx.pace).toBe(0));
    publish('view', 'moving');
    await vi.waitFor(() => expect(fx.pace).toBe(ON_TWOS));
    publish('view', 'settled');
    await vi.waitFor(() => expect(fx.pace).toBe(0));
    publish('boot', 'loading');
    await vi.waitFor(() => expect(fx.pace).toBe(LOADING));
  });

  it('does nothing without the HUD core', () => {
    expect(() => paceEffects()).not.toThrow();
  });
});
