import { describe, expect, it, vi } from 'vitest';
import { arViewFrames, countViewerFrame, drawsAr, viewerFrames } from './renderCount';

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
});
