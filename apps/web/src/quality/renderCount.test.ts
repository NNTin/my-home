import { describe, expect, it, vi } from 'vitest';
import { gpuTimesBetween, noGpuTimes, type GpuTimes } from './frameWork';
import {
  arViewFrames,
  countViewerFrame,
  drawsAr,
  ON_GPU_MOST,
  onGpuBetween,
  viewerFrames,
} from './renderCount';

const renderer = (pixelRatio: number) => ({ domElement: {}, getPixelRatio: () => pixelRatio });

describe('the frames each renderer draws', () => {
  it('counts the home viewer and the AR home view apart', () => {
    const viewer = renderer(1.5);
    const ar = renderer(1);
    drawsAr(ar.domElement);
    const home = viewerFrames();
    const over = arViewFrames();
    expect(countViewerFrame(viewer, 'fast', (tier) => `${tier} drawn`)).toBe('fast drawn');
    countViewerFrame(viewer, 'beautiful', () => null);
    countViewerFrame(ar, 'fast', () => null);
    expect(viewerFrames()).toMatchObject({
      count: home.count + 2,
      beautiful: home.beautiful + 1,
      tier: 'beautiful',
      pixelRatio: 1.5,
    });
    expect(arViewFrames()).toMatchObject({
      count: over.count + 1,
      beautiful: over.beautiful,
      tier: 'fast',
      pixelRatio: 1,
    });
  });

  it('sums the time of each drawing, also of one that threw', () => {
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValueOnce(100).mockReturnValueOnce(112.5);
    now.mockReturnValueOnce(200).mockReturnValueOnce(203);
    const before = viewerFrames();
    countViewerFrame(renderer(2), 'fast', () => null);
    const lost = () => {
      throw new Error('context lost');
    };
    expect(() => countViewerFrame(renderer(2), 'fast', lost)).toThrow('context lost');
    now.mockRestore();
    expect(viewerFrames().count).toBe(before.count + 2);
    expect(viewerFrames().ms - before.ms).toBeCloseTo(15.5);
  });

  it('counts the frames on the GPU after each drawing with a fence, the AR home view’s apart from the viewer’s', () => {
    const viewer = renderer(1);
    const ar = renderer(1);
    drawsAr(ar.domElement);
    const home = viewerFrames();
    const over = arViewFrames();
    for (const onGpu of [1, 2, 2, ON_GPU_MOST + 3])
      countViewerFrame(ar, 'fast', () => null, { inFlight: () => onGpu });
    countViewerFrame(viewer, 'fast', () => null, { inFlight: () => 1 });
    countViewerFrame(viewer, 'fast', () => null);
    expect(onGpuBetween(over.onGpu, arViewFrames().onGpu)).toEqual({
      mean: 3.25,
      most: ON_GPU_MOST,
    });
    expect(onGpuBetween(home.onGpu, viewerFrames().onGpu)).toEqual({ mean: 1, most: 1 });
  });

  it('sums the GPU time of each kind of frame its fences measured, also of a fence replaced', () => {
    const viewer = renderer(1);
    const ar = renderer(1);
    drawsAr(ar.domElement);
    const home = viewerFrames().gpu;
    const over = arViewFrames().gpu;
    let first: GpuTimes = { ...noGpuTimes(), moving: { frames: 2, ms: 16 } };
    countViewerFrame(viewer, 'fast', () => null, { inFlight: () => 1, gpu: () => first });
    expect(gpuTimesBetween(home, viewerFrames().gpu)).toEqual({
      ...noGpuTimes(),
      moving: { frames: 2, ms: 16 },
    });
    first = { ...noGpuTimes(), moving: { frames: 3, ms: 24 }, captures: { frames: 1, ms: 60 } };
    const next = { ...noGpuTimes(), rest: { frames: 1, ms: 5 } };
    countViewerFrame(viewer, 'fast', () => null, { inFlight: () => 1, gpu: () => next });
    countViewerFrame(ar, 'fast', () => null, { inFlight: () => 1 });
    expect(gpuTimesBetween(home, viewerFrames().gpu)).toEqual({
      ...noGpuTimes(),
      moving: { frames: 3, ms: 24 },
      rest: { frames: 1, ms: 5 },
      captures: { frames: 1, ms: 60 },
    });
    expect(gpuTimesBetween(over, arViewFrames().gpu)).toBeNull();
  });

  it('has no frames on the GPU to tell of between two counts without a frame drawn', () => {
    expect(onGpuBetween([0, 4, 2], [0, 4, 2])).toBeNull();
    expect(onGpuBetween([], [0, 3])).toEqual({ mean: 1, most: 1 });
  });
});
