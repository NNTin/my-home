import { formatPath, HomeModel, type HomeModel as Model, type Room } from '@my-home/shared';
import { previewGeometry, type LayoutEditInput } from '@my-home/shared';
import { refused } from '../core/errors';
import { sameJson } from './history';

function changedIds<T extends { id: string }>(saved: T[], edits: T[] | undefined) {
  return (edits ?? [])
    .filter(
      (edit) =>
        !sameJson(
          saved.find(({ id }) => id === edit.id),
          edit,
        ),
    )
    .map(({ id }) => id);
}

type Point = [number, number];
const cross = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const separates = (a: number, b: number, c: number, d: number) =>
  Math.max(a, b) < Math.min(c, d) || Math.max(c, d) < Math.min(a, b);

function intersects(a: Point, b: Point, c: Point, d: Point) {
  return (
    !separates(a[0], b[0], c[0], d[0]) &&
    !separates(a[1], b[1], c[1], d[1]) &&
    cross(a, b, c) * cross(a, b, d) <= 0 &&
    cross(c, d, a) * cross(c, d, b) <= 0
  );
}

function validOutline({ outline }: Room) {
  const points = outline.map(({ x, z }): Point => [x.value, z.value]);
  const first = points[0];
  if (!first || points.length > 1000) return false;
  const next = [...points.slice(1), first];
  const edges = points.map((a, i) => [a, next[i] ?? first] as const);
  const twiceArea = edges.reduce((total, [a, b]) => total + cross(first, a, b), 0);
  return (
    Math.abs(twiceArea) > 1e-8 &&
    edges.every(
      ([a, b], i) =>
        (a[0] !== b[0] || a[1] !== b[1]) &&
        !edges.some(
          ([c, d], j) => j > i + 1 && (i > 0 || j < edges.length - 1) && intersects(a, b, c, d),
        ),
    )
  );
}

function featureIssues(before: Model, after: Model, { geometry, levelId }: LayoutEditInput) {
  const priorWalls = new Map(before.walls.map((wall) => [wall.id, wall.levelId]));
  const nextWalls = new Map(after.walls.map((wall) => [wall.id, wall.levelId]));
  const geometryLevels = [
    ...(geometry.rooms ?? []).map((room) => ({
      id: room.id,
      group: 'rooms',
      level: room.levelId,
      prior: before.rooms.find(({ id }) => id === room.id)?.levelId,
    })),
    ...(geometry.walls ?? []).map((wall) => ({
      id: wall.id,
      group: 'walls',
      level: wall.levelId,
      prior: priorWalls.get(wall.id),
    })),
    ...(geometry.openings ?? []).map((opening) => {
      const prior = before.openings.find(({ id }) => id === opening.id);
      return {
        id: opening.id,
        group: 'openings',
        level: nextWalls.get(opening.wallId),
        prior: prior && priorWalls.get(prior.wallId),
      };
    }),
  ];
  const seen = new Set<string>();
  const issues = geometryLevels.flatMap(({ id, group, level, prior }) => {
    const path = `geometry.${group}.${id}`;
    const duplicate = seen.has(path);
    seen.add(path);
    if (duplicate) return [{ path, message: 'A feature can only appear once in a proposal' }];
    if ((levelId && level !== levelId) || (prior && prior !== level))
      return [{ path, message: 'This feature must stay on the edited floor' }];
    return [];
  });
  return issues;
}

export function checkedLayout(before: Model, input: LayoutEditInput) {
  const after = previewGeometry(before, input.geometry);
  const issues = featureIssues(before, after, input);
  if (input.levelId && !before.levels.some(({ id }) => id === input.levelId))
    issues.push({ path: 'levelId', message: 'Unknown floor' });
  for (const room of input.geometry.rooms ?? []) {
    if (!validOutline(room))
      issues.push({
        path: `geometry.rooms.${room.id}.outline`,
        message: 'Use a non-intersecting outline with nonzero area',
      });
  }
  const parsed = HomeModel.safeParse(after);
  if (!parsed.success)
    issues.push(
      ...parsed.error.issues.map(({ path, message }) => ({
        path: formatPath(path),
        message,
      })),
    );
  const placements = input.placements ?? [];
  if (new Set(placements.map(({ id }) => id)).size !== placements.length)
    issues.push({ path: 'placements', message: 'A placement can only appear once in a proposal' });
  if (!parsed.success || issues.length)
    throw refused('invalid', 'The proposed layout contains invalid changes', issues);

  return {
    after: parsed.data,
    affected: [
      ...changedIds(before.rooms, input.geometry.rooms),
      ...changedIds(before.walls, input.geometry.walls),
      ...changedIds(before.openings, input.geometry.openings),
      ...placements.map(({ id }) => id),
    ],
  };
}
