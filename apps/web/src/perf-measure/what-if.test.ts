import { describe, expect, it } from 'vitest';
import { MOVING_SCALE } from '../scene/outputSwitches';
import { lightsAsked, scalesAsked } from './what-if';

describe('the light settings a what-if asks for', () => {
  it('asks for the settings of the graphics panel, one at a time', () => {
    expect(lightsAsked('shadows-off')).toEqual({ shadows: false });
    expect(lightsAsked('lamps-2')).toEqual({ lamps: 2 });
    expect(lightsAsked('lamps-0')).toEqual({ lamps: 0 });
    expect(lightsAsked('environment-off')).toEqual({ environmentLight: false });
    expect(lightsAsked('shadow-pcss-off')).toEqual({ contactHardening: false });
    expect(lightsAsked('lamps-baked')).toEqual({ lampLight: 'baked', shadowLamps: 0 });
  });

  it('asks for none without a what-if, or for one that is not about the lights', () => {
    expect(lightsAsked(undefined)).toBeUndefined();
    expect(lightsAsked('ratio-1')).toBeUndefined();
    expect(lightsAsked('fxaa-off')).toBeUndefined();
    expect(lightsAsked('scale-0.5')).toBeUndefined();
  });
});

describe('the render scales a what-if asks for', () => {
  it('draws every frame at half the scale, or the moving frames whole', () => {
    expect(scalesAsked('scale-0.5')).toEqual({ scale: 0.5, movingScale: 1 });
    expect(scalesAsked('moving-scale-1')).toEqual({ scale: 1, movingScale: 1 });
  });

  it('keeps the default, moving frames at 0.75, without a what-if or with another', () => {
    expect(MOVING_SCALE).toBe(0.75);
    expect(scalesAsked(undefined)).toEqual({ scale: 1, movingScale: MOVING_SCALE });
    expect(scalesAsked('ratio-1')).toEqual({ scale: 1, movingScale: MOVING_SCALE });
    expect(lightsAsked('moving-scale-1')).toBeUndefined();
  });
});
