import type { Mask } from '../src/picture';
import { pixelsOf, type Shares } from './frames';

export interface Frame {
  width: number;
  height: number;
}

const at = (mask: Mask, x: number, y: number, width: number, height: number) =>
  mask.inside[
    Math.floor((y * mask.height) / height) * mask.width + Math.floor((x * mask.width) / width)
  ] === 1;

export function maskIou(frame: Frame, reference: Mask, service: Mask, crop: Shares): number {
  const area = pixelsOf(crop, frame);
  let inside = 0;
  let union = 0;
  for (let y = 0; y < frame.height; y++)
    for (let x = 0; x < frame.width; x++) {
      const a = at(reference, x, y, frame.width, frame.height);
      const inCrop =
        x >= area.left && x < area.left + area.width && y >= area.top && y < area.top + area.height;
      const b = inCrop && at(service, x - area.left, y - area.top, area.width, area.height);
      if (a && b) inside++;
      if (a || b) union++;
    }
  return union === 0 ? 0 : inside / union;
}
