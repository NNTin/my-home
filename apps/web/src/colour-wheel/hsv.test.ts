import { describe, expect, it } from 'vitest';
import { hexToHsv, hsvToHex, parseHex, stepHsv } from './hsv';

describe('colours as hue, saturation and brightness', () => {
  it('reads #rgb and #rrggbb, with or without the hash, and nothing else', () => {
    expect(parseHex('#0F8')).toBe('#00ff88');
    expect(parseHex(' 06f6ad ')).toBe('#06f6ad');
    expect(parseHex('#06f6a')).toBeUndefined();
    expect(parseHex('green')).toBeUndefined();
  });

  it('turns every colour into hue, saturation and brightness and back', () => {
    for (const hex of ['#000000', '#ffffff', '#ff0000', '#06f6ad', '#7a5cff', '#c9a04a', '#123456'])
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    expect(hexToHsv('#00ff00')).toEqual({ h: 120, s: 1, v: 1 });
    expect(hsvToHex({ h: 240, s: 1, v: 1 })).toBe('#0000ff');
    expect(hsvToHex({ h: 360 + 60, s: 2, v: -1 })).toBe('#000000');
  });

  it('steps the hue round the ring and the square along its axes with the keys', () => {
    const at = { h: 359, s: 0.5, v: 0.5 };
    expect(stepHsv(at, 'ArrowRight', false, 'hue')?.h).toBe(0);
    expect(stepHsv(at, 'ArrowLeft', true, 'hue')?.h).toBe(349);
    expect(stepHsv(at, 'Home', false, 'hue')?.h).toBe(0);
    expect(stepHsv(at, 'ArrowRight', false, 'area')).toEqual({ h: 359, s: 0.51, v: 0.5 });
    expect(stepHsv(at, 'ArrowUp', true, 'area')).toEqual({ h: 359, s: 0.5, v: 0.6 });
    expect(stepHsv({ ...at, v: 1 }, 'ArrowUp', false, 'area')?.v).toBe(1);
    expect(stepHsv(at, 'Enter', false, 'area')).toBeUndefined();
  });
});
