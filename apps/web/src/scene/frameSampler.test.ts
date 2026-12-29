import { describe, expect, it } from 'vitest';
import {
  createFrameSampler,
  frameLuminance,
  type FrameReading,
  type FrameScreen,
} from './frameSampler';

const reading: FrameReading = { moving: true, tier: 'fast', x: 1, z: 2 };

function fakeScreen(pixels: number[], width: number, height: number) {
  const reads: [number, number][] = [];
  const screen: FrameScreen = {
    size: () => ({ width, height }),
    read(w, h, into) {
      reads.push([w, h]);
      into.set(pixels);
    },
  };
  return { screen, reads };
}

describe('the frame sampler', () => {
  it('takes the mean luma (0 to 1) and the mean linear luminance of the pixels, whatever the alpha', () => {
    expect(frameLuminance([0, 0, 0, 255], 1, 1)).toEqual({ luma: 0, linear: 0 });
    const white = frameLuminance([255, 255, 255, 0], 1, 1);
    expect(white.luma).toBeCloseTo(1, 9);
    expect(white.linear).toBeCloseTo(1, 9);
    const grey = frameLuminance([128, 128, 128, 255], 1, 1);
    expect(grey.luma).toBeCloseTo(128 / 255, 9);
    expect(grey.linear).toBeCloseTo(0.2158605, 6);
    expect(frameLuminance([], 0, 0)).toEqual({ luma: 0, linear: 0 });
  });

  it('reads every second pixel each way', () => {
    const row = (...values: number[]) => values.flatMap((v) => [v, v, v, 255]);
    const pixels = [...row(255, 0, 255), ...row(0, 0, 0), ...row(255, 0, 255)];
    expect(frameLuminance(pixels, 3, 3).luma).toBeCloseTo(1, 9);
    expect(frameLuminance(pixels, 3, 3, 1).luma).toBeCloseTo(4 / 9, 9);
  });

  it('reads nothing until it is started, then the whole drawn frame from the screen', () => {
    const sampler = createFrameSampler();
    const { screen, reads } = fakeScreen([255, 255, 255, 255, 255, 255, 255, 255], 2, 1);
    sampler.record(screen, reading);
    expect(reads).toEqual([]);
    expect(sampler.frames.samples()).toEqual([]);
    sampler.frames.start();
    expect(sampler.on).toBe(true);
    sampler.record(screen, reading);
    expect(reads).toEqual([[2, 1]]);
    const [sample] = sampler.frames.samples();
    expect(sample).toMatchObject({ ...reading, frame: 1 });
    expect(sample?.luma).toBeCloseTo(1, 9);
    sampler.frames.stop();
    sampler.record(screen, reading);
    expect(reads).toHaveLength(1);
  });

  it('numbers the frames, gives those after a number, and keeps only the last ones', () => {
    const sampler = createFrameSampler(3);
    const { screen } = fakeScreen([0, 0, 0, 255], 1, 1);
    sampler.frames.start();
    for (const moving of [true, true, false, true, false])
      sampler.record(screen, { ...reading, moving });
    expect(sampler.frames.samples().map((s) => s.frame)).toEqual([3, 4, 5]);
    expect(sampler.frames.samples(4).map((s) => [s.frame, s.moving])).toEqual([[5, false]]);
  });
});
