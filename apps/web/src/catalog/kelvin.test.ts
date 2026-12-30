import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { blackBody, LAMP_ADAPTATION, luminance, planckianChromaticity, seenLamp } from './kelvin';

const channels = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

describe('the colour of a black body', () => {
  it('lies on the Planckian locus: 6500 K next to D65', () => {
    const [x, y] = planckianChromaticity(6500);
    expect(x).toBeCloseTo(0.3135, 3);
    expect(y).toBeCloseTo(0.3236, 3);
  });

  it('draws a warm lamp orange, a cool one nearly white, each with its red full', () => {
    expect(blackBody(2700)).toBe('#ffad59');
    expect(blackBody(3500)).toBe('#ffc78b');
    expect(blackBody(5000)).toBe('#ffe6d0');
    expect(Math.min(...channels(blackBody(6500)))).toBeGreaterThanOrEqual(0xf5);
  });

  it('gets bluer and brighter as it gets hotter, up to 6500 K', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1700, max: 6400 }),
        fc.integer({ min: 1, max: 100 }),
        (kelvin, step) => {
          const cool = channels(blackBody(kelvin))[2] ?? 0;
          const cooler = channels(blackBody(kelvin + step))[2] ?? 0;
          expect(cooler).toBeGreaterThanOrEqual(cool);
          expect(luminance(blackBody(kelvin + step))).toBeGreaterThanOrEqual(
            luminance(blackBody(kelvin)) - 1e-9,
          );
        },
      ),
      propertyConfig(),
    );
  });

  it('gives the luminance of a colour in linear light: 1 for white, 0 for black', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1, 6);
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#808080')).toBeCloseTo(0.2158, 3);
  });
});

describe('a lamp as an eye adapted to the room sees it', () => {
  it('keeps 0.3 of its warmth, in mired from daylight', () => {
    expect(LAMP_ADAPTATION).toBe(0.7);
    expect(seenLamp(2700)).toBe(blackBody(1e6 / (1e6 / 6500 + 0.3 * (1e6 / 2700 - 1e6 / 6500))));
  });

  it('draws a warm lamp warm white, as a 4570 K black body, and leaves daylight as it is', () => {
    expect(seenLamp(2700)).toBe('#ffdfbf');
    expect(seenLamp(3500)).toBe('#ffe9d6');
    expect(seenLamp(5000)).toBe('#fff3f0');
    expect(seenLamp(6500)).toBe(blackBody(6500));
  });

  it('lies between the black body and daylight, and keeps the order of the lamps', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1700, max: 6400 }),
        fc.integer({ min: 1, max: 100 }),
        (kelvin, step) => {
          const [, green, blue] = channels(seenLamp(kelvin));
          const [, rawGreen, rawBlue] = channels(blackBody(kelvin));
          expect(blue).toBeGreaterThanOrEqual(rawBlue ?? 0);
          expect(green).toBeGreaterThanOrEqual(rawGreen ?? 0);
          expect(blue).toBeLessThanOrEqual(channels(blackBody(6500))[2] ?? 0);
          expect(channels(seenLamp(kelvin + step))[2]).toBeGreaterThanOrEqual(blue ?? 0);
        },
      ),
      propertyConfig(),
    );
  });
});
