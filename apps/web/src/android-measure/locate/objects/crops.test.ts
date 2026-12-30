import { AppearanceRequest } from '@my-home/shared/masks';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cropOf, LEAST_CROP_PX, touches } from './crops';
import type { Box } from './types';

const PHONE = { width: 320, height: 693 };
const share = fc.double({ min: 0, max: 1, noNaN: true });
const anyBox = fc
  .tuple(share, share, share, share)
  .map(([x, y, w, h]): Box => [x, y, w * (1 - x), h * (1 - y)]);

describe('the crop of an animal', () => {
  it('holds the box with a margin around it, and says where the box is inside', () => {
    const crop = cropOf([0.25, 0.4, 0.5, 0.2], PHONE, 'whole');
    expect(crop).toMatchObject({ left: 56, top: 253, width: 208, height: 187 });
    const [x, y, w, h] = crop?.box ?? [0, 0, 0, 0];
    expect(56 + x * 208).toBeCloseTo(80, 6);
    expect(253 + y * 187).toBeCloseTo(277.2, 6);
    expect(w * 208).toBeCloseTo(160, 6);
    expect(h * 187).toBeCloseTo(138.6, 6);
  });

  it('never reaches beyond what the detector looked at for people', () => {
    const low: Box = [0.2, 0.6, 0.5, 0.13];
    const middle = cropOf(low, PHONE, 'middle');
    expect(middle && middle.top + middle.height).toBe(187 + 320);
    const whole = cropOf(low, PHONE, 'whole');
    expect(whole && whole.top + whole.height).toBeGreaterThan(187 + 320);
  });

  it('is none when the animal is too far away to tell anything', () => {
    expect(cropOf([0.5, 0.5, 0.06, 0.03], PHONE, 'whole')).toBeNull();
    expect(cropOf([0.2, 0.9, 0.3, 0.1], PHONE, 'middle')).toBeNull();
  });

  it('always fits the request and lies inside the picture, whatever the box', async () => {
    await fc.assert(
      fc.property(anyBox, fc.constantFrom('middle' as const, 'whole' as const), (box, view) => {
        const crop = cropOf(box, PHONE, view);
        if (!crop) return;
        expect(Math.min(crop.width, crop.height)).toBeGreaterThanOrEqual(LEAST_CROP_PX);
        for (const value of [crop.left, crop.top, crop.width, crop.height])
          expect(Number.isInteger(value) && value >= 0).toBe(true);
        expect(crop.left + crop.width).toBeLessThanOrEqual(PHONE.width);
        expect(crop.top + crop.height).toBeLessThanOrEqual(PHONE.height);
        const asked = { category: 'pet', box: crop.box, jpeg: '/9j/' };
        expect(AppearanceRequest.safeParse(asked).success).toBe(true);
      }),
    );
  });

  it('touches a box that shares a pixel with it, not one beside it', () => {
    const crop = cropOf([0.25, 0.4, 0.5, 0.2], PHONE, 'whole');
    if (!crop) throw new Error('no crop');
    expect(touches(crop, [0.8, 0.4, 0.2, 0.5], PHONE)).toBe(true);
    expect(touches(crop, [0.83, 0.4, 0.17, 0.5], PHONE)).toBe(false);
    expect(touches(crop, [0, 0, 1, 1], PHONE)).toBe(true);
    expect(touches(crop, [0, 0, 1, 0.36], PHONE)).toBe(false);
  });
});
