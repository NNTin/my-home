import { describe, expect, it } from 'vitest';
import { framed, framingOf, type Picture } from './framing';

function picture(width: number, height: number): Picture {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++)
      data.set([row, column, 7, 255], (row * width + column) * 4);
  return { width, height, data };
}

const pixel = (
  { side, data }: { side: number; data: Uint8ClampedArray },
  row: number,
  column: number,
) => Array.from(data.subarray((row * side + column) * 4, (row * side + column) * 4 + 4));

describe('the square picture the detector gets', () => {
  it('is the middle square twice, then the whole picture', () => {
    expect([0, 1, 2, 3, 4, 5].map(framingOf)).toEqual([
      'middle',
      'middle',
      'whole',
      'middle',
      'middle',
      'whole',
    ]);
  });

  it('cuts the middle square out of a tall picture, in true proportion', () => {
    const tall = picture(4, 10);
    const middle = framed(tall, 'middle');
    expect(middle.side).toBe(4);
    expect(middle.data).toHaveLength(4 * 4 * 4);
    expect(pixel(middle, 0, 0)).toEqual([3, 0, 7, 255]);
    expect(pixel(middle, 3, 3)).toEqual([6, 3, 7, 255]);
  });

  it('puts the whole tall picture between two black bands, in true proportion', () => {
    const whole = framed(picture(4, 10), 'whole');
    expect(whole.side).toBe(10);
    expect(pixel(whole, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(whole, 0, 3)).toEqual([0, 0, 7, 255]);
    expect(pixel(whole, 9, 6)).toEqual([9, 3, 7, 255]);
    expect(pixel(whole, 9, 7)).toEqual([0, 0, 0, 255]);
  });

  it('does the same for a wide picture and leaves a square one as it is', () => {
    const wide = picture(10, 4);
    const middle = framed(wide, 'middle');
    expect(middle.side).toBe(4);
    expect(pixel(middle, 0, 0)).toEqual([0, 3, 7, 255]);
    expect(pixel(middle, 3, 3)).toEqual([3, 6, 7, 255]);
    const whole = framed(wide, 'whole');
    expect(whole.side).toBe(10);
    expect(pixel(whole, 2, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(whole, 3, 0)).toEqual([0, 0, 7, 255]);
    const square = picture(6, 6);
    expect(framed(square, 'middle').data).toBe(square.data);
    expect(framed(square, 'whole').data).toBe(square.data);
  });

  it('gives a box of the square back as a box of the picture', () => {
    const tall = picture(320, 693);
    const middle = framed(tall, 'middle').toPicture([0.25, 0.5, 0.5, 0.25]);
    expect(middle?.cut).toBe(false);
    expect(middle?.box[0]).toBeCloseTo(0.25, 5);
    expect(middle?.box[1]).toBeCloseTo((186 + 160) / 693, 5);
    expect(middle?.box[2]).toBeCloseTo(0.5, 5);
    expect(middle?.box[3]).toBeCloseTo(80 / 693, 5);
    const whole = framed(tall, 'whole').toPicture([0.4, 0.2, 0.2, 0.3]);
    expect(whole?.box[0]).toBeCloseTo((0.4 * 693 - 186) / 320, 5);
    expect(whole?.box[1]).toBeCloseTo(0.2, 5);
    expect(whole?.box[2]).toBeCloseTo((0.2 * 693) / 320, 5);
    expect(whole?.box[3]).toBeCloseTo(0.3, 5);
  });

  it('clips a box to the picture, drops one that lies in a black band, and says when the square cut it below', () => {
    const tall = picture(320, 693);
    const whole = framed(tall, 'whole');
    expect(whole.toPicture([0.05, 0.3, 0.1, 0.2])).toBeNull();
    const clipped = whole.toPicture([0.2, 0.3, 0.2, 0.2]);
    expect(clipped?.box[0]).toBe(0);
    expect(clipped?.box[2]).toBeCloseTo((0.4 * 693 - 186) / 320, 5);
    const middle = framed(tall, 'middle');
    expect(middle.toPicture([0.2, 0.7, 0.3, 0.3])?.cut).toBe(true);
    expect(middle.toPicture([0.2, 0.5, 0.3, 0.3])?.cut).toBe(false);
    expect(whole.toPicture([0.4, 0.7, 0.2, 0.3])?.cut).toBe(false);
  });
});
