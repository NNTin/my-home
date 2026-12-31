import type { Vec2 } from '../../../geom/types';
import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, extrude, numberParam, strip } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../size';

const FOOT = 0.02;
const ARM = 0.011;
const HEAD = 0.026;
const STEPS = 10;
const HEAD_FROM = 0.82;
const BEND = 0.55;

const curve = (reach: number, top: number, from: number): Vec2[] =>
  Array.from({ length: STEPS + 1 }, (_, i) => {
    const t = from + ((1 - from) * i) / STEPS;
    const [a, b, c] = [(1 - t) ** 2, 2 * (1 - t) * t, t * t];
    return [c * reach, a * FOOT + b * (FOOT + BEND * (top - FOOT)) + c * top];
  });

const topOf = (outline: Vec2[]) => Math.max(...outline.map((p) => p[1]));

export default definePiece({
  id: 'furniture.desk-lamp',
  parts: (values) => {
    const { width: across, height: h } = sizeOf(values);
    const reach = numberParam(values, 'reach');
    const color = colorParam(values, 'color');
    const arm = strip(curve(reach, h, 0), ARM);
    const head = strip(curve(reach, h, HEAD_FROM), HEAD);
    const over = Math.max(topOf(arm), topOf(head)) - h;
    const down = (outline: Vec2[]): Vec2[] => outline.map(([x, y]) => [x, y - over]);
    const forward = (outline: Vec2[], gauge: number): Part =>
      extrude([0, 0, 0], down(outline), gauge, color, 'detail', -Math.PI / 2, LACQUER);
    return [
      { ...cylinder([0, FOOT / 2, 0], across, FOOT, color, 'body'), material: LACQUER },
      forward(arm, ARM),
      forward(head, HEAD),
    ];
  },
  dimensions: roundDimensions,
});
