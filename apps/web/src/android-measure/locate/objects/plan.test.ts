import { describe, expect, it } from 'vitest';
import { handsTurn } from '../frame-turns';
import { base64Of } from './jpeg';
import {
  detectsNow,
  isWorkerVariant,
  PHASE_LABEL,
  RUN_S,
  STEPS,
  variantOf,
  WORKER_VARIANTS,
} from './plan';

describe('the plan of the objects comparison', () => {
  it('starts and ends without a model, with one detector at a time between', () => {
    const variants = STEPS.map(({ phase }) => variantOf(phase));
    expect(variants).toEqual([null, 'cpu-int8', 'cpu-float16', 'gpu-float16', 'native', null]);
    expect(RUN_S).toBe(135);
    expect(new Set(Object.values(PHASE_LABEL)).size).toBe(STEPS.length);
  });

  it('runs the page’s detector with one model file and one processor per variant', () => {
    expect(WORKER_VARIANTS['cpu-int8']).toEqual({ model: 'detectorInt8', delegate: 'CPU' });
    expect(WORKER_VARIANTS['cpu-float16']).toEqual({ model: 'detector', delegate: 'CPU' });
    expect(WORKER_VARIANTS['gpu-float16']).toEqual({ model: 'detector', delegate: 'GPU' });
    expect(isWorkerVariant('native')).toBe(false);
    expect(isWorkerVariant('gpu-float16')).toBe(true);
  });

  it('gives the detector every sixth frame of the session, never a frame the hands analyse', () => {
    const session = Array.from({ length: 600 }, (_, i) => i + 1);
    const detector = session.filter(detectsNow);
    expect(detector).toHaveLength(100);
    expect(detector.filter(handsTurn)).toEqual([]);
    expect(session.filter(handsTurn)).toHaveLength(300);
  });
});

describe('a JPEG for the app', () => {
  it('is base64, also when it is longer than one chunk', () => {
    expect(
      base64Of(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])),
    ).toBe('/9j/4AAQSkZJRg==');
    const long = Uint8Array.from({ length: 0x8000 * 2 + 5 }, (_, i) => i % 251);
    expect(Uint8Array.from(atob(base64Of(long)), (char) => char.charCodeAt(0))).toEqual(long);
  });
});
