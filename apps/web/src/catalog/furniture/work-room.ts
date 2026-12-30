import {
  CUBE_DIVIDER,
  CUBE_GLASS,
  cubeLayout,
  insertOfRow,
  type CubeInserts,
  type ParamValues,
} from '@my-home/shared';
import type { Vec3 } from '../../geom/types';
import { BOARD, GLASS, LACQUER, METAL } from '../cabinet';
import { box, colorParam, rod, shade } from '../parts';
import type { Part, PartMaterial, PieceEmitter } from '../types';

export const STRIP = { height: 0.008, depth: 0.012, glow: 1.4 } as const;
export const STRIP_LIGHT = { intensity: 18, range: 3 } as const;

export const GAP = 0.003;

export const ledStrip = (center: Vec3, length: number, color: string): Part =>
  box(center, [length, STRIP.height, STRIP.depth], color, 'detail', {
    ...LACQUER,
    glow: STRIP.glow,
    lamp: true,
    castShadow: false,
  });

export const stripLight = (position: Vec3, color: string): PieceEmitter => ({
  position,
  color,
  intensity: STRIP_LIGHT.intensity,
  range: STRIP_LIGHT.range,
});

const glassOf = (): PartMaterial => ({
  ...GLASS,
  transparent: true,
  opacity: 0.3,
  depthWrite: false,
  castShadow: false,
});

export function glassDoor(
  [x, y]: [number, number],
  [width, height]: [number, number],
  face: number,
  frame: { color: string; material?: PartMaterial; rail: number },
  glass: string,
): Part[] {
  const { rail } = frame;
  const z = face - BOARD / 2;
  const piece = (cx: number, cy: number, size: [number, number]) =>
    box([cx, cy, z], [...size, BOARD], frame.color, 'leaf', frame.material ?? LACQUER);
  return [
    piece(x - width / 2 + rail / 2, y, [rail, height]),
    piece(x + width / 2 - rail / 2, y, [rail, height]),
    piece(x, y - height / 2 + rail / 2, [width - 2 * rail, rail]),
    piece(x, y + height / 2 - rail / 2, [width - 2 * rail, rail]),
    box([x, y, z], [width - 2 * rail, height - 2 * rail, 0.006], glass, 'glass', glassOf()),
  ];
}

const INSERT = 0.018;
const KNOB = { diameter: 0.022, reach: 0.016, room: 0.06 };

export function cubeTower(values: ParamValues, inserts: CubeInserts): Part[] {
  const layout = cubeLayout(values);
  const { width: w, depth: d, height: h, columns, rows, frame } = layout;
  const { cellWidth: cw, cellHeight: ch, cellX, cellY } = layout;
  const color = colorParam(values, 'color');
  const board = (center: Vec3, size: Vec3, tone = color) =>
    box(center, size, tone, 'board', LACQUER);
  const parts: Part[] = [
    box([-w / 2 + frame / 2, h / 2, 0], [frame, h, d], color, 'body', LACQUER),
    box([w / 2 - frame / 2, h / 2, 0], [frame, h, d], color, 'body', LACQUER),
    box([0, frame / 2, 0], [w - 2 * frame, frame, d], color, 'body', LACQUER),
    box([0, h - frame / 2, 0], [w - 2 * frame, frame, d], color, 'body', LACQUER),
  ];
  for (let r = 1; r < rows; r++)
    parts.push(
      board([0, cellY(r) + ch / 2 + CUBE_DIVIDER / 2, 0], [w - 2 * frame, CUBE_DIVIDER, d]),
    );
  for (let r = 0; r < rows; r++)
    for (let c = 1; c < columns; c++)
      parts.push(board([cellX(c) - cw / 2 - CUBE_DIVIDER / 2, cellY(r), 0], [CUBE_DIVIDER, ch, d]));

  const knob = colorParam(values, 'knobColor' in values ? 'knobColor' : 'color');
  const glass = 'glassColor' in values ? colorParam(values, 'glassColor') : '#dcebea';
  const face = d / 2;
  const knobAt = (x: number, y: number): Part =>
    rod([x, y, face + KNOB.reach / 2], KNOB.diameter, KNOB.reach, knob, 'handle', 'z', METAL);
  const towardsMiddle = (c: number) => (c + 0.5 < columns / 2 ? 1 : c + 0.5 > columns / 2 ? -1 : 1);
  for (let r = 0; r < rows; r++) {
    const kind = insertOfRow(r, inserts);
    if (kind === 'open') continue;
    for (let c = 0; c < columns; c++) {
      const [x, y] = [cellX(c), cellY(r)];
      if (kind === 'glass') {
        parts.push(
          box([x, y, face - CUBE_GLASS / 2], [cw, ch, CUBE_GLASS], glass, 'glass', glassOf()),
          box([x, y, 0], [cw, CUBE_GLASS, d - 0.04], glass, 'glass', glassOf()),
          knobAt(x - towardsMiddle(c) * (cw / 2 - 0.03), y),
        );
        continue;
      }
      const depth = d - 0.02 - INSERT;
      parts.push(
        box(
          [x, y, face - INSERT - depth / 2],
          [cw, ch, depth],
          shade(color, -0.06),
          'body',
          LACQUER,
        ),
      );
      const fronts = kind === 'drawers' ? 2 : 1;
      const fh = (ch - (fronts - 1) * GAP) / fronts;
      for (let i = 0; i < fronts; i++) {
        const fy = y + ch / 2 - fh / 2 - i * (fh + GAP);
        parts.push(box([x, fy, face - INSERT / 2], [cw, fh, INSERT], color, 'leaf', LACQUER));
        if (fh < KNOB.room) continue;
        parts.push(
          kind === 'drawers' ? knobAt(x, fy) : knobAt(x + towardsMiddle(c) * (cw / 2 - 0.035), fy),
        );
      }
    }
  }
  return parts;
}
