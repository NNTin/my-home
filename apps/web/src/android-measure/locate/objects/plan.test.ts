import { describe, expect, it } from 'vitest';
import { centralBox, cropPixels, normalised, shareAbove } from './pixels';
import { handsTurn } from '../frame-turns';
import { detectorOf, detectsNow, phaseAt, PHASES, TOTAL_S } from './plan';

describe('the plan of the objects measurement', () => {
  it('runs its phases one after another and then ends', () => {
    expect(phaseAt(0)).toEqual({ index: 0, phase: 'baseline', leftS: 10, totalLeftS: 80 });
    expect(phaseAt(9_999)?.phase).toBe('baseline');
    expect(phaseAt(10_000)).toMatchObject({ index: 1, phase: 'detector-worker', leftS: 12 });
    expect(phaseAt(27_500)).toMatchObject({ index: 2, phase: 'detector-main', leftS: 7 });
    expect(phaseAt(27_500)?.totalLeftS).toBe(53);
    expect(TOTAL_S).toBeLessThanOrEqual(80);
    expect(phaseAt((TOTAL_S - 1) * 1000)?.phase).toBe(PHASES.at(-1)?.phase);
    expect(phaseAt(TOTAL_S * 1000)).toBeNull();
  });

  it('gives the detector every sixth frame of the session, never a frame the hands analyse', () => {
    const session = Array.from({ length: 600 }, (_, i) => i + 1);
    const detector = session.filter(detectsNow);
    expect(detector).toHaveLength(100);
    expect(detector.filter(handsTurn)).toEqual([]);
    expect(session.filter(handsTurn)).toHaveLength(300);
  });

  it('knows where the detector runs in each phase', () => {
    expect(PHASES.map(({ phase }) => detectorOf(phase))).toEqual([
      null,
      'worker',
      'main',
      'worker',
      'worker',
      null,
    ]);
  });
});

describe('the pixels of a picture', () => {
  const image = {
    width: 4,
    height: 2,
    data: Uint8ClampedArray.from({ length: 32 }, (_, i) => i),
  };

  it('cuts a box out of a picture, clamped to it', () => {
    const cut = cropPixels(image, [0.5, 0.5, 0.5, 0.5]);
    expect([cut.width, cut.height]).toEqual([2, 1]);
    expect(Array.from(cut.data)).toEqual([24, 25, 26, 27, 28, 29, 30, 31]);
    const beyond = cropPixels(image, [0.9, 0.9, 2, 2]);
    expect([beyond.width, beyond.height]).toEqual([1, 1]);
    expect(Array.from(beyond.data)).toEqual([28, 29, 30, 31]);
  });

  it('normalises colours plane by plane', () => {
    const planes = normalised(Uint8ClampedArray.from([255, 0, 124, 255]), 1);
    expect(planes).toHaveLength(3);
    expect(planes[0]).toBeCloseTo((1 - 0.485) / 0.229, 5);
    expect(planes[1]).toBeCloseTo(-0.456 / 0.224, 5);
    expect(planes[2]).toBeCloseTo((124 / 255 - 0.406) / 0.225, 5);
  });

  it('measures what share of a mask is set, and has a box for when nothing was found', () => {
    expect(shareAbove([0.9, 0.1, 0.6, 0.5], 0.5)).toBe(0.5);
    expect(shareAbove([1, 1, 1, 1], 0, 2)).toBe(1);
    expect(shareAbove([], 0.5)).toBe(0);
    expect(centralBox()).toEqual([0.3, 0.3, 0.4, 0.4]);
  });
});
