import type { Vec2, Vec3 } from '../../geom/types';
import { sheet } from '../parts';
import type { Part } from '../types';
import type { WindowLayout } from './windowLayout';

export const CURTAIN_TRANSMITTANCE = 0.35;
const EDGE = 0.05;

const within = (v: number, half: number) =>
  Math.min(1, Math.max(0, (half - Math.abs(v)) / EDGE + 0.5));

export const curtainFront = (
  rows: Vec3[][],
  uvs: Vec2[][],
  color: string,
  { w, h, fabric }: Pick<WindowLayout, 'w' | 'h' | 'fabric'>,
): Part =>
  sheet(
    rows,
    uvs,
    color,
    'curtain',
    { ...fabric, backlit: true },
    rows.map((row) =>
      row.map(([x, y]) => CURTAIN_TRANSMITTANCE * within(x, w / 2) * within(y, h / 2)),
    ),
  );
