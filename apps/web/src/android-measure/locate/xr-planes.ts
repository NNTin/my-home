import type { PlaneLine } from './plane-spans';

const EVERY_MS = 500;

export interface SeenPlane {
  orientation: string;
  lastChangedTime: number;
  polygon: readonly { x: number; z: number }[];
}

type Line = PlaneLine | { kind: 'plane-gone'; id: number };

const mm = (value: number) => Math.round(value * 1000) / 1000;

export function planeLine(
  id: number,
  matrix: ArrayLike<number>,
  polygon: SeenPlane['polygon'],
): PlaneLine {
  const m = (index: number) => matrix[index] ?? 0;
  const placed = (x: number, z: number): [number, number, number] => [
    mm(m(0) * x + m(8) * z + m(12)),
    mm(m(1) * x + m(9) * z + m(13)),
    mm(m(2) * x + m(10) * z + m(14)),
  ];
  return {
    kind: 'plane',
    id,
    origin: placed(0, 0),
    normal: [mm(m(4)), mm(m(5)), mm(m(6))],
    polygon: polygon.map(({ x, z }) => placed(x, z)),
  };
}

export function planeWatch<Plane extends SeenPlane>(
  record: (line: Line) => void,
  matrixOf: (plane: Plane) => ArrayLike<number> | null,
) {
  const known = new Map<Plane, { id: number; changed: number; at: number }>();
  let next = 0;
  return (planes: Iterable<Plane>, now: number) => {
    const present = new Set<Plane>();
    for (const plane of planes) {
      if (plane.orientation !== 'vertical') continue;
      present.add(plane);
      const seen = known.get(plane);
      if (seen && (seen.changed === plane.lastChangedTime || now - seen.at < EVERY_MS)) continue;
      const matrix = matrixOf(plane);
      if (!matrix) continue;
      const id = seen?.id ?? next++;
      known.set(plane, { id, changed: plane.lastChangedTime, at: now });
      record(planeLine(id, matrix, plane.polygon));
    }
    for (const [plane, { id }] of known) {
      if (present.has(plane)) continue;
      known.delete(plane);
      record({ kind: 'plane-gone', id });
    }
  };
}
