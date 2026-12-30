import type { ParamValues } from '../catalog/params';
import type { CatalogType } from '../catalog/types';
import { COLLISION_TOLERANCE } from './collision';
import { add, pointInPolygon, rectangle, transform, type Vec2 } from './plan-maths';

export interface PlacedCell {
  polygon: Vec2[];
  bottom: number;
  top: number;
}

interface CellHolder {
  cells: PlacedCell[];
}

interface StandingPiece {
  parts: Vec2[][];
  bottom: number;
  top: number;
}

export const placedCells = (
  type: Pick<CatalogType, 'cells'>,
  values: ParamValues,
  piece: { rotationY: number; mounting?: string | undefined },
  center: Vec2,
  bottom: number,
): PlacedCell[] =>
  (piece.mounting === 'ceiling' ? [] : (type.cells?.(values) ?? [])).map((cell) => ({
    polygon: transform(
      rectangle(cell.width, cell.depth).map((p) => add(p, cell.center)),
      center,
      piece.rotationY,
    ),
    bottom: bottom + cell.floor,
    top: bottom + cell.floor + cell.height,
  }));

const withinInPlan = (piece: StandingPiece, cell: PlacedCell) =>
  piece.parts.every((part) =>
    part.every((p) => pointInPolygon(p, cell.polygon, COLLISION_TOLERANCE)),
  );

export const cellAround = (holder: CellHolder, piece: StandingPiece, tolerance: number) =>
  holder.cells.find(
    (c) => piece.bottom >= c.bottom - tolerance && piece.bottom < c.top && withinInPlan(piece, c),
  );

export const fitsInACell = (piece: StandingPiece, holder: CellHolder) =>
  holder.cells.some(
    (c) =>
      piece.bottom >= c.bottom - COLLISION_TOLERANCE &&
      piece.top <= c.top + COLLISION_TOLERANCE &&
      withinInPlan(piece, c),
  );

export const oneInTheOther = (a: StandingPiece & CellHolder, b: StandingPiece & CellHolder) =>
  fitsInACell(a, b) || fitsInACell(b, a);

export const cellFloors = (holder: CellHolder) =>
  holder.cells.map((c) => ({ top: c.bottom, polygon: c.polygon }));
