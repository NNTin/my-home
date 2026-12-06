import { formatPath, HomeModel, type HomeModel as Model } from '@my-home/shared';
import { previewGeometry, validRoomOutline, type LayoutEditInput } from '@my-home/shared';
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
    if (!validRoomOutline(room.outline))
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
