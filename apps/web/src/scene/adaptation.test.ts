import { Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import { probeUniforms } from '../finishes/surface';
import { encodeLog } from './viewMeter';
import {
  ADAPT_HOLD,
  ADAPT_KEY,
  ADAPT_LIMIT,
  ADAPT_SETTLE_MS,
  ADAPT_STRENGTH,
  ADAPT_TIME_MS,
  ADAPT_VIEW,
  ADAPTATION_FRAGMENT,
  AdaptationClock,
  adaptationAsked,
  adaptationKey,
  readoutOf,
  adaptZero,
  adaptedStops,
  encodeStops,
  meanLuminance,
} from './adaptation';

const grey = (mean: number): [number, number, number] => {
  const dc = mean / 0.282095;
  return [dc, dc, dc];
};

describe('the eye room light the eye adapts to', () => {
  it('is the mean radiance of the probe, its DC term', () => {
    expect(meanLuminance(grey(0.3))).toBeCloseTo(0.3, 6);
  });

  it('leaves the exposure alone where no probe is shown', () => {
    expect(adaptedStops([], ADAPT_KEY)).toBe(0);
    expect(adaptedStops([{ dc: grey(0.01), weight: 0 }], ADAPT_KEY)).toBe(0);
  });

  it('makes up only part of a room that is darker or brighter than the key', () => {
    expect(adaptedStops([{ dc: grey(ADAPT_KEY / 2), weight: 1 }], ADAPT_KEY)).toBeCloseTo(
      ADAPT_STRENGTH,
      6,
    );
    expect(adaptedStops([{ dc: grey(ADAPT_KEY * 2), weight: 1 }], ADAPT_KEY)).toBeCloseTo(
      -ADAPT_STRENGTH,
      6,
    );
  });

  it('never moves the exposure more than its limit', () => {
    expect(adaptedStops([{ dc: grey(1e-5), weight: 1 }], ADAPT_KEY)).toBe(ADAPT_LIMIT);
    expect(adaptedStops([{ dc: grey(1e3), weight: 1 }], ADAPT_KEY)).toBe(-ADAPT_LIMIT);
  });

  it('blends two rooms at a door in stops, by the probe weights', () => {
    const dark = { dc: grey(ADAPT_KEY / 4), weight: 1 };
    const bright = { dc: grey(ADAPT_KEY), weight: 1 };
    expect(adaptedStops([dark, bright], ADAPT_KEY)).toBeCloseTo(ADAPT_STRENGTH, 6);
  });

  it('holds the room near a door outdoors, and fades out by the probe blend, a metre out', () => {
    const dark = grey(ADAPT_KEY / 2);
    const held = adaptedStops([{ dc: dark, weight: 1 / ADAPT_HOLD }], ADAPT_KEY);
    expect(held).toBeCloseTo(ADAPT_STRENGTH, 6);
    expect(adaptedStops([{ dc: dark, weight: 0.6 }], ADAPT_KEY)).toBeCloseTo(ADAPT_STRENGTH, 6);
    const fading = adaptedStops([{ dc: dark, weight: 0.5 / ADAPT_HOLD }], ADAPT_KEY);
    expect(fading).toBeCloseTo(ADAPT_STRENGTH / 2, 6);
    expect(adaptedStops([{ dc: dark, weight: 0 }], ADAPT_KEY)).toBe(0);
  });

  it('is the same inside a room as without the hold, where the weights add up to one or more', () => {
    const dark = { dc: grey(ADAPT_KEY / 4), weight: 1 };
    const next = { dc: grey(ADAPT_KEY), weight: 0.3 };
    const seen = (Math.log2(ADAPT_KEY / 4) + 0.3 * Math.log2(ADAPT_KEY)) / 1.3;
    const expected = ADAPT_STRENGTH * (Math.log2(ADAPT_KEY) - seen);
    expect(adaptedStops([dark, next], ADAPT_KEY)).toBeCloseTo(expected, 6);
  });

  it("blends the rooms with the view's own mean, by the view's share", () => {
    const rooms = adaptedStops([{ dc: grey(ADAPT_KEY / 2), weight: 1 }], ADAPT_KEY);
    const view = Math.log2(ADAPT_KEY / 4);
    const blended = adaptedStops([{ dc: grey(ADAPT_KEY / 2), weight: 1 }], ADAPT_KEY, { view });
    const seen = Math.log2(ADAPT_KEY / 2) * (1 - ADAPT_VIEW) + view * ADAPT_VIEW;
    expect(blended).toBeCloseTo(ADAPT_STRENGTH * (Math.log2(ADAPT_KEY) - seen), 9);
    expect(blended).toBeGreaterThan(rooms);
    expect(adaptedStops([{ dc: grey(ADAPT_KEY / 2), weight: 0 }], ADAPT_KEY, { view })).toBe(0);
  });

  it('lifts a view that darkens toward a dark door, though the rooms around get brighter', () => {
    const at = (room: number, view: number) =>
      adaptedStops([{ dc: grey(room), weight: 1 }], ADAPT_KEY, { view: Math.log2(view) });
    const inside = at(0.09, 0.08);
    const atDoor = at(0.12, 0.045);
    expect(atDoor).toBeLessThan(ADAPT_LIMIT);
    expect(atDoor).toBeGreaterThan(inside);
  });

  it('is computed the same way on the GPU', () => {
    expect(ADAPTATION_FRAGMENT).toContain('seen = mix(seen / total, viewStops(), VIEW)');
    expect(ADAPTATION_FRAGMENT).toContain('probeWeight.x * seenStops(probeSh0)');
    expect(ADAPTATION_FRAGMENT).toContain('min(total * HOLD, 1.0)');
    expect(ADAPTATION_FRAGMENT).toContain('texture(sh, DC)');
    expect(ADAPTATION_FRAGMENT).toContain(
      'bakeEyeWeight.x * bakedStops(bakeEyeRoom.x, bakeEyeAmbient.x)',
    );
  });

  it('stores the stops in [0, 1], so an 8-bit target holds them too', () => {
    expect(encodeStops(-ADAPT_LIMIT)).toBe(0);
    expect(encodeStops(0)).toBe(0.5);
    expect(encodeStops(ADAPT_LIMIT)).toBe(1);
  });

  it('stores no change exactly, in half float and in 8 bits, so a view without a probe keeps its pixels', () => {
    expect(adaptZero(true)).toBe(0.5);
    expect(adaptZero(false) * 255).toBe(128);
    expect(encodeStops(0, adaptZero(false)) * 255).toBe(128);
    expect(ADAPTATION_FRAGMENT).toContain('- adaptZero) * 2.0 * LIMIT');
  });

  it('is switched off by ?adapt=off only', () => {
    expect(adaptationAsked('')).toBe(true);
    expect(adaptationAsked('?adapt=on')).toBe(true);
    expect(adaptationAsked('?walk=first&adapt=off')).toBe(false);
  });
});

describe('the adaptation over time', () => {
  it('takes the target at once on the first frame', () => {
    const clock = new AdaptationClock();
    expect(clock.step(0, 'a')).toBe(1);
    expect(clock.pending).toBe(false);
  });

  it('follows a change while walking gently, by the time constant', () => {
    const clock = new AdaptationClock();
    clock.step(0, 'a');
    clock.step(1000, 'b', false, true);
    expect(clock.step(1000 + ADAPT_TIME_MS, 'b')).toBeCloseTo(1 - Math.exp(-1), 6);
    expect(clock.pending).toBe(true);
  });

  it('settles exactly on the target once its inputs have held for the settling time', () => {
    const clock = new AdaptationClock();
    clock.step(0, 'a');
    clock.step(100, 'b', false, true);
    clock.step(900, 'b');
    expect(clock.pending).toBe(true);
    expect(clock.step(100 + ADAPT_SETTLE_MS, 'b')).toBe(1);
    expect(clock.pending).toBe(false);
    expect(clock.step(100 + ADAPT_SETTLE_MS + 16, 'b')).toBe(1);
  });

  it('starts over when the inputs change again while walking', () => {
    const clock = new AdaptationClock();
    clock.step(0, 'a');
    clock.step(1000, 'b', false, true);
    clock.step(2000, 'c', false, true);
    expect(clock.step(1000 + ADAPT_SETTLE_MS, 'c')).toBeLessThan(1);
    expect(clock.step(2000 + ADAPT_SETTLE_MS, 'c')).toBe(1);
  });

  it('jumps to the target for a picture', () => {
    const clock = new AdaptationClock();
    clock.step(0, 'a');
    expect(clock.step(10, 'b', true)).toBe(1);
    expect(clock.pending).toBe(false);
  });

  it('gives the same rate for the same gap, whatever came before', () => {
    const one = new AdaptationClock();
    const two = new AdaptationClock();
    one.step(0, 'a');
    two.step(0, 'a');
    one.step(50, 'b', false, true);
    two.step(50, 'b', false, true);
    two.step(80, 'b');
    expect(one.step(130, 'b')).toBeCloseTo(1 - Math.exp(-80 / ADAPT_TIME_MS), 9);
    expect(two.step(130, 'b')).toBeCloseTo(1 - Math.exp(-50 / ADAPT_TIME_MS), 9);
  });

  it('eases on the frame the walk stops, the last one that moved the eye', () => {
    const clock = new AdaptationClock();
    clock.step(0, 'a');
    clock.step(16, 'a', false, true);
    expect(clock.step(32, 'b')).toBeLessThan(1);
    expect(clock.pending).toBe(true);
  });

  it('takes a change at rest at once once it has settled, so a capture or a switch asks for no frames', () => {
    const clock = new AdaptationClock();
    clock.step(0, 'a');
    clock.step(16, 'a');
    expect(clock.step(32, 'b')).toBe(1);
    expect(clock.pending).toBe(false);
  });

  it("keeps easing toward a change at rest a few frames after the stop, by the stop's deadline", () => {
    const clock = new AdaptationClock();
    clock.step(0, 'a');
    clock.step(16, 'walk', false, true);
    clock.step(32, 'stop');
    clock.step(48, 'stop');
    expect(clock.step(64, 'captured')).toBeLessThan(1);
    expect(clock.pending).toBe(true);
    expect(clock.step(32 + ADAPT_SETTLE_MS - 16, 'captured')).toBeLessThan(1);
    expect(clock.step(32 + ADAPT_SETTLE_MS, 'captured')).toBe(1);
    expect(clock.pending).toBe(false);
  });

  it('asks for frames at most for the settling time after the view stops, however its inputs change at rest', () => {
    const clock = new AdaptationClock();
    const frame = 16;
    let now = 0;
    for (let i = 0; i < 60; i++, now += frame) clock.step(now, `walk ${i}`, false, true);
    const stopped = now;
    let asked = 0;
    for (let i = 0; i < 1000; i++, now += frame) {
      clock.step(now, i % 7 === 0 ? `capture ${i}` : `capture ${i - (i % 7)}`);
      if (clock.pending) asked += 1;
    }
    expect(asked).toBeLessThanOrEqual(Math.ceil(ADAPT_SETTLE_MS / frame) + 1);
    expect(clock.pending).toBe(false);
    expect(now - stopped).toBeGreaterThan(ADAPT_SETTLE_MS);
  });
});

describe('the inputs that restart the adaptation', () => {
  const probe = (x: number, y: number) => ({
    ...probeUniforms,
    probeWeight: { value: new Vector2(x, y) },
  });

  it('ignore a jitter far below what the eye could see', () => {
    expect(adaptationKey(probe(0.5, 0.25), 1.2)).toBe(
      adaptationKey(probe(0.5 + 1e-7, 0.25 - 1e-7), 1.2 + 1e-9),
    );
  });

  it('see a change of the weights or the exposure that moves the target', () => {
    expect(adaptationKey(probe(0.5, 0.25), 1.2)).not.toBe(adaptationKey(probe(0.52, 0.25), 1.2));
    expect(adaptationKey(probe(0.5, 0.25), 1.2)).not.toBe(adaptationKey(probe(0.5, 0.25), 1.3));
  });

  it('asks for no frame for a jitter of a still eye', () => {
    const clock = new AdaptationClock();
    clock.step(0, adaptationKey(probe(0.5, 0.25), 1.2));
    for (let i = 1; i < 100; i++) {
      clock.step(i * 16, adaptationKey(probe(0.5 + i * 1e-8, 0.25), 1.2 + i * 1e-10), false, true);
      expect(clock.pending).toBe(false);
    }
  });
});

describe("the adaptation's readout for the light check", () => {
  it('decodes the stops it stored, its target and what it saw', () => {
    const zero = 0.5;
    const read = readoutOf([zero + 0.25, zero + 0.3, encodeLog(-6.5)], zero, ADAPT_KEY);
    expect(read.adapted).toBeCloseTo(0.25 * 2 * ADAPT_LIMIT, 9);
    expect(read.target).toBeCloseTo(0.3 * 2 * ADAPT_LIMIT, 9);
    expect(read.seen).toBeCloseTo(-6.5, 9);
    expect(read.key).toBeCloseTo(Math.log2(ADAPT_KEY), 9);
  });

  it('is written by the pass beside the stops it stores', () => {
    expect(ADAPTATION_FRAGMENT).toContain('target / (2.0 * LIMIT) + adaptZero, seenOut, 1.0)');
  });
});
