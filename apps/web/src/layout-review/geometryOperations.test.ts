import { HomeModel } from '@my-home/shared';
import { previewGeometry, resolveLayout, type LayoutOperation } from '@my-home/shared/layout';
import { expect, it } from 'vitest';
import { mockHome } from '../test/fixtures';
import { geometryOperations } from './geometryOperations';

function feature<T>(item: T | undefined): T {
  if (item === undefined) throw new Error('Expected the feature in the test home');
  return item;
}

it('turns an imported model change back into the operations that make it', () => {
  const operations: LayoutOperation[] = [
    { kind: 'moveWall', wallId: 'souterrain-wall-hall-west', by: -0.2 },
    { kind: 'setOpening', openingId: 'souterrain-patio-door', offset: 1.9 },
  ];
  const result = resolveLayout(mockHome, operations);
  if (!result.ok) throw new Error('Expected the operations to resolve');
  const { rooms, walls, openings } = result.after;
  expect(geometryOperations(mockHome, { rooms, walls, openings })).toEqual(operations);
});

it('refuses edits that no operation expresses', () => {
  const room = feature(mockHome.rooms.find(({ id }) => id === 'souterrain-bedroom'));
  const [first, ...rest] = room.outline;
  const corner = feature(first);
  const nudged = { ...room, outline: [{ ...corner, x: { ...corner.x, value: -4.9 } }, ...rest] };
  expect(() => geometryOperations(mockHome, { rooms: [nudged] })).toThrow(
    'cannot be saved yet: souterrain-bedroom',
  );
  const wall = feature(mockHome.walls.find(({ id }) => id === 'souterrain-wall-hall-east'));
  const taller = { ...wall, height: { ...wall.height, value: 2.4 } };
  expect(HomeModel.safeParse(previewGeometry(mockHome, { walls: [taller] })).success).toBe(true);
  expect(() => geometryOperations(mockHome, { walls: [taller] })).toThrow(
    'souterrain-wall-hall-east',
  );
});
