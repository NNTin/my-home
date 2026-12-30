import type { ParamValues } from './params';

export interface PieceCell {
  center: [number, number];
  width: number;
  depth: number;
  floor: number;
  height: number;
}

export type CellsOf = (values: ParamValues) => PieceCell[];

const numberOf = (values: ParamValues, key: string, fallback = 0) => {
  const value = values[key];
  return typeof value === 'number' ? value : fallback;
};

const whole = (values: ParamValues, key: string, least: number) =>
  Math.max(least, Math.round(numberOf(values, key)));

export const CUBE_FRAME = 0.035;
export const CUBE_DIVIDER = 0.015;
export const CUBE_GLASS = 0.006;

export interface CubeInserts {
  glass: number;
  drawers: number;
  doors: number;
}

export type CubeInsert = keyof CubeInserts | 'open';

export const NO_INSERTS: CubeInserts = { glass: 0, drawers: 0, doors: 0 };

export const cubeInserts = (values: ParamValues): CubeInserts => ({
  glass: whole(values, 'glassRows', 0),
  drawers: whole(values, 'drawerRows', 0),
  doors: whole(values, 'doorRows', 0),
});

export function insertOfRow(row: number, inserts: CubeInserts): CubeInsert {
  if (row < inserts.glass) return 'glass';
  if (row < inserts.glass + inserts.drawers) return 'drawers';
  if (row < inserts.glass + inserts.drawers + inserts.doors) return 'doors';
  return 'open';
}

export function cubeLayout(values: ParamValues) {
  const [w, d, h] = [
    numberOf(values, 'width'),
    numberOf(values, 'depth'),
    numberOf(values, 'height'),
  ];
  const columns = whole(values, 'columns', 1);
  const rows = whole(values, 'rows', 1);
  const frame = Math.min(CUBE_FRAME, w / (4 * columns), h / (4 * rows));
  const cellWidth = (w - 2 * frame - (columns - 1) * CUBE_DIVIDER) / columns;
  const cellHeight = (h - 2 * frame - (rows - 1) * CUBE_DIVIDER) / rows;
  return {
    width: w,
    depth: d,
    height: h,
    columns,
    rows,
    frame,
    cellWidth,
    cellHeight,
    cellX: (c: number) => -w / 2 + frame + c * (cellWidth + CUBE_DIVIDER) + cellWidth / 2,
    cellY: (r: number) => h - frame - r * (cellHeight + CUBE_DIVIDER) - cellHeight / 2,
  };
}

export function cubeCells(values: ParamValues, inserts: CubeInserts): PieceCell[] {
  const layout = cubeLayout(values);
  const { cellWidth: width, cellHeight: ch, depth: d } = layout;
  const cells: PieceCell[] = [];
  for (let r = 0; r < layout.rows; r++) {
    const kind = insertOfRow(r, inserts);
    if (kind === 'drawers' || kind === 'doors') continue;
    const floor = layout.cellY(r) - ch / 2;
    for (let c = 0; c < layout.columns; c++) {
      const x = layout.cellX(c);
      if (kind === 'open') {
        cells.push({ center: [x, 0], width, depth: d, floor, height: ch });
        continue;
      }
      const depth = d - CUBE_GLASS;
      const below = ch / 2 - CUBE_GLASS / 2;
      const cell = { center: [x, -CUBE_GLASS / 2] as [number, number], width, depth };
      cells.push(
        { ...cell, floor, height: below },
        { ...cell, floor: floor + ch - below, height: below },
      );
    }
  }
  return cells;
}

export const TRAY_WALL = 0.008;

export function trayCells(values: ParamValues): PieceCell[] {
  const [w, d, h] = [
    numberOf(values, 'width'),
    numberOf(values, 'depth'),
    numberOf(values, 'height'),
  ];
  const wall = Math.min(TRAY_WALL, w / 4, d / 4, h / 2);
  return [
    { center: [0, 0], width: w - 2 * wall, depth: d - 2 * wall, floor: wall, height: h - wall },
  ];
}
