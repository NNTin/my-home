import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BAKED_GAIN, layerGain, useLightLayers } from './bakedFrame';

describe('the baked layers a page keeps', () => {
  it('keeps every layer without ?light=, and never asks for more', () => {
    const invalidate = vi.fn();
    const { result } = renderHook(() => useLightLayers(invalidate, '?view=eye'));
    expect(result.current).toEqual({ ambient: true, lamps: true, sky: true });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('keeps only the layers ?light= names once its parser has loaded, and redraws', async () => {
    const invalidate = vi.fn();
    const { result } = renderHook(() => useLightLayers(invalidate, '?light=sky'));
    await waitFor(() =>
      expect(result.current).toEqual({ ambient: false, lamps: false, sky: true }),
    );
    expect(invalidate).toHaveBeenCalled();
  });

  it('gives a kept layer its calibrated gain and a dropped one none', () => {
    const layers = { ambient: false, lamps: false, sky: true };
    expect(layerGain(layers, 'sky')).toBe(BAKED_GAIN.sky);
    expect(layerGain(layers, 'lamps')).toBe(0);
  });

  it('keeps the gains of the calibration against S_GI and S_LAMPS', () => {
    expect(BAKED_GAIN).toEqual({ ambient: 0.24, lamps: 3.86, sky: 39.4 });
  });
});
