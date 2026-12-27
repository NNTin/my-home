import { LACQUER } from '../../cabinet';
import { colorParam, cylinder, rod } from '../../parts';
import type { Part } from '../../types';
import { definePiece } from '../../types';
import { roundDimensions, sizeOf } from '../size';

const FOOT = 0.025;
const POLE = 0.035;
const PEG = 0.02;

export default definePiece({
  id: 'furniture.coat-rack',
  parts: (values) => {
    const { width: across, height: h } = sizeOf(values);
    const color = colorParam(values, 'color');
    const plain = (part: Part): Part => ({ ...part, material: LACQUER });
    const peg = (y: number, length: number, turn: number): Part => ({
      ...rod([0, y, 0], PEG, length, color, 'detail', 'x', LACQUER),
      rotationY: Math.PI / 2 + turn,
    });
    return [
      plain(cylinder([0, FOOT / 2, 0], across, FOOT, color, 'body')),
      plain(cylinder([0, (FOOT + h) / 2, 0], POLE, h - FOOT, color, 'body')),
      peg(h - 0.1, across * 0.8, 0),
      peg(h - 0.1, across * 0.8, Math.PI / 2),
      peg(h - 0.35, across * 0.6, Math.PI / 4),
      peg(h - 0.35, across * 0.6, -Math.PI / 4),
    ];
  },
  dimensions: roundDimensions,
});
