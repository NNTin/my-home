import { describe, expect, it } from 'vitest';
import { pixelsOf } from '../eval/frames';
import { maskIou } from '../eval/iou';
import type { Mask } from '../src/picture';

const FRAME = { width: 40, height: 80 };

function maskOf(width: number, height: number, inside: (x: number, y: number) => boolean): Mask {
  const values = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) values[y * width + x] = inside(x, y) ? 1 : 0;
  return { width, height, inside: values };
}

const square = (x: number, y: number) => x >= 10 && x < 20 && y >= 20 && y < 40;

describe('the service’s mask against the reference mask', () => {
  it('is 1 when the crop’s mask covers the reference exactly, at another resolution', () => {
    const reference = maskOf(20, 40, (x, y) => square(x * 2, y * 2));
    const crop: [number, number, number, number] = [0.25, 0.25, 0.25, 0.25];
    const service = maskOf(50, 100, () => true);
    expect(pixelsOf(crop, FRAME)).toEqual({ left: 10, top: 20, width: 10, height: 20 });
    expect(maskIou(FRAME, reference, service, crop)).toBe(1);
  });

  it('is the share of the union both masks cover', () => {
    const reference = maskOf(40, 80, square);
    const crop: [number, number, number, number] = [0.25, 0.25, 0.25, 0.25];
    const left = maskOf(10, 20, (x) => x < 5);
    expect(maskIou(FRAME, reference, left, crop)).toBe(0.5);
    expect(
      maskIou(
        FRAME,
        reference,
        maskOf(10, 20, () => false),
        crop,
      ),
    ).toBe(0);
  });

  it('never counts the service’s mask outside its crop', () => {
    const reference = maskOf(40, 80, () => false);
    const service = maskOf(10, 10, () => true);
    expect(maskIou(FRAME, reference, service, [0.9, 0.9, 0.5, 0.5])).toBe(0);
  });
});
