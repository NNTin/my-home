import { describe, expect, it } from 'vitest';
import { targetSamples, usesFxaa } from './output';
import { pixelRatio } from './SceneCanvas';

describe('the anti-aliasing setting', () => {
  it('best: FXAA on fast frames, 4 samples on beautiful ones, as the tiers always had', () => {
    expect([targetSamples('fast', 'best'), usesFxaa('fast', 'best')]).toEqual([0, true]);
    expect([targetSamples('beautiful', 'best'), usesFxaa('beautiful', 'best')]).toEqual([4, false]);
  });

  it('fxaa: FXAA on every frame and no samples; off: neither', () => {
    for (const tier of ['fast', 'beautiful'] as const) {
      expect([targetSamples(tier, 'fxaa'), usesFxaa(tier, 'fxaa')]).toEqual([0, true]);
      expect([targetSamples(tier, 'off'), usesFxaa(tier, 'off')]).toEqual([0, false]);
    }
  });
});

describe('the resolution setting', () => {
  it('caps the pixel ratio, or follows the screen', () => {
    expect(pixelRatio('1')).toEqual([1, 1]);
    expect(pixelRatio('1.5')).toEqual([1, 1.5]);
    expect(pixelRatio('2')).toEqual([1, 2]);
    expect(pixelRatio('screen')).toEqual([1, Math.max(1, window.devicePixelRatio)]);
  });
});
