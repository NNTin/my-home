import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { HomeModel, LevelId, type Point, RoomId, WallId } from './home-model';
import { LayoutOperation, type LayoutOperation as Operation } from './layout-operations';
import { resolveLayout } from './layout-resolve';

const home = (): HomeModel =>
  HomeModel.parse(
    JSON.parse(
      readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8'),
    ),
  );
const xz = (p: Point) => [p.x.value, p.z.value];
const outline = (model: HomeModel, id: string) => {
  const room = model.rooms.find((r) => r.id === id);
  if (!room) throw new Error(`no room ${id}`);
  return room.outline.map(xz);
};
const split = (x: number): Operation => ({
  kind: 'splitRoom',
  roomId: RoomId.parse('souterrain-living-room'),
  from: { x, z: -4 },
  to: { x, z: 1 },
  newRoomId: RoomId.parse('souterrain-reading-nook'),
  newRoomName: 'Reading nook',
  wallId: WallId.parse('souterrain-wall-nook'),
  thickness: 0.1,
});

it('splits a room with a new interior wall, the larger part keeping its id', () => {
  const result = resolveLayout(home(), [split(-4)]);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  const { after, affected, consequences } = result;
  expect(outline(after, 'souterrain-living-room')).toEqual([
    [-4, -4],
    [-0.5, -4],
    [-0.5, 1],
    [-4, 1],
  ]);
  expect(outline(after, 'souterrain-reading-nook')).toEqual([
    [-4, 1],
    [-5, 1],
    [-5, -4],
    [-4, -4],
  ]);
  const wall = after.walls.find(({ id }) => id === 'souterrain-wall-nook');
  expect(wall).toMatchObject({
    kind: 'interior',
    levelId: LevelId.parse('souterrain'),
    thickness: { value: 0.1 },
  });
  expect(wall?.height.value).toBe(2.75);
  expect(affected).toEqual(
    expect.arrayContaining([
      'souterrain-living-room',
      'souterrain-reading-nook',
      'souterrain-wall-nook',
    ]),
  );
  expect(consequences.map(({ effect, id }) => `${effect} ${id}`)).toEqual(
    expect.arrayContaining(['added souterrain-reading-nook', 'added souterrain-wall-nook']),
  );
  expect(HomeModel.safeParse(after).success).toBe(true);
});

it('refuses a split whose wall would meet a door, or that does not cross the room', () => {
  const door = resolveLayout(home(), [split(-3)]);
  expect(door.ok).toBe(false);
  if (!door.ok)
    expect(door.issues.some(({ message }) => message.includes('souterrain-patio-door'))).toBe(true);
  const sideways: Operation = {
    kind: 'splitRoom',
    roomId: RoomId.parse('souterrain-living-room'),
    from: { x: -4, z: -4 },
    to: { x: -2, z: -4 },
    newRoomId: RoomId.parse('souterrain-reading-nook'),
    newRoomName: 'Reading nook',
    wallId: WallId.parse('souterrain-wall-nook'),
    thickness: 0.1,
  };
  const along = resolveLayout(home(), [sideways]);
  expect(along.ok).toBe(false);
});

it('merges two rooms that share a side, removing the wall between them', () => {
  const result = resolveLayout(home(), [
    {
      kind: 'mergeRooms',
      roomIds: [RoomId.parse('souterrain-living-room'), RoomId.parse('souterrain-bedroom')],
    },
  ]);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  const { after, consequences } = result;
  expect(outline(after, 'souterrain-living-room')).toEqual([
    [-5, -4],
    [-0.5, -4],
    [-0.5, 4],
    [-5, 4],
  ]);
  expect(after.rooms.some(({ id }) => id === 'souterrain-bedroom')).toBe(false);
  expect(after.walls.some(({ id }) => id === 'souterrain-wall-living-bedroom')).toBe(false);
  expect(consequences.map(({ effect, id }) => `${effect} ${id}`)).toEqual(
    expect.arrayContaining([
      'removed souterrain-bedroom',
      'removed souterrain-wall-living-bedroom',
    ]),
  );
  expect(HomeModel.safeParse(after).success).toBe(true);
});

it('refuses to merge rooms without a whole shared side', () => {
  const result = resolveLayout(home(), [
    {
      kind: 'mergeRooms',
      roomIds: [RoomId.parse('souterrain-living-room'), RoomId.parse('souterrain-kitchen')],
    },
  ]);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.issues[0]?.message).toContain('must share a whole side');
  expect(LayoutOperation.safeParse({ kind: 'mergeRooms', roomIds: ['a'] }).success).toBe(false);
});

it('refuses a merge when the wall between the rooms continues past their shared side', () => {
  const before = home();
  before.walls = before.walls.map((wall) =>
    wall.id === 'souterrain-wall-living-bedroom'
      ? { ...wall, end: { ...wall.end, x: { ...wall.end.x, value: 0.8 } } }
      : wall,
  );
  const result = resolveLayout(before, [
    {
      kind: 'mergeRooms',
      roomIds: [RoomId.parse('souterrain-living-room'), RoomId.parse('souterrain-bedroom')],
    },
  ]);
  expect(result.ok).toBe(false);
  if (!result.ok)
    expect(result.issues[0]?.message).toContain(
      'Wall "souterrain-wall-living-bedroom" continues past the side',
    );
});
