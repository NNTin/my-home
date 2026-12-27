import type { ParamValues } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam, dimension, numberParam, rod } from '../../parts';
import { definePiece, type DimensionLine, type Part } from '../../types';
import { sizeOf } from '../../furniture/size';

const PROUD = 0.003;

function field(
  values: ParamValues,
  width: number,
  height: number,
  bottom: number,
  z: number,
  depth: number,
): Part[] {
  const first = colorParam(values, 'color');
  const second = colorParam(values, 'secondColor');
  const share = numberParam(values, 'secondShare');
  const at = (color: string, from: number, to: number) =>
    box([0, (from + to) / 2, z], [width, to - from, depth], color, 'panel', LACQUER);
  if (share <= 0) return [at(first, bottom, bottom + height)];
  if (share >= 1) return [at(second, bottom, bottom + height)];
  const split = bottom + height * share;
  return [at(second, bottom, split), at(first, split, bottom + height)];
}

const diameterOf = (values: ParamValues) => {
  const { width, height } = sizeOf(values);
  return Math.min(width, height);
};

export default definePiece({
  id: 'decor.wall-art',
  parts: (values) => {
    const { width: w, height: h, depth: d } = sizeOf(values);
    const framed = values.frame === 'thin';
    const frame = numberParam(values, 'frameWidth');
    const frameColor = colorParam(values, 'frameColor');
    if (values.shape === 'round') {
      const diameter = diameterOf(values);
      const color = colorParam(values, 'color');
      if (!framed) return [rod([0, h / 2, 0], diameter, d, color, 'panel', 'z', LACQUER)];
      return [
        rod([0, h / 2, -PROUD / 2], diameter, d - PROUD, frameColor, 'frame', 'z', LACQUER),
        rod(
          [0, h / 2, d / 2 - PROUD / 2],
          diameter - 2 * frame,
          PROUD,
          color,
          'panel',
          'z',
          LACQUER,
        ),
      ];
    }
    if (!framed) return field(values, w, h, 0, 0, d);
    return [
      box([0, h / 2, -PROUD / 2], [w, h, d - PROUD], frameColor, 'frame', LACQUER),
      ...field(values, w - 2 * frame, h - 2 * frame, frame, d / 2 - PROUD / 2, PROUD),
    ];
  },
  dimensions: (values): DimensionLine[] => {
    const { width: w, height: h, depth: d } = sizeOf(values);
    if (values.shape === 'round') {
      const r = diameterOf(values) / 2;
      return [dimension([-r, h / 2, -d / 2], [r, h / 2, -d / 2], 2 * r, 'Diameter')];
    }
    return [
      dimension([-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], w, 'Width'),
      dimension([w / 2, 0, -d / 2], [w / 2, h, -d / 2], h, 'Height'),
    ];
  },
});
