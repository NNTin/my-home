import { describe, expect, it } from 'vitest';
import { pinchPoint, pinchRatio, pinchTracker } from './pinch';
import { jitterPx, median, p95, quantile } from './stats';

function hand(gap: number) {
  const points = Array.from({ length: 21 }, () => ({ x: 100, y: 100 }));
  points[0] = { x: 100, y: 300 };
  points[9] = { x: 100, y: 200 };
  points[4] = { x: 100 - gap / 2, y: 120 };
  points[8] = { x: 100 + gap / 2, y: 120 };
  return points;
}

describe('the pinch', () => {
  it('is the fingertips apart over the hand size', () => {
    expect(pinchRatio(hand(20))).toBeCloseTo(0.2);
    expect(pinchRatio(hand(80))).toBeCloseTo(0.8);
    expect(pinchRatio([])).toBeNull();
    expect(pinchPoint(hand(20))).toEqual({ x: 100, y: 120 });
  });

  it('closes below one threshold and opens above a higher one', () => {
    const tracker = pinchTracker();
    expect(tracker.update(hand(80), 0)).toBeNull();
    expect(tracker.update(hand(25), 10)).toBe('closed');
    expect(tracker.closed).toBe(true);
    expect(tracker.update(hand(38), 20)).toBeNull();
    expect(tracker.closed).toBe(true);
    expect(tracker.update(hand(50), 30)).toBe('opened');
    expect(tracker.update(hand(38), 40)).toBeNull();
    expect(tracker.closed).toBe(false);
  });

  it('keeps a closed pinch through a short loss of the hand, then opens it', () => {
    const tracker = pinchTracker({ graceMs: 250 });
    tracker.update(hand(10), 0);
    expect(tracker.update(null, 100)).toBeNull();
    expect(tracker.update(null, 300)).toBeNull();
    expect(tracker.update(null, 360)).toBe('opened');
    expect(tracker.update(null, 400)).toBeNull();
  });

  it('forgets a loss once the hand is back', () => {
    const tracker = pinchTracker({ graceMs: 250 });
    tracker.update(hand(10), 0);
    tracker.update(null, 100);
    tracker.update(hand(10), 200);
    expect(tracker.update(null, 400)).toBeNull();
    expect(tracker.closed).toBe(true);
  });
});

describe('the statistics', () => {
  it('takes the nearest rank', () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(p95(Array.from({ length: 100 }, (_, i) => i + 1))).toBe(95);
    expect(quantile([5], 0)).toBe(5);
  });

  it('measures how far the points move about their mean', () => {
    expect(jitterPx([[{ x: 0, y: 0 }]])).toBeNull();
    expect(jitterPx([[{ x: 0, y: 0 }], [{ x: 0, y: 0 }]])).toBe(0);
    expect(jitterPx([[{ x: -1, y: 0 }], [{ x: 1, y: 0 }]])).toBeCloseTo(1);
  });
});
