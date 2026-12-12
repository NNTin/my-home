import type { HomeModel, Room, Wall } from './home-model';
import {
  alongWalls,
  onWall,
  outlineWinding,
  SLACK_M,
  validRoomOutline,
  vec,
} from './layout-geometry';
import { LAYOUT_LIMITS } from './layout-operations';
import { distanceToSegment, length, pointInPolygon, sub, type Vec2 } from './plan-maths';

export type Touched = ReadonlyMap<string, number>;
export type Report = (id: string, path: string, message: string, operation?: number) => void;

const byId = <T extends { id: string }>(items: readonly T[]) =>
  new Map(items.map((i) => [i.id, i]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const edges = (points: Vec2[]) =>
  points.map((p, i): [Vec2, Vec2] => [p, points[(i + 1) % points.length] ?? p]);

const SAMPLES = [0.1, 0.3, 0.5, 0.7, 0.9];
const sample = ([a, b]: [Vec2, Vec2], t: number): Vec2 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
const supportedAt = (p: Vec2, walls: readonly Wall[], footprint: Vec2[]) =>
  walls.some((wall) => onWall(p, wall)) ||
  edges(footprint).some(([c, d]) => distanceToSegment(p, c, d) <= SLACK_M);
const supported = (edge: [Vec2, Vec2], walls: readonly Wall[], footprint: Vec2[]) =>
  SAMPLES.every((t) => supportedAt(sample(edge, t), walls, footprint));

function strictlyInside(points: Vec2[], other: Vec2[]) {
  const probes = [
    ...points,
    ...edges(points).map(([a, b]): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]),
  ];
  return probes.some(
    (p) =>
      pointInPolygon(p, other) &&
      edges(other).every(([c, d]) => distanceToSegment(p, c, d) > 0.005),
  );
}

const overlapping = (a: Room, b: Room) =>
  strictlyInside(a.outline.map(vec), b.outline.map(vec)) ||
  strictlyInside(b.outline.map(vec), a.outline.map(vec));

function roomShape(room: Room, was: Room, report: Report) {
  const path = `rooms.${room.id}.outline`;
  const points = room.outline.map(vec);
  if (
    !validRoomOutline(room.outline) ||
    outlineWinding(points) !== outlineWinding(was.outline.map(vec))
  )
    return report(room.id, path, `Room "${room.id}" would fold over itself`);
  const old = edges(was.outline.map(vec));
  edges(points).forEach(([a, b], i) => {
    const [c, d] = old[i] ?? [a, b];
    if (length(sub(b, a)) < LAYOUT_LIMITS.roomEdge && length(sub(d, c)) >= LAYOUT_LIMITS.roomEdge)
      report(
        room.id,
        path,
        `Room "${room.id}" would have a side shorter than ${LAYOUT_LIMITS.roomEdge} m`,
      );
  });
}

function roomBoundaries(
  room: Room,
  was: Room,
  before: HomeModel,
  after: HomeModel,
  report: Report,
) {
  const wallsOf = (model: HomeModel) => model.walls.filter((w) => w.levelId === room.levelId);
  const oldEdges = edges(was.outline.map(vec));
  const footprint = (model: HomeModel) => model.building.footprint.map(vec);
  edges(room.outline.map(vec)).forEach((edge, i) => {
    const old = oldEdges[i];
    if (!old || !supported(old, wallsOf(before), footprint(before))) return;
    if (!supported(edge, wallsOf(after), footprint(after)))
      report(
        room.id,
        `rooms.${room.id}.outline`,
        `A side of room "${room.id}" would leave its wall`,
      );
  });
}

function exteriorSides(room: Room, was: Room, before: HomeModel, report: Report) {
  const fixed = before.walls.filter((w) => w.levelId === room.levelId && w.kind === 'exterior');
  const now = edges(room.outline.map(vec));
  edges(was.outline.map(vec)).forEach(([a, b], i) => {
    const [c, d] = now[i] ?? [a, b];
    if (same([a, b], [c, d]) || !alongWalls(a, b, fixed) || alongWalls(c, d, fixed)) return;
    report(
      room.id,
      `rooms.${room.id}.outline`,
      `A side of room "${room.id}" would leave the exterior wall it lies on`,
    );
  });
}

const lying = ([a, b]: [Vec2, Vec2], [c, d]: [Vec2, Vec2]) =>
  [a, b].every((p) => distanceToSegment(p, c, d) <= SLACK_M);

function reshapedRoom(room: Room, before: HomeModel, after: HomeModel, report: Report) {
  const path = `rooms.${room.id}.outline`;
  if (!validRoomOutline(room.outline))
    return report(room.id, path, `Room "${room.id}" would fold over itself`);
  const level = (model: HomeModel) => model.walls.filter((w) => w.levelId === room.levelId);
  const footprint = (model: HomeModel) => model.building.footprint.map(vec);
  const old = before.rooms
    .filter((r) => r.levelId === room.levelId)
    .flatMap((r) => edges(r.outline.map(vec)));
  for (const edge of edges(room.outline.map(vec))) {
    const source = old.find((was) => lying(edge, was));
    const short = length(sub(edge[1], edge[0])) < LAYOUT_LIMITS.roomEdge;
    if (short && (!source || length(sub(source[1], source[0])) >= LAYOUT_LIMITS.roomEdge))
      report(
        room.id,
        path,
        `Room "${room.id}" would have a side shorter than ${LAYOUT_LIMITS.roomEdge} m`,
      );
    const leaves = source
      ? supported(source, level(before), footprint(before)) &&
        !supported(edge, level(after), footprint(after))
      : SAMPLES.map((t) => sample(edge, t)).some(
          (p) =>
            (!old.some(([c, d]) => distanceToSegment(p, c, d) <= SLACK_M) ||
              supportedAt(p, level(before), footprint(before))) &&
            !supportedAt(p, level(after), footprint(after)),
        );
    if (leaves) report(room.id, path, `A side of room "${room.id}" would leave its wall`);
  }
}

export function rooms(
  before: HomeModel,
  after: HomeModel,
  touched: Touched,
  report: Report,
  reshaped: ReadonlySet<string>,
) {
  const previous = byId(before.rooms);
  for (const room of after.rooms) {
    const was = previous.get(room.id);
    if (!touched.has(room.id)) continue;
    if (!was || reshaped.has(room.id) || was.outline.length !== room.outline.length) {
      reshapedRoom(room, before, after, report);
      for (const other of after.rooms) {
        if (other.id === room.id || other.levelId !== room.levelId) continue;
        const otherWas = previous.get(other.id);
        const already = was && otherWas && overlapping(was, otherWas);
        if (!already && overlapping(room, other))
          report(
            room.id,
            `rooms.${room.id}.outline`,
            `Room "${room.id}" would overlap room "${other.id}"`,
          );
      }
      continue;
    }
    roomShape(room, was, report);
    exteriorSides(room, was, before, report);
    roomBoundaries(room, was, before, after, report);
    for (const other of after.rooms) {
      const otherWas = previous.get(other.id);
      if (other.id === room.id || other.levelId !== room.levelId || !otherWas) continue;
      if (overlapping(room, other) && !overlapping(was, otherWas))
        report(
          room.id,
          `rooms.${room.id}.outline`,
          `Room "${room.id}" would overlap room "${other.id}"`,
        );
    }
  }
}
