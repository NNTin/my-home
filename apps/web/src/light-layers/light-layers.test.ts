import { describe, expect, it } from 'vitest';
import { lightLayers } from './light-layers';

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
});
