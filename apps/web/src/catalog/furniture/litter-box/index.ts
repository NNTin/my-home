import type { ParamValues } from '@my-home/shared';
import { LACQUER } from '../../cabinet';
import { box, colorParam, rod, roundedBox } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { furnitureDimensions, sizeOf } from '../size';

const TRAY = 0.15;
const RIM = 0.018;
const LITTER = 0.01;
const ENTRY = 0.35;
const INSET = 0.008;
const SKIN = 0.01;
const FILTER = 0.006;
const OPENING = '#1f2226';

interface Box {
  w: number;
  d: number;
  h: number;
  tray: number;
}

function boxOf(values: ParamValues): Box {
  const { width: w, depth: d, height: h } = sizeOf(values);
  return { w, d, h, tray: Math.min(TRAY, h * 0.4) };
}

function tray({ w, d, tray: t }: Box, values: ParamValues): Part {
  return roundedBox([0, t / 2, 0], [w, t, d], 0.02, colorParam(values, 'color'), 'body', LACQUER);
}

function open(b: Box, values: ParamValues): Part[] {
  const color = colorParam(values, 'topColor');
  const rim = b.h - b.tray;
  const front = rim * ENTRY;
  const wall = (x: number, z: number, size: [number, number], height: number) =>
    box([x, b.tray + height / 2, z], [size[0], height, size[1]], color, 'panel', LACQUER);
  return [
    wall(0, -b.d / 2 + RIM / 2, [b.w, RIM], rim),
    wall(0, b.d / 2 - RIM / 2, [b.w, RIM], front),
    wall(-b.w / 2 + RIM / 2, 0, [RIM, b.d - 2 * RIM], rim),
    wall(b.w / 2 - RIM / 2, 0, [RIM, b.d - 2 * RIM], rim),
    box(
      [0, b.tray + LITTER / 2, 0],
      [b.w - 2 * RIM, LITTER, b.d - 2 * RIM],
      colorParam(values, 'litterColor'),
      'detail',
      LACQUER,
    ),
  ];
}

function covered(b: Box, values: ParamValues): Part[] {
  const hood = b.h - b.tray - FILTER;
  const across = Math.min(0.2, hood * 0.75, b.w * 0.5);
  return [
    roundedBox(
      [0, b.tray + hood / 2, -INSET / 2],
      [b.w, hood, b.d - INSET],
      Math.min(0.08, hood / 2),
      colorParam(values, 'topColor'),
      'panel',
      LACQUER,
    ),
    rod(
      [0, b.tray + across / 2, b.d / 2 - SKIN / 2],
      across,
      SKIN,
      OPENING,
      'detail',
      'z',
      LACQUER,
    ),
    box(
      [0, b.h - FILTER / 2, -INSET / 2],
      [Math.min(0.14, b.w * 0.4), FILTER, Math.min(0.1, b.d * 0.3)],
      OPENING,
      'detail',
      LACQUER,
    ),
  ];
}

export default definePiece({
  id: 'furniture.litter-box',
  parts: (values) => {
    const b = boxOf(values);
    return [
      tray(b, values),
      ...(values.style === 'covered' ? covered(b, values) : open(b, values)),
    ];
  },
  dimensions: furnitureDimensions,
});
