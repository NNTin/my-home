import { describe, expect, it } from 'vitest';
import { handsTurn } from '../frame-turns';
import { detectsNow } from './plan';

describe('the detector’s turn in the session', () => {
  it('is every sixth frame, never a frame the hands analyse', () => {
    const session = Array.from({ length: 600 }, (_, i) => i + 1);
    const detector = session.filter(detectsNow);
    expect(detector).toHaveLength(100);
    expect(detector.filter(handsTurn)).toEqual([]);
    expect(session.filter(handsTurn)).toHaveLength(300);
  });
});
