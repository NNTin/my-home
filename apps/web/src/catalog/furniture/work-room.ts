import type { ParamValues } from '@my-home/shared';
import type { Vec3 } from '../../geom/types';
import { BOARD, GLASS, LACQUER, METAL } from '../cabinet';
import { box, colorParam, numberParam, rod, shade } from '../parts';
import type { Part, PartMaterial, PieceEmitter } from '../types';
import { sizeOf } from './size';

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

export interface CubeInserts {
  glass: number;
  drawers: number;
  doors: number;
}

export const NO_INSERTS: CubeInserts = { glass: 0, drawers: 0, doors: 0 };

const FRAME = 0.035;
const DIVIDER = 0.015;
const INSERT = 0.018;
const KNOB = { diameter: 0.022, reach: 0.016, room: 0.06 };

export function cubeInserts(values: ParamValues): CubeInserts {
  const whole = (key: string) => Math.max(0, Math.round(numberParam(values, key)));
  return { glass: whole('glassRows'), drawers: whole('drawerRows'), doors: whole('doorRows') };
}

export function insertOfRow(row: number, inserts: CubeInserts): keyof CubeInserts | 'open' {
  if (row < inserts.glass) return 'glass';
  if (row < inserts.glass + inserts.drawers) return 'drawers';
  if (row < inserts.glass + inserts.drawers + inserts.doors) return 'doors';
  return 'open';
}

export function cubeTower(values: ParamValues, inserts: CubeInserts): Part[] {
  const { width: w, depth: d, height: h } = sizeOf(values);
  const color = colorParam(values, 'color');
  const columns = Math.max(1, Math.round(numberParam(values, 'columns')));
  const rows = Math.max(1, Math.round(numberParam(values, 'rows')));
  const frame = Math.min(FRAME, w / (4 * columns), h / (4 * rows));
  const cw = (w - 2 * frame - (columns - 1) * DIVIDER) / columns;
  const ch = (h - 2 * frame - (rows - 1) * DIVIDER) / rows;
  const board = (center: Vec3, size: Vec3, tone = color) =>
    box(center, size, tone, 'board', LACQUER);
  const parts: Part[] = [
    box([-w / 2 + frame / 2, h / 2, 0], [frame, h, d], color, 'body', LACQUER),
    box([w / 2 - frame / 2, h / 2, 0], [frame, h, d], color, 'body', LACQUER),
    box([0, frame / 2, 0], [w - 2 * frame, frame, d], color, 'body', LACQUER),
    box([0, h - frame / 2, 0], [w - 2 * frame, frame, d], color, 'body', LACQUER),
  ];
  const cellX = (c: number) => -w / 2 + frame + c * (cw + DIVIDER) + cw / 2;
  const cellY = (r: number) => h - frame - r * (ch + DIVIDER) - ch / 2;
  for (let r = 1; r < rows; r++)
    parts.push(board([0, cellY(r) + ch / 2 + DIVIDER / 2, 0], [w - 2 * frame, DIVIDER, d]));
  for (let r = 0; r < rows; r++)
    for (let c = 1; c < columns; c++)
      parts.push(board([cellX(c) - cw / 2 - DIVIDER / 2, cellY(r), 0], [DIVIDER, ch, d]));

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
          box([x, y, face - 0.003], [cw, ch, 0.006], glass, 'glass', glassOf()),
          box([x, y, 0], [cw, 0.006, d - 0.04], glass, 'glass', glassOf()),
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
