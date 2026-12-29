import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { layerShare, useLightLayers } from './bakedFrame';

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

  it('shares a kept layer fully and a dropped one not at all', () => {
    const layers = { ambient: false, lamps: false, sky: true };
    expect(layerShare(layers, 'sky')).toBe(1);
    expect(layerShare(layers, 'lamps')).toBe(0);
  });
});
