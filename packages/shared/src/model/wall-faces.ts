import { z } from 'zod';
import { NonNegativeDimension, PositiveDimension, WallId } from './dimensions';
import { FinishUse } from './finish-use';
import { pointInPolygon, type Vec2 } from './plan-maths';

export const WallFaceFinish = z
  .strictObject({
    wallId: WallId,
    from: NonNegativeDimension.optional(),
    to: PositiveDimension.optional(),
    finish: FinishUse,
    upTo: PositiveDimension.optional(),
    above: FinishUse.optional(),
  })
  .meta({
    id: 'WallFaceFinish',
    description:
      'The finish of one wall face of a room, or of a stretch of it: "from" and "to" are metres along the wall from its start, like an opening\'s offset. With "upTo" the finish is a band that stops at that height above the floor; "above" is the finish over it (the room\'s "walls" when omitted).',
  });
export type WallFaceFinish = z.infer<typeof WallFaceFinish>;

export const RoomFinishUses = z.strictObject({
  floor: FinishUse.optional(),
  walls: FinishUse.optional(),
  ceiling: FinishUse.optional(),
  faces: z.array(WallFaceFinish).max(50).optional(),
});

export const FACE_PROBE = 0.05;
const FACE_MIN = 1e-3;

interface WallLine {
  start: { x: { value: number }; z: { value: number } };
  end: { x: { value: number }; z: { value: number } };
  thickness: { value: number };
}

export interface FaceBorder {
  side: 1 | -1;
  from: number;
  to: number;
}

export function roomBorders(wall: WallLine, outline: readonly Vec2[]): FaceBorder[] {
  const [sx, sz] = [wall.start.x.value, wall.start.z.value];
  const length = Math.hypot(wall.end.x.value - sx, wall.end.z.value - sz);
  if (length < FACE_MIN) return [];
  const [dx, dz] = [(wall.end.x.value - sx) / length, (wall.end.z.value - sz) / length];
  const corners = outline
    .map(([x, z]) => (x - sx) * dx + (z - sz) * dz)
    .filter((t) => t > FACE_MIN && t < length - FACE_MIN)
    .sort((a, b) => a - b);
  const stops = [0, ...corners, length];
  const borders: FaceBorder[] = [];
  for (const side of [1, -1] as const) {
    const reach = side * (wall.thickness.value / 2 + FACE_PROBE);
    stops.slice(1).forEach((to, i) => {
      const from = stops[i] ?? 0;
      if (to - from < FACE_MIN) return;
      const mid = (from + to) / 2;
      if (pointInPolygon([sx + dx * mid - dz * reach, sz + dz * mid + dx * reach], [...outline]))
        borders.push({ side, from, to });
    });
  }
  return borders;
}

interface FaceWall extends WallLine {
  id: string;
  levelId: string;
  height: { value: number };
}

interface FaceRoom {
  id: string;
  levelId: string;
  finishes?: { faces?: readonly WallFaceFinish[] | undefined } | undefined;
  outline: readonly { x: { value: number }; z: { value: number } }[];
}

const fmt = (n: number) => `${Math.round(n * 1000) / 1000} m`;

type Issue = (path: (string | number)[], message: string) => void;

function checkFace(
  face: WallFaceFinish,
  room: FaceRoom,
  wall: FaceWall | undefined,
  path: (string | number)[],
  issue: Issue,
): [number, number] | undefined {
  if (face.above && !face.upTo) {
    issue([...path, 'above'], 'A finish above needs "upTo": the height the band stops at');
  }
  if (!wall || wall.levelId !== room.levelId) {
    issue(
      [...path, 'wallId'],
      `Room "${room.id}" names wall "${face.wallId}", which is not a wall of its level`,
    );
    return undefined;
  }
  const length = Math.hypot(
    wall.end.x.value - wall.start.x.value,
    wall.end.z.value - wall.start.z.value,
  );
  const [from, to] = [face.from?.value ?? 0, face.to?.value ?? length];
  if (to > length + FACE_MIN) {
    issue(
      [...path, 'to'],
      `The stretch ends at ${fmt(to)} but wall "${wall.id}" is ${fmt(length)} long`,
    );
    return undefined;
  }
  if (to - from < FACE_MIN) {
    issue([...path, 'from'], `The stretch starts at ${fmt(from)} and ends at ${fmt(to)}`);
    return undefined;
  }
  if (face.upTo && face.upTo.value >= wall.height.value) {
    issue(
      [...path, 'upTo'],
      `The band stops at ${fmt(face.upTo.value)} but wall "${wall.id}" is ${fmt(wall.height.value)} high`,
    );
  }
  const outline = room.outline.map((p): Vec2 => [p.x.value, p.z.value]);
  const borders = roomBorders(wall, outline);
  if (!borders.some((b) => Math.min(b.to, to) - Math.max(b.from, from) > FACE_MIN)) {
    issue(
      [...path, 'wallId'],
      `Wall "${wall.id}" has no face in room "${room.id}"` +
        (borders.length ? ` between ${fmt(from)} and ${fmt(to)}` : ''),
    );
    return undefined;
  }
  return [from, to];
}

export function checkWallFaces(
  room: FaceRoom,
  walls: readonly FaceWall[],
  path: (string | number)[],
  issue: Issue,
  checkUse: (use: FinishUse | undefined, path: (string | number)[]) => void,
) {
  const taken = new Map<string, [number, number][]>();
  (room.finishes?.faces ?? []).forEach((face, i) => {
    const at = [...path, 'faces', i];
    checkUse(face.finish, [...at, 'finish']);
    checkUse(face.above, [...at, 'above']);
    const stretch = checkFace(
      face,
      room,
      walls.find((w) => w.id === face.wallId),
      at,
      issue,
    );
    if (!stretch) return;
    const others = taken.get(face.wallId) ?? [];
    if (
      others.some(([from, to]) => Math.min(to, stretch[1]) - Math.max(from, stretch[0]) > FACE_MIN)
    )
      issue(at, `Two finishes of room "${room.id}" overlap on wall "${face.wallId}"`);
    taken.set(face.wallId, [...others, stretch]);
  });
}
