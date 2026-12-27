import type { DimensionSource, HomeModel, Point, Vec2 } from '@my-home/shared';

export interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  weight: number;
  featureId?: string;
  levelId?: string;
  face?: -1 | 1;
}

export interface KnownPoint {
  x: number;
  z: number;
}

export interface ModeledDoor extends Segment {
  id: string;
  wallId: string;
  halfThickness: number;
}

export interface LocateMap {
  segments: Segment[];
  scored: Segment[];
  known: KnownPoint[];
  recovery?: {
    levelId: string;
    areas: Vec2[][];
    names?: string[];
    pathWalls?: Segment[];
    doors?: ModeledDoor[];
    objects?: Segment[];
  };
}

export const SOURCE_WEIGHT: Readonly<Record<DimensionSource, number>> = {
  measured: 1,
  geodata: 0.8,
  'estimated-from-photo': 0.5,
  mock: 0.5,
  designed: 0,
};

const SEE_THROUGH_FENCES = new Set(['chain-link', 'trellis']);
const MIN_PIECE_M = 0.1;
const DOOR_TOLERANCE_M = 0.38;
export const SCORED_MIN_M = 1;

const weightOf = (point: Point) => SOURCE_WEIGHT[point.x.source];

function cut(length: number, gaps: readonly (readonly [number, number])[]): [number, number][] {
  const pieces: [number, number][] = [];
  let from = 0;
  for (const [start, end] of [...gaps].sort((a, b) => a[0] - b[0])) {
    if (start > from) pieces.push([from, Math.min(start, length)]);
    from = Math.max(from, end);
  }
  if (from < length) pieces.push([from, length]);
  return pieces.filter(([a, b]) => b - a >= MIN_PIECE_M);
}

function polyline(
  featureId: string,
  points: readonly Point[],
  weight: number,
  closed: boolean,
  skip: ReadonlySet<number>,
): Segment[] {
  const segments: Segment[] = [];
  const count = closed ? points.length : points.length - 1;
  for (let index = 0; index < count; index++) {
    if (skip.has(index)) continue;
    const a = points[index]!;
    const b = points[(index + 1) % points.length]!;
    segments.push({
      ax: a.x.value,
      az: a.z.value,
      bx: b.x.value,
      bz: b.z.value,
      weight,
      featureId,
    });
  }
  return segments;
}

function isDoor(opening: HomeModel['openings'][number]) {
  return opening.type === 'door' || opening.type === 'french-door';
}

function modeledDoors(home: HomeModel, levelId: string): ModeledDoor[] {
  const walls = new Map(
    home.walls.filter((wall) => wall.levelId === levelId).map((w) => [w.id, w]),
  );
  return home.openings.filter(isDoor).flatMap((door) => {
    const wall = walls.get(door.wallId);
    if (!wall) return [];
    const { x, z } = wall.start;
    const dx = wall.end.x.value - x.value;
    const dz = wall.end.z.value - z.value;
    const length = Math.hypot(dx, dz);
    if (length < MIN_PIECE_M) return [];
    const from = Math.max(0, door.offset.value) / length;
    const to = Math.min(length, door.offset.value + door.width.value) / length;
    if ((to - from) * length < MIN_PIECE_M) return [];
    return [
      {
        id: door.id,
        wallId: wall.id,
        ax: x.value + dx * from,
        az: z.value + dz * from,
        bx: x.value + dx * to,
        bz: z.value + dz * to,
        halfThickness: wall.thickness.value / 2,
        weight: weightOf(wall.start),
      },
    ];
  });
}

function pathPieces(
  home: HomeModel,
  wall: HomeModel['walls'][number],
  length: number,
  ux: number,
  uz: number,
): Segment[] {
  const doors = home.openings
    .filter((opening) => opening.wallId === wall.id && isDoor(opening))
    .map(
      (opening) =>
        [
          Math.max(0, opening.offset.value - DOOR_TOLERANCE_M),
          Math.min(length, opening.offset.value + opening.width.value + DOOR_TOLERANCE_M),
        ] as const,
    );
  const { x, z } = wall.start;
  return cut(length, doors).map(([from, to]) => ({
    ax: x.value + ux * from,
    az: z.value + uz * from,
    bx: x.value + ux * to,
    bz: z.value + uz * to,
    weight: weightOf(wall.start),
    featureId: wall.id,
  }));
}

function knownFrom(segments: readonly Segment[]): KnownPoint[] {
  const known: KnownPoint[] = [];
  for (const segment of segments)
    for (const point of [
      { x: segment.ax, z: segment.az },
      { x: segment.bx, z: segment.bz },
    ])
      if (!known.some((seen) => Math.hypot(seen.x - point.x, seen.z - point.z) < 0.05))
        known.push(point);
  return known;
}

export function locateMap(
  home: HomeModel,
  levelId: string | undefined,
  scoredMinM = SCORED_MIN_M,
): LocateMap {
  const segments: Segment[] = [];
  const pathWalls: Segment[] = [];
  for (const wall of home.walls) {
    if (wall.levelId !== levelId && wall.kind !== 'exterior') continue;
    const ax = wall.start.x.value;
    const az = wall.start.z.value;
    const dx = wall.end.x.value - ax;
    const dz = wall.end.z.value - az;
    const length = Math.hypot(dx, dz);
    if (length < MIN_PIECE_M) continue;
    const ux = dx / length;
    const uz = dz / length;
    const half = wall.thickness.value / 2;
    const gaps = home.openings
      .filter((opening) => opening.wallId === wall.id)
      .map(
        (opening) => [opening.offset.value, opening.offset.value + opening.width.value] as const,
      );
    const weight = weightOf(wall.start);
    if (wall.levelId === levelId) pathWalls.push(...pathPieces(home, wall, length, ux, uz));
    for (const side of [-1, 1] as const) {
      const ox = -uz * half * side;
      const oz = ux * half * side;
      for (const [from, to] of cut(length, gaps))
        segments.push({
          ax: ax + ux * from + ox,
          az: az + uz * from + oz,
          bx: ax + ux * to + ox,
          bz: az + uz * to + oz,
          weight,
          featureId: wall.id,
          levelId: wall.levelId,
          face: side,
        });
    }
  }
  for (const fence of home.fences ?? []) {
    if (SEE_THROUGH_FENCES.has(fence.kind)) continue;
    segments.push(...polyline(fence.id, fence.path, weightOf(fence.path[0]!), false, new Set()));
  }
  for (const building of home.outbuildings ?? [])
    segments.push(
      ...polyline(
        building.id,
        building.footprint,
        weightOf(building.footprint[0]!),
        true,
        new Set(building.openEdges ?? []),
      ),
    );
  const known = knownFrom(segments);
  const scored = scoredSegments(segments, scoredMinM);
  const rooms = home.rooms.filter((room) => room.levelId === levelId);
  const areas = rooms.map((room) =>
    room.outline.map((point): Vec2 => [point.x.value, point.z.value]),
  );
  const recovery =
    levelId && areas.length > 0
      ? {
          levelId,
          areas,
          names: rooms.map((room) => room.name),
          pathWalls,
          doors: modeledDoors(home, levelId),
        }
      : undefined;
  return { segments, scored, known, ...(recovery && { recovery }) };
}

export const scoredSegments = (segments: readonly Segment[], minM: number) =>
  segments.filter((s) => Math.hypot(s.bx - s.ax, s.bz - s.az) >= minM);

export function nearestKnown(
  known: readonly KnownPoint[],
  x: number,
  z: number,
): { point: KnownPoint; distance: number } | null {
  let best: { point: KnownPoint; distance: number } | null = null;
  for (const point of known) {
    const distance = Math.hypot(point.x - x, point.z - z);
    if (!best || distance < best.distance) best = { point, distance };
  }
  return best;
}
