import { describe, expect, it } from 'vitest';
import { shown, type LightState } from './what-if';

const sun: LightState = { point: false, visible: true, castShadow: true, intensity: 3 };
const lamp = (intensity: number, castShadow = false): LightState => ({
  point: true,
  visible: true,
  castShadow,
  intensity,
});
const lights = [sun, lamp(0), lamp(5, true), lamp(2), lamp(5)];
const visible = (states: LightState[]) => states.map((state) => state.visible);

describe('what a what-if shows of the lights', () => {
  it('leaves every light as it is without a what-if', () => {
    expect(shown(lights, undefined)).toEqual(lights);
    expect(shown(lights, 'ratio-1')).toEqual(lights);
    expect(shown(lights, 'fxaa-off')).toEqual(lights);
    expect(shown(lights, 'environment-off')).toEqual(lights);
  });

  it('takes the shadow of every light, the sun too, and hides none', () => {
    const states = shown(lights, 'shadows-off');
    expect(states.map((state) => state.castShadow)).toEqual([false, false, false, false, false]);
    expect(visible(states)).toEqual([true, true, true, true, true]);
  });

  it('keeps the two brightest lamps, the earlier one of two alike, and the sun', () => {
    expect(visible(shown(lights, 'lamps-2'))).toEqual([true, false, true, false, true]);
  });

  it('hides every lamp, the unlit ones of the pool too, and keeps the sun', () => {
    const states = shown(lights, 'lamps-0');
    expect(visible(states)).toEqual([true, false, false, false, false]);
    expect(states[0]?.castShadow).toBe(true);
  });

  it('never shows a lamp that was hidden', () => {
    const hidden = [{ ...lamp(9), visible: false }, lamp(1), lamp(2), lamp(3)];
    expect(visible(shown(hidden, 'lamps-2'))).toEqual([false, false, true, true]);
  });

  it('changes no state it was given', () => {
    const before = structuredClone(lights);
    shown(lights, 'lamps-0');
    shown(lights, 'shadows-off');
    expect(lights).toEqual(before);
  });
});
