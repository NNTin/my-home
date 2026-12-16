import type { Box, View } from './types';

export interface Crop {
  left: number;
  top: number;
  width: number;
  height: number;
  box: Box;
}

export interface Size {
  width: number;
  height: number;
}

const MARGIN = 0.15;
export const LEAST_CROP_PX = 32;

function examined({ width, height }: Size, view: View): { left: number; top: number } & Size {
  if (view === 'whole') return { left: 0, top: 0, width, height };
  const side = Math.min(width, height);
  return {
    left: Math.ceil((width - side) / 2),
    top: Math.ceil((height - side) / 2),
    width: side,
    height: side,
  };
}

export function cropOf([x, y, w, h]: Box, picture: Size, view: View): Crop | null {
  const { width, height } = picture;
  const seen = examined(picture, view);
  const margin = MARGIN * Math.max(w * width, h * height);
  const left = Math.max(seen.left, Math.floor(x * width - margin));
  const top = Math.max(seen.top, Math.floor(y * height - margin));
  const right = Math.min(seen.left + seen.width, Math.ceil((x + w) * width + margin));
  const bottom = Math.min(seen.top + seen.height, Math.ceil((y + h) * height + margin));
  const size = { width: right - left, height: bottom - top };
  if (Math.min(size.width, size.height) < LEAST_CROP_PX) return null;
  const from = (at: number, start: number, span: number) =>
    Math.min(1, Math.max(0, (at - start) / span));
  const x0 = from(x * width, left, size.width);
  const y0 = from(y * height, top, size.height);
  const x1 = from((x + w) * width, left, size.width);
  const y1 = from((y + h) * height, top, size.height);
  if (x1 <= x0 || y1 <= y0) return null;
  return {
    left,
    top,
    ...size,
    box: [x0, y0, Math.min(x1 - x0, 1 - x0), Math.min(y1 - y0, 1 - y0)],
  };
}

export const touches = ({ left, top, ...size }: Crop, [x, y, w, h]: Box, picture: Size) =>
  x * picture.width < left + size.width &&
  (x + w) * picture.width > left &&
  y * picture.height < top + size.height &&
  (y + h) * picture.height > top;
