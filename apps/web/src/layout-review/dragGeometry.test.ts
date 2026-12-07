import { HomeModel } from '@my-home/shared';
import { previewGeometry } from '@my-home/shared/layout';
import { expect, it } from 'vitest';
import { mockHome } from '../test/fixtures';
import { dragOpening, dragRoomEdge, roomEdges } from './dragGeometry';

function feature<T>(item: T | undefined): T {
  if (item === undefined) throw new Error('Expected the feature in the test home');
  return item;
}

it('resizes a room and its neighbour by moving their shared wall and keeping its door attached', () => {
  const room = feature(mockHome.rooms.find(({ id }) => id === 'souterrain-living-room'));
  const boundary = feature(
    roomEdges(room).find(({ start, end }) => start[0] === -0.5 && end[0] === -0.5),
  );
  const move = dragRoomEdge(mockHome, boundary);
  const patches = feature(move([0.3, 0]));
  const model = HomeModel.parse(previewGeometry(mockHome, patches));
  const living = feature(model.rooms.find(({ id }) => id === room.id));
  const hall = feature(model.rooms.find(({ id }) => id === 'souterrain-hallway'));
  const wall = feature(model.walls.find(({ id }) => id === 'souterrain-wall-hall-west'));
  expect(living.outline.filter(({ x }) => x.value === -0.2)).toHaveLength(2);
  expect(hall.outline.filter(({ x }) => x.value === -0.2)).toHaveLength(2);
  expect([wall.start.x.value, wall.end.x.value]).toEqual([-0.2, -0.2]);
  expect(model.openings.filter(({ wallId }) => wallId === wall.id)).toEqual(
    mockHome.openings.filter(({ wallId }) => wallId === wall.id),
  );
  expect(move([3, 0])).toBeUndefined();
  expect(move([0, 1])).toEqual({});
});

it('slides a door and drags an opening end while keeping it inside the available wall space', () => {
  const door = feature(mockHome.openings.find(({ id }) => id === 'souterrain-patio-door'));
  const wall = feature(mockHome.walls.find(({ id }) => id === door.wallId));
  const move = dragOpening(mockHome, wall, door, 'move');
  const moved = feature(move([30, 0])?.openings?.[0]);
  expect(moved.offset.value).toBeCloseTo(3.35);
  expect(moved.width).toEqual(door.width);
  expect(HomeModel.safeParse(previewGeometry(mockHome, { openings: [moved] })).success).toBe(true);

  const window = feature(mockHome.openings.find(({ id }) => id === 'souterrain-bedroom-window'));
  const host = feature(mockHome.walls.find(({ id }) => id === window.wallId));
  const resize = dragOpening(mockHome, host, window, 'end');
  const widened = feature(resize([0.3, 0])?.openings?.[0]);
  expect(widened.width.value).toBeCloseTo(window.width.value + 0.3);
  expect(widened.offset).toEqual(window.offset);
  expect(HomeModel.safeParse(previewGeometry(mockHome, { openings: [widened] })).success).toBe(
    true,
  );
});
