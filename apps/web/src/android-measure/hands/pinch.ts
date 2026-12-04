import type { ImagePoint } from './stats';

export const WRIST = 0;
export const THUMB_TIP = 4;
export const INDEX_TIP = 8;
export const MIDDLE_BASE = 9;

export const PINCH_CLOSE = 0.3;
export const PINCH_OPEN = 0.45;
export const PINCH_GRACE_MS = 250;

export type PinchChange = 'closed' | 'opened' | null;

const distance = (a: ImagePoint, b: ImagePoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function pinchRatio(hand: readonly ImagePoint[]): number | null {
  const wrist = hand[WRIST];
  const thumb = hand[THUMB_TIP];
  const index = hand[INDEX_TIP];
  const middle = hand[MIDDLE_BASE];
  if (!wrist || !thumb || !index || !middle) return null;
  const size = distance(wrist, middle);
  return size > 0 ? distance(thumb, index) / size : null;
}

export function pinchPoint(hand: readonly ImagePoint[]): ImagePoint | null {
  const thumb = hand[THUMB_TIP];
  const index = hand[INDEX_TIP];
  return thumb && index ? { x: (thumb.x + index.x) / 2, y: (thumb.y + index.y) / 2 } : null;
}

export interface PinchTracker {
  readonly closed: boolean;
  update(hand: readonly ImagePoint[] | null, now: number): PinchChange;
}

export function pinchTracker({
  close = PINCH_CLOSE,
  open = PINCH_OPEN,
  graceMs = PINCH_GRACE_MS,
} = {}): PinchTracker {
  let closed = false;
  let lostSince: number | null = null;
  return {
    get closed() {
      return closed;
    },
    update(hand, now) {
      if (!hand) {
        if (!closed) return null;
        lostSince ??= now;
        if (now - lostSince < graceMs) return null;
        closed = false;
        lostSince = null;
        return 'opened';
      }
      lostSince = null;
      const ratio = pinchRatio(hand);
      if (ratio === null) return null;
      if (!closed && ratio < close) {
        closed = true;
        return 'closed';
      }
      if (closed && ratio > open) {
        closed = false;
        return 'opened';
      }
      return null;
    },
  };
}
