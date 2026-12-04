import type { Segment } from './map';

export const FIELD_CELL_M = 0.05;
export const FIELD_REACH_M = 0.4;

export interface DistanceField {
  originX: number;
  originZ: number;
  cell: number;
  cols: number;
  rows: number;
  reach: number;
  distance: Float32Array;
  nearest: Int32Array;
}

function toSegment(px: number, pz: number, s: Segment) {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const lengthSq = dx * dx + dz * dz;
  const t =
    lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.ax) * dx + (pz - s.az) * dz) / lengthSq));
  return Math.hypot(px - (s.ax + dx * t), pz - (s.az + dz * t));
}

export function distanceField(
  segments: readonly Segment[],
  cell = FIELD_CELL_M,
  reach = FIELD_REACH_M,
): DistanceField {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const s of segments) {
    minX = Math.min(minX, s.ax, s.bx);
    maxX = Math.max(maxX, s.ax, s.bx);
    minZ = Math.min(minZ, s.az, s.bz);
    maxZ = Math.max(maxZ, s.az, s.bz);
  }
  if (segments.length === 0) {
    minX = minZ = 0;
    maxX = maxZ = 0;
  }
  const originX = minX - reach - cell;
  const originZ = minZ - reach - cell;
  const cols = Math.ceil((maxX - minX + 2 * (reach + cell)) / cell) + 1;
  const rows = Math.ceil((maxZ - minZ + 2 * (reach + cell)) / cell) + 1;
  const distance = new Float32Array(cols * rows).fill(reach);
  const nearest = new Int32Array(cols * rows).fill(-1);
  segments.forEach((s, index) => {
    const c0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - reach - originX) / cell));
    const c1 = Math.min(cols - 1, Math.ceil((Math.max(s.ax, s.bx) + reach - originX) / cell));
    const r0 = Math.max(0, Math.floor((Math.min(s.az, s.bz) - reach - originZ) / cell));
    const r1 = Math.min(rows - 1, Math.ceil((Math.max(s.az, s.bz) + reach - originZ) / cell));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const d = toSegment(originX + c * cell, originZ + r * cell, s);
        const at = r * cols + c;
        if (d < distance[at]!) {
          distance[at] = d;
          nearest[at] = index;
        }
      }
  });
  return { originX, originZ, cell, cols, rows, reach, distance, nearest };
}

export function cellAt(field: DistanceField, x: number, z: number): number {
  const c = Math.round((x - field.originX) / field.cell);
  const r = Math.round((z - field.originZ) / field.cell);
  return c < 0 || r < 0 || c >= field.cols || r >= field.rows ? -1 : r * field.cols + c;
}

export function distanceAt(field: DistanceField, x: number, z: number): number {
  const at = cellAt(field, x, z);
  return at < 0 ? field.reach : field.distance[at]!;
}

export function nearestAt(field: DistanceField, x: number, z: number): number {
  const at = cellAt(field, x, z);
  return at < 0 ? -1 : field.nearest[at]!;
}
