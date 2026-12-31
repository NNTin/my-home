import * as fc from 'fast-check';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { WHITE_BALANCE_KELVIN } from '@my-home/shared';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import {
  CONTRAST_AMOUNT,
  gradingDefines,
  GRADING_PARS,
  MID_GREY_GAIN,
  NEUTRAL_TOE,
  sameDefines,
  toneMappingExposure,
  UNGRADED,
  whiteBalanceMatrix,
  type Grading,
} from './grading';

type Rgb = readonly [number, number, number];
type Columns = readonly [Rgb, Rgb, Rgb];

const times = (m: Columns, c: Rgb): Rgb => [
  m[0][0] * c[0] + m[1][0] * c[1] + m[2][0] * c[2],
  m[0][1] * c[0] + m[1][1] * c[1] + m[2][1] * c[2],
  m[0][2] * c[0] + m[1][2] * c[1] + m[2][2] * c[2],
];
const each = (c: Rgb, f: (v: number) => number): Rgb => [f(c[0]), f(c[1]), f(c[2])];
const clamped = (c: Rgb) => each(c, (v) => Math.min(1, Math.max(0, v)));
const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

const THREE_TOE = 0.04;
const toeOffset = (x: number, toe: number) => (x < 2 * toe ? x - (x * x) / (4 * toe) : toe);

function neutralMapped(c: Rgb, toe = NEUTRAL_TOE): Rgb {
  const x = Math.min(...c);
  const offset = toeOffset(x, toe);
  const shifted = each(c, (v) => v - offset);
  const peak = Math.max(...shifted);
  if (peak < 0.76) return shifted;
  const newPeak = 1 - (0.24 * 0.24) / (peak + 0.24 - 0.76);
  const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
  return each(shifted, (v) => ((v * newPeak) / peak) * (1 - g) + newPeak * g);
}

const ACES_IN: Columns = [
  [0.59719, 0.076, 0.0284],
  [0.35458, 0.90834, 0.13383],
  [0.04823, 0.01566, 0.83777],
];
const ACES_OUT: Columns = [
  [1.60475, -0.10208, -0.00327],
  [-0.53108, 1.10813, -0.07276],
  [-0.07367, -0.00605, 1.07602],
];
const acesMapped = (c: Rgb): Rgb => {
  const fitted = each(
    times(
      ACES_IN,
      each(c, (v) => v / 0.6),
    ),
    (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081),
  );
  return clamped(times(ACES_OUT, fitted));
};

const TO_2020: Columns = [
  [0.6274, 0.0691, 0.0164],
  [0.3293, 0.9195, 0.088],
  [0.0433, 0.0113, 0.8956],
];
const FROM_2020: Columns = [
  [1.6605, -0.1246, -0.0182],
  [-0.5876, 1.1329, -0.1006],
  [-0.0728, -0.0083, 1.1187],
];
const INSET: Columns = [
  [0.856627153315983, 0.137318972929847, 0.11189821299995],
  [0.0951212405381588, 0.761241990602591, 0.0767994186031903],
  [0.0482516061458583, 0.101439036467562, 0.811302368396859],
];
const OUTSET: Columns = [
  [1.1271005818144368, -0.1413297634984383, -0.14132976349843826],
  [-0.11060664309660323, 1.157823702216272, -0.11060664309660294],
  [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405],
];
const sigmoid = (x: number) =>
  15.5 * x ** 6 -
  40.14 * x ** 5 +
  31.96 * x ** 4 -
  6.868 * x ** 3 +
  0.4298 * x ** 2 +
  0.1191 * x -
  0.00232;
const agxMapped = (c: Rgb): Rgb => {
  const logged = each(times(INSET, times(TO_2020, c)), (v) =>
    sigmoid(
      Math.min(1, Math.max(0, (Math.log2(Math.max(v, 1e-10)) + 12.47393) / (4.026069 + 12.47393))),
    ),
  );
  return clamped(
    times(
      FROM_2020,
      each(times(OUTSET, logged), (v) => Math.max(0, v) ** 2.2),
    ),
  );
};

const MAPPED = { neutral: neutralMapped, agx: agxMapped, aces: acesMapped };

const graded = (change: Partial<Grading>): Grading => ({ ...UNGRADED, ...change });
const whiteOf = (kelvin: number) => new Vector3(1, 1, 1).applyMatrix3(whiteBalanceMatrix(kelvin));
const kelvin = fc.integer({ min: WHITE_BALANCE_KELVIN.min, max: WHITE_BALANCE_KELVIN.max });

describe('the grading of the output pass', () => {
  it('draws without grading as the pass did before it: Neutral, the rig exposure, no extra step', () => {
    expect(gradingDefines(UNGRADED)).toEqual({
      TONE_MAPPER: 0,
      WHITE_BALANCE: 0,
      CONTRAST: 0,
      DITHER: 0,
    });
    expect(toneMappingExposure(1.3, UNGRADED)).toBe(1.3);
    expect(whiteBalanceMatrix(WHITE_BALANCE_KELVIN.neutral).elements).toEqual([
      1, 0, 0, 0, 1, 0, 0, 0, 1,
    ]);
  });

  it('needs another program for the tone mapper and for a step switched on or off, never for a value', () => {
    const base = gradingDefines(UNGRADED);
    const changes: Partial<Grading>[] = [
      { toneMapping: 'agx' },
      { toneMapping: 'aces' },
      { whiteBalance: 7000 },
      { contrast: 'low' },
      { dither: true },
    ];
    for (const change of changes)
      expect(sameDefines(gradingDefines(graded(change)), base)).toBe(false);
    const values: [Partial<Grading>, Partial<Grading>][] = [
      [{ exposure: -2 }, { exposure: 1.5 }],
      [{ whiteBalance: 5000 }, { whiteBalance: 9000 }],
      [{ contrast: 'low' }, { contrast: 'high' }],
    ];
    for (const [a, b] of values)
      expect(sameDefines(gradingDefines(graded(a)), gradingDefines(graded(b)))).toBe(true);
  });

  it('takes the exposure as stops on the rig exposure', () => {
    expect(toneMappingExposure(0.8, graded({ exposure: 1 }))).toBeCloseTo(1.6, 12);
    expect(toneMappingExposure(0.8, graded({ exposure: -2 }))).toBeCloseTo(0.2, 12);
    expect(toneMappingExposure(0.8, graded({ exposure: 0.5 }))).toBeCloseTo(0.8 * Math.SQRT2, 12);
  });

  it('draws 18 % grey with every tone mapper as Neutral draws it', () => {
    const grey: Rgb = [0.18, 0.18, 0.18];
    const shown = luma(neutralMapped(grey));
    for (const mapper of ['agx', 'aces'] as const) {
      const gain = MID_GREY_GAIN[mapper];
      expect(luma(MAPPED[mapper](each(grey, (v) => v * gain)))).toBeCloseTo(shown, 4);
    }
  });

  it('keeps the contrast curve gentle', () => {
    expect(CONTRAST_AMOUNT.off).toBe(0);
    expect(CONTRAST_AMOUNT.low).toBeLessThan(CONTRAST_AMOUNT.medium);
    expect(CONTRAST_AMOUNT.medium).toBeLessThan(CONTRAST_AMOUNT.high);
    expect(CONTRAST_AMOUNT.high).toBeLessThanOrEqual(0.3);
  });

  it('balances white as a camera does: a higher kelvin draws it warmer, the same brightness', async () => {
    await fc.assert(
      fc.property(kelvin, kelvin, (a, b) => {
        const [low, high] = a < b ? [whiteOf(a), whiteOf(b)] : [whiteOf(b), whiteOf(a)];
        expect(luma([low.x, low.y, low.z])).toBeCloseTo(1, 9);
        if (a === b) return;
        expect(high.x / high.z).toBeGreaterThan(low.x / low.z);
      }),
      propertyConfig(),
    );
    const warm = whiteOf(8000);
    const cool = whiteOf(5000);
    expect(warm.x).toBeGreaterThan(warm.y);
    expect(warm.y).toBeGreaterThan(warm.z);
    expect(cool.z).toBeGreaterThan(cool.y);
    expect(cool.y).toBeGreaterThan(cool.x);
  });
});

const grey = (x: number): Rgb => [x, x, x];
const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const shown = (x: number, toe: number) => {
  const encoded = toSrgb(Math.min(1, Math.max(0, neutralMapped(grey(x), toe)[0])));
  const curved =
    encoded + (encoded * encoded * (3 - 2 * encoded) - encoded) * CONTRAST_AMOUNT.medium;
  return toLinear(Math.round(Math.min(1, curved) * 255) / 255);
};

interface DuskFrame {
  stops: number;
  spread: number;
  doorway: number;
}

function checkedLight({ stops, spread, doorway }: DuskFrame, gain: number, toe: number): number {
  let [light, weight] = [0, 0];
  for (let z = -4; z <= 4; z += 0.1) {
    const w = Math.exp((-z * z) / 2);
    light += w * shown(2 ** (stops + spread * z) * gain, toe);
    weight += w;
  }
  return (1 - doorway) * (light / weight) + doorway * shown(4, toe);
}

const stopsApart = (a: number, b: number) => Math.abs(Math.log2(a / b));

describe('the toe of the Neutral tone mapper', () => {
  it("is three's Neutral with a softer toe: black stays black, the curve is smooth, mid grey 0.03 brighter", () => {
    expect(toeOffset(0.05, THREE_TOE)).toBeCloseTo(0.05 - 6.25 * 0.05 * 0.05, 12);
    expect(NEUTRAL_TOE).toBeLessThan(THREE_TOE);
    expect(neutralMapped(grey(0))[0]).toBe(0);
    const joint = 2 * NEUTRAL_TOE;
    expect(neutralMapped(grey(joint - 1e-9))[0]).toBeCloseTo(
      neutralMapped(grey(joint + 1e-9))[0],
      8,
    );
    expect(luma(neutralMapped(grey(0.18)))).toBeCloseTo(0.18 - NEUTRAL_TOE, 12);
    expect(luma(neutralMapped(grey(0.18), THREE_TOE))).toBeCloseTo(0.14, 12);
    expect(GRADING_PARS).toContain(`const float toe = ${NEUTRAL_TOE};`);
    expect(GRADING_PARS).toContain('return neutralToneMapped(color);');
  });

  const patioDoorAtDusk = {
    before: { stops: -5.1, spread: 0.9, doorway: 0.005 } satisfies DuskFrame,
    after: { stops: -5.7, spread: 0.5, doorway: 0.006 } satisfies DuskFrame,
  };

  it('draws the dusk doorway step less steeply when the eye lifts a dark room', () => {
    const step = (gain: number, toe: number) =>
      stopsApart(
        checkedLight(patioDoorAtDusk.before, gain, toe),
        checkedLight(patioDoorAtDusk.after, gain, toe),
      );
    const [lifted, unlifted] = [step(2, THREE_TOE), step(1, THREE_TOE)];
    expect(lifted).toBeGreaterThan(unlifted * 1.2);
    expect(step(2, NEUTRAL_TOE)).toBeLessThan(lifted * 0.8);
    expect(step(2, NEUTRAL_TOE) / step(1, NEUTRAL_TOE)).toBeLessThan(lifted / unlifted);
  });

  it('keeps a bright room where it was: 18 % grey and up move by the toe alone', () => {
    for (const x of [0.18, 0.3, 0.5])
      expect(luma(neutralMapped(grey(x), THREE_TOE)) - luma(neutralMapped(grey(x)))).toBeCloseTo(
        NEUTRAL_TOE - THREE_TOE,
        12,
      );
  });
});
