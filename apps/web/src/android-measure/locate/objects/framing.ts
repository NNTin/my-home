import type { Box } from './types';

export type Framing = 'middle' | 'whole';

type Bytes = Uint8ClampedArray<ArrayBuffer>;

export interface Picture {
  width: number;
  height: number;
  data: Bytes;
}

export interface Framed {
  side: number;
  data: Bytes;
  toPicture(box: Box): { box: Box; cut: boolean } | null;
}

const WHOLE_EVERY = 3;
const EDGE = 0.02;
const OPAQUE_BLACK = 0xff000000;

const half = (span: number) => Math.sign(span) * Math.floor(Math.abs(span) / 2);

export const framingOf = (answer: number): Framing =>
  answer % WHOLE_EVERY === WHOLE_EVERY - 1 ? 'whole' : 'middle';

function copied(picture: Picture, side: number, left: number, top: number): Bytes {
  const square = new Uint8ClampedArray(side * side * 4);
  new Uint32Array(square.buffer).fill(OPAQUE_BLACK);
  const { width, height, data } = picture;
  const fromX = Math.max(0, -left);
  const columns = Math.min(width, side - left) - fromX;
  for (let row = Math.max(0, -top); row < Math.min(height, side - top); row++) {
    const from = (row * width + fromX) * 4;
    square.set(data.subarray(from, from + columns * 4), ((row + top) * side + left + fromX) * 4);
  }
  return square;
}

export function framed(picture: Picture, framing: Framing): Framed {
  const { width, height } = picture;
  const side = framing === 'whole' ? Math.max(width, height) : Math.min(width, height);
  const left = half(side - width);
  const top = half(side - height);
  const whole = side * side === width * height;
  const data =
    !whole && framing === 'middle' && height >= width
      ? picture.data.subarray(-top * width * 4, (-top + side) * width * 4)
      : whole
        ? picture.data
        : copied(picture, side, left, top);
  return {
    side,
    data,
    toPicture([x, y, w, h]) {
      const x0 = Math.max(0, (x * side - left) / width);
      const y0 = Math.max(0, (y * side - top) / height);
      const x1 = Math.min(1, ((x + w) * side - left) / width);
      const y1 = Math.min(1, ((y + h) * side - top) / height);
      if (x1 <= x0 || y1 <= y0) return null;
      const below = y + h >= 1 - EDGE && y1 < 1 - EDGE;
      return { box: [x0, y0, x1 - x0, y1 - y0], cut: below };
    },
  };
}
