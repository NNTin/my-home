import {
  formatPath,
  HomeModel,
  wallLength,
  type Opening,
  type Room,
  type Wall,
} from './home-model';
import { validRoomOutline } from './layout';
import {
  alongWalls,
  axesOf,
  onWall,
  outlineWinding,
  placeOnWall,
  SLACK_M,
  vec,
} from './layout-geometry';
import { LAYOUT_LIMITS, type LayoutOperationIssue } from './layout-operations';
import { distanceToSegment, dot, length, pointInPolygon, sub, type Vec2 } from './plan-maths';

type Touched = ReadonlyMap<string, number>;
type Report = (id: string, path: string, message: string, operation?: number) => void;

const byId = <T extends { id: string }>(items: readonly T[]) =>
  new Map(items.map((i) => [i.id, i]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const edges = (points: Vec2[]) =>
  points.map((p, i): [Vec2, Vec2] => [p, points[(i + 1) % points.length] ?? p]);

function fixedGeometry(before: HomeModel, after: HomeModel, report: Report) {
  if (!same(before.building.footprint, after.building.footprint))
    report(before.building.id, 'building.footprint', 'The footprint is surveyed and fixed');
  const next = byId(after.walls);
  for (const wall of before.walls) {
    const moved = next.get(wall.id);
    if (wall.kind !== 'exterior' || !moved) continue;
    const keys = ['kind', 'start', 'end', 'thickness', 'height', 'levelId'] as const;
    if (keys.some((key) => !same(wall[key], moved[key])))
      report(wall.id, `walls.${wall.id}`, `Exterior wall "${wall.id}" is surveyed and fixed`);
  }
}

function wallShapes(before: HomeModel, after: HomeModel, touched: Touched, report: Report) {
  const previous = byId(before.walls);
  for (const wall of after.walls) {
    const was = previous.get(wall.id);
    if (!was || !touched.has(wall.id)) continue;
    const path = `walls.${wall.id}`;
    if (wallLength(wall) < LAYOUT_LIMITS.wallLength && wallLength(was) >= LAYOUT_LIMITS.wallLength)
      report(
        wall.id,
        path,
        `Wall "${wall.id}" would be shorter than ${LAYOUT_LIMITS.wallLength} m`,
      );
    if (dot(axesOf(wall).along, axesOf(was).along) <= 0)
      report(wall.id, path, `Wall "${wall.id}" would turn round`);
    const { min, max } = LAYOUT_LIMITS.wallThickness;
    const thickness = wall.thickness.value;
    if (thickness !== was.thickness.value && (thickness < min || thickness > max))
      report(wall.id, `${path}.thickness`, `A wall is ${min}–${max} m thick`);
  }
}

function touching(model: HomeModel) {
  const result = new Map<string, Set<string>>();
  for (const wall of model.walls) {
    const level = model.walls.filter((w) => w.levelId === wall.levelId && w.id !== wall.id);
    for (const [end, point] of [
      ['start', wall.start],
      ['end', wall.end],
    ] as const) {
      const ids = level.filter((other) => onWall(vec(point), other)).map(({ id }) => id);
      result.set(`${wall.id}:${end}`, new Set(ids));
    }
  }
  return result;
}

function junctions(before: HomeModel, after: HomeModel, report: Report) {
  const was = touching(before);
  const now = touching(after);
  for (const [key, ids] of was) {
    const [wallId = ''] = key.split(':');
    const kept = now.get(key);
    const lost = [...ids].find(
      (id) => kept && !kept.has(id) && after.walls.some((w) => w.id === id),
    );
    if (lost)
      report(wallId, `walls.${wallId}`, `Wall "${wallId}" would come loose from wall "${lost}"`);
  }
}

const supported = ([a, b]: [Vec2, Vec2], walls: readonly Wall[], footprint: Vec2[]) =>
  [0.1, 0.3, 0.5, 0.7, 0.9].every((t) => {
    const p: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return (
      walls.some((wall) => onWall(p, wall)) ||
      edges(footprint).some(([c, d]) => distanceToSegment(p, c, d) <= SLACK_M)
    );
  });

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

function rooms(before: HomeModel, after: HomeModel, touched: Touched, report: Report) {
  const previous = byId(before.rooms);
  for (const room of after.rooms) {
    const was = previous.get(room.id);
    if (!was || !touched.has(room.id)) continue;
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

function openingSpan(opening: Opening) {
  return [opening.offset.value, opening.offset.value + opening.width.value] as const;
}

function abutments(wall: Wall, model: HomeModel) {
  return model.walls
    .filter((w) => w.levelId === wall.levelId && w.id !== wall.id)
    .flatMap((w) =>
      [w.start, w.end].flatMap((p) => {
        const { along, across } = placeOnWall(vec(p), wall);
        if (Math.abs(across) > wall.thickness.value / 2 + w.thickness.value / 2 + SLACK_M)
          return [];
        if (!onWall(vec(p), wall, 0)) return [];
        return [[along - w.thickness.value / 2, along + w.thickness.value / 2] as const];
      }),
    );
}

const crosses = (a: readonly [number, number], b: readonly [number, number]) =>
  a[0] < b[1] - 0.001 && b[0] < a[1] - 0.001;

function openingFits(opening: Opening, model: HomeModel) {
  const wall = model.walls.find(({ id }) => id === opening.wallId);
  if (!wall) return [`Opening "${opening.id}" has no wall`];
  const span = openingSpan(opening);
  const problems: string[] = [];
  if (span[0] < -0.001 || span[1] > wallLength(wall) + 0.001)
    problems.push(`Opening "${opening.id}" would reach past the end of wall "${wall.id}"`);
  if (opening.sill.value + opening.height.value > wall.height.value + 0.001)
    problems.push(`Opening "${opening.id}" would be taller than wall "${wall.id}"`);
  for (const other of model.openings)
    if (other.id !== opening.id && other.wallId === wall.id && crosses(span, openingSpan(other)))
      problems.push(`Opening "${opening.id}" would overlap opening "${other.id}"`);
  if (abutments(wall, model).some((junction) => crosses(span, junction)))
    problems.push(`Opening "${opening.id}" would run into a wall that meets "${wall.id}"`);
  return problems;
}

function openingSizes(opening: Opening, was: Opening | undefined, report: Report) {
  const limits = [
    ['width', LAYOUT_LIMITS.openingWidth],
    ['height', LAYOUT_LIMITS.openingHeight],
    ['sill', LAYOUT_LIMITS.openingSill],
  ] as const;
  for (const [key, { min, max }] of limits) {
    const value = opening[key].value;
    if (was && value === was[key].value) continue;
    if (value < min || value > max)
      report(opening.id, `openings.${opening.id}.${key}`, `An opening's ${key} is ${min}–${max} m`);
  }
}

function levelOperations(after: HomeModel, touched: Touched) {
  const levels = new Map<string, number>();
  const levelOf = new Map<string, string>([
    ...after.walls.map((w): [string, string] => [w.id, w.levelId]),
    ...after.rooms.map((r): [string, string] => [r.id, r.levelId]),
  ]);
  for (const o of after.openings) {
    const level = levelOf.get(o.wallId);
    if (level) levelOf.set(o.id, level);
  }
  for (const [id, operation] of touched) {
    const level = levelOf.get(id);
    if (level) levels.set(level, Math.max(operation, levels.get(level) ?? operation));
  }
  return { levels, levelOf };
}

function openings(before: HomeModel, after: HomeModel, touched: Touched, report: Report) {
  const previous = byId(before.openings);
  const { levels, levelOf } = levelOperations(after, touched);
  for (const opening of after.openings) {
    const level = levelOf.get(opening.id);
    const operation = level === undefined ? undefined : levels.get(level);
    if (operation === undefined) continue;
    const was = previous.get(opening.id);
    openingSizes(opening, was, report);
    const old = new Set(was ? openingFits(was, before) : []);
    const blame = touched.get(opening.id) ?? touched.get(opening.wallId) ?? operation;
    for (const problem of openingFits(opening, after))
      if (!old.has(problem)) report(opening.id, `openings.${opening.id}`, problem, blame);
  }
}

function idAt(model: HomeModel, path: readonly PropertyKey[]) {
  const [collection, index] = path;
  if (typeof index !== 'number') return '';
  const lists: Record<string, readonly { id: string }[]> = {
    rooms: model.rooms,
    walls: model.walls,
    openings: model.openings,
  };
  return (typeof collection === 'string' && lists[collection]?.[index]?.id) || '';
}

function modelRules(after: HomeModel, report: Report) {
  const parsed = HomeModel.safeParse(after);
  if (parsed.success) return;
  for (const issue of parsed.error.issues)
    report(idAt(after, issue.path), formatPath(issue.path), issue.message);
}

export function checkLayout(
  before: HomeModel,
  after: HomeModel,
  touched: Touched,
): LayoutOperationIssue[] {
  const issues: LayoutOperationIssue[] = [];
  const report: Report = (id, path, message, blamed) => {
    const operation = blamed ?? touched.get(id) ?? null;
    if (!issues.some((i) => i.path === path && i.message === message))
      issues.push({ operation, ...(id ? { id } : {}), path, message });
  };
  fixedGeometry(before, after, report);
  wallShapes(before, after, touched, report);
  junctions(before, after, report);
  rooms(before, after, touched, report);
  openings(before, after, touched, report);
  if (!issues.length) modelRules(after, report);
  return issues;
}
