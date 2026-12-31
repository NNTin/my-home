import { HomeModel, wallLength, type Opening, type Wall } from './home-model';
import { formatPath } from './issues';
import {
  axesOf,
  onWall,
  outsideWall,
  parallelWalls,
  placeOnWall,
  SAME_M,
  sameLine,
  SLACK_M,
  vec,
} from './layout-geometry';
import { LAYOUT_LIMITS, type LayoutOperationIssue } from './layout-operations';
import { add, dot, scale, type Vec2 } from './plan-maths';

import { rooms, type Report, type Touched } from './layout-rooms';

const byId = <T extends { id: string }>(items: readonly T[]) =>
  new Map(items.map((i) => [i.id, i]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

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

function meets(point: Vec2, wall: Wall, other: Wall) {
  if (!onWall(point, other)) return false;
  return !parallelWalls(wall, other) || outsideWall(point, other) <= SAME_M;
}

function touching(model: HomeModel) {
  const result = new Map<string, Set<string>>();
  for (const wall of model.walls) {
    const level = model.walls.filter((w) => w.levelId === wall.levelId && w.id !== wall.id);
    for (const [end, point] of [
      ['start', wall.start],
      ['end', wall.end],
    ] as const) {
      const ids = level.filter((other) => meets(vec(point), wall, other)).map(({ id }) => id);
      result.set(`${wall.id}:${end}`, new Set(ids));
    }
  }
  return result;
}

function junctions(before: HomeModel, after: HomeModel, touched: Touched, report: Report) {
  const was = touching(before);
  const now = touching(after);
  const walls = byId(after.walls);
  const besideKept = (wall: Wall, ids: Set<string>, kept: Set<string>) =>
    [...kept].some((id) => {
      const other = walls.get(id);
      return ids.has(id) && other !== undefined && parallelWalls(wall, other);
    });
  for (const [key, ids] of was) {
    const [wallId = ''] = key.split(':');
    const kept = now.get(key);
    const lost = [...ids].find((id) => {
      const wall = walls.get(id);
      return kept && wall && !kept.has(id) && !besideKept(wall, ids, kept);
    });
    if (lost)
      report(
        wallId,
        `walls.${wallId}`,
        `Wall "${wallId}" would come loose from wall "${lost}"`,
        touched.get(wallId) ?? touched.get(lost),
      );
  }
}

const endInside = (wall: Wall, other: Wall) =>
  [wall.start, wall.end].some(
    (point) => onWall(vec(point), other) && outsideWall(vec(point), other) < -SAME_M,
  );

function sideBySide(model: HomeModel) {
  const pairs = new Map<string, [Wall, Wall]>();
  model.walls.forEach((a, i) => {
    for (const b of model.walls.slice(i + 1)) {
      if (a.levelId !== b.levelId || !parallelWalls(a, b)) continue;
      const { across } = placeOnWall(scale(add(vec(b.start), vec(b.end)), 0.5), a);
      if (Math.abs(across) >= (a.thickness.value + b.thickness.value) / 2 - SAME_M) continue;
      const along = [b.start, b.end].map((point) => placeOnWall(vec(point), a).along);
      const overlap =
        Math.min(Math.max(...along), axesOf(a).length) - Math.max(Math.min(...along), 0);
      if (overlap > SLACK_M || endInside(a, b) || endInside(b, a))
        pairs.set(`${a.id}|${b.id}`, [a, b]);
    }
  });
  return pairs;
}

function overlaps(before: HomeModel, after: HomeModel, touched: Touched, report: Report) {
  const was = sideBySide(before);
  for (const [key, [a, b]] of sideBySide(after)) {
    if (was.has(key) || !(touched.has(a.id) || touched.has(b.id))) continue;
    const [wall, other] = touched.has(a.id) ? [a, b] : [b, a];
    report(wall.id, `walls.${wall.id}`, `Wall "${wall.id}" would run into wall "${other.id}"`);
  }
}

function linePairs(model: HomeModel) {
  const pairs = new Map<string, [Wall, Wall]>();
  model.walls.forEach((a, i) => {
    for (const b of model.walls.slice(i + 1))
      if (sameLine(a, b)) pairs.set(`${a.id}|${b.id}`, [a, b]);
  });
  return pairs;
}

function lines(before: HomeModel, after: HomeModel, touched: Touched, report: Report) {
  const was = linePairs(before);
  const existed = new Set(before.walls.map(({ id }) => id));
  for (const [key, [a, b]] of linePairs(after)) {
    if (was.has(key) || !existed.has(a.id) || !existed.has(b.id)) continue;
    if (!(touched.has(a.id) || touched.has(b.id))) continue;
    const [wall, other] = touched.has(a.id) ? [a, b] : [b, a];
    report(
      wall.id,
      `walls.${wall.id}`,
      `Wall "${wall.id}" would join the line of wall "${other.id}"`,
    );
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
  const [collection, index, , entrance, field] = path;
  if (typeof index !== 'number') return '';
  if (collection === 'apartments' && typeof entrance === 'number' && field === 'viaId')
    return model.apartments[index]?.entrances?.[entrance]?.viaId ?? '';
  const lists: Record<string, readonly { id: string }[]> = {
    rooms: model.rooms,
    walls: model.walls,
    openings: model.openings,
  };
  return (typeof collection === 'string' && lists[collection]?.[index]?.id) || '';
}

function modelRules(after: HomeModel, touched: Touched, report: Report) {
  const parsed = HomeModel.safeParse(after);
  if (parsed.success) return;
  const last = touched.size ? Math.max(...touched.values()) : undefined;
  for (const issue of parsed.error.issues) {
    const id = idAt(after, issue.path);
    report(id, formatPath(issue.path), issue.message, touched.get(id) ?? last);
  }
}

export function checkLayout(
  before: HomeModel,
  after: HomeModel,
  touched: Touched,
  reshaped: ReadonlySet<string> = new Set(),
): LayoutOperationIssue[] {
  const issues: LayoutOperationIssue[] = [];
  const report: Report = (id, path, message, blamed) => {
    const operation = blamed ?? touched.get(id) ?? null;
    if (!issues.some((i) => i.path === path && i.message === message))
      issues.push({ operation, ...(id ? { id } : {}), path, message });
  };
  fixedGeometry(before, after, report);
  wallShapes(before, after, touched, report);
  junctions(before, after, touched, report);
  overlaps(before, after, touched, report);
  lines(before, after, touched, report);
  rooms(before, after, touched, report, reshaped);
  openings(before, after, touched, report);
  if (!issues.length) modelRules(after, touched, report);
  return issues;
}
