import { describe, expect, it } from 'vitest';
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
    expect(lightsAsked('scale-0.75')).toBeUndefined();
  });
});

describe('the render scales a what-if asks for', () => {
  it('scales every frame, or only the moving ones', () => {
    expect(scalesAsked('scale-0.75')).toEqual({ scale: 0.75, movingScale: 1 });
    expect(scalesAsked('scale-0.5')).toEqual({ scale: 0.5, movingScale: 1 });
    expect(scalesAsked('moving-scale-0.75')).toEqual({ scale: 1, movingScale: 0.75 });
  });

  it('draws whole without a what-if, or with one that is not about the scale', () => {
    expect(scalesAsked(undefined)).toEqual({ scale: 1, movingScale: 1 });
    expect(scalesAsked('ratio-1')).toEqual({ scale: 1, movingScale: 1 });
    expect(lightsAsked('moving-scale-0.75')).toBeUndefined();
  });
});
