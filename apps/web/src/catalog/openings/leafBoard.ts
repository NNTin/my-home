import type { ParamValues } from '@my-home/shared';
import { LACQUER, METAL, wood } from '../cabinet';
import { box, numberParam } from '../parts';
import type { Part } from '../types';

const EDGE = 0.01;
const BOARD = 0.012;
const STANDOFF = 0.012;
const PITCH = 0.05;
const SLOT: [number, number] = [0.006, 0.022];
const WHITE = '#eeeeea';
const SLOT_COLOR = '#2a2a2a';
const HANGER = '#4a3626';

export interface LeafFrame {
  width: number;
  height: number;
  depth: number;
  swingFace: number;
}

const covers = (part: Part, x: number, y: number) =>
  Math.abs(part.center[0] - x) < part.size[0] / 2 + SLOT[0] &&
  Math.abs(part.center[1] - y) < part.size[1] / 2 + SLOT[1] + 0.02;

function slots(width: number, height: number, y: number, z: number, over: Part[]): Part[] {
  const columns = Math.max(1, Math.floor((width - PITCH) / PITCH));
  const rows = Math.max(1, Math.floor((height - PITCH) / PITCH));
  const parts: Part[] = [];
  for (let row = 0; row < rows; row++) {
    const shift = row % 2 === 0 ? 0 : PITCH / 2;
    const count = row % 2 === 0 ? columns : columns - 1;
    for (let column = 0; column < count; column++) {
      const x = (column - (columns - 1) / 2) * PITCH + shift;
      const at = y + (row - (rows - 1) / 2) * PITCH;
      if (over.some((part) => covers(part, x, at))) continue;
      parts.push(box([x, at, z], [SLOT[0], SLOT[1], 0.002], SLOT_COLOR, 'detail', LACQUER));
    }
  }
  return parts;
}

export function leafBoardParts(values: ParamValues, leaf: LeafFrame): Part[] {
  if (values.leafBoard !== 'pegboard') return [];
  const width = Math.min(numberParam(values, 'leafBoardWidth'), leaf.width - 2 * EDGE);
  const top = Math.min(numberParam(values, 'leafBoardTop'), leaf.height / 2);
  const height = Math.min(numberParam(values, 'leafBoardHeight'), leaf.height - top - EDGE);
  if (width <= 0 || height <= 0) return [];
  const face = values.leafBoardSide === 'other' ? -leaf.swingFace : leaf.swingFace;
  const out = Math.sign(face);
  const y = leaf.height / 2 - top - height / 2;
  const back = face + out * STANDOFF;
  const front = back + out * BOARD;
  const hanger = wood(HANGER);
  const w = out * width;
  const shelfAt = (x: number, at: number, length: number): Part[] => [
    box([x, at, front + out * 0.04], [length, 0.012, 0.08], WHITE, 'detail', LACQUER),
    box([x, at + 0.025, front + out * 0.079], [length, 0.05, 0.004], WHITE, 'detail', LACQUER),
  ];
  const hooks = [-0.36, -0.2, -0.04, 0.12].map((share) =>
    box(
      [share * w, y + height * 0.12, front + out * 0.025],
      [0.005, 0.005, 0.05],
      '#9a9ea2',
      'detail',
      METAL,
    ),
  );
  const fittings = [
    ...shelfAt(-w * 0.12, y - height * 0.3, width * 0.4),
    ...shelfAt(w * 0.36, y + height * 0.22, width * 0.2),
    ...hooks,
  ];
  return [
    box(
      [0, leaf.height / 2 - (top + 0.06) / 2, face + (out * STANDOFF) / 2],
      [width * 0.7, top + 0.06, STANDOFF],
      hanger.color,
      'detail',
      hanger.material,
    ),
    box(
      [0, leaf.height / 2 + 0.0015, 0],
      [width * 0.7, 0.003, leaf.depth + 2 * STANDOFF],
      hanger.color,
      'detail',
      hanger.material,
    ),
    box([0, y, (back + front) / 2], [width, height, BOARD], WHITE, 'detail', LACQUER),
    ...slots(width, height, y, front + out * 0.001, fittings),
    ...fittings,
  ];
}
