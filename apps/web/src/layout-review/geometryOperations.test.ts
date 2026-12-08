import { HomeModel } from '@my-home/shared';
import { previewGeometry } from '@my-home/shared/layout';
import { expect, it } from 'vitest';
import { mockHome } from '../test/fixtures';
import { dragOpening, dragRoomEdge, roomEdges } from './dragGeometry';
import { geometryOperations } from './geometryOperations';

function feature<T>(item: T | undefined): T {
  if (item === undefined) throw new Error('Expected the feature in the test home');
  return item;
}

it('turns a room side drag into one wall move', () => {
  const room = feature(mockHome.rooms.find(({ id }) => id === 'souterrain-living-room'));
  const boundary = feature(
    roomEdges(room).find(({ start, end }) => start[0] === -0.5 && end[0] === -0.5),
  );
  const patches = feature(dragRoomEdge(mockHome, boundary)([0.3, 0]));
  expect(geometryOperations(mockHome, patches)).toEqual([
    { kind: 'moveWall', wallId: 'souterrain-wall-hall-west', by: -0.3 },
  ]);
});

it('turns an opening drag into a setOpening', () => {
  const door = feature(mockHome.openings.find(({ id }) => id === 'souterrain-patio-door'));
  const wall = feature(mockHome.walls.find(({ id }) => id === door.wallId));
  const moved = feature(dragOpening(mockHome, wall, door, 'move')([0.5, 0])?.openings?.[0]);
  expect(geometryOperations(mockHome, { openings: [moved] })).toEqual([
    { kind: 'setOpening', openingId: door.id, offset: moved.offset.value },
  ]);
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
