import { describe, expect, it } from 'vitest';
import { layerShare, lightLayers } from './lightLayers';

describe('lightLayers', () => {
  it('keeps every layer without the parameter', () => {
    expect(lightLayers('?view=eye')).toEqual({ ambient: true, lamps: true, sky: true });
  });

  it('keeps only the layers named', () => {
    expect(lightLayers('?light=lamps,sky')).toEqual({ ambient: false, lamps: true, sky: true });
    expect(lightLayers('?light=ambient')).toEqual({ ambient: true, lamps: false, sky: false });
  });

  it('drops every layer for none', () => {
    expect(lightLayers('?light=none')).toEqual({ ambient: false, lamps: false, sky: false });
  });

  it('shares a kept layer fully and a dropped one not at all', () => {
    const layers = lightLayers('?light=sky');
    expect(layerShare(layers, 'sky')).toBe(1);
    expect(layerShare(layers, 'lamps')).toBe(0);
  });
});
