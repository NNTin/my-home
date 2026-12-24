import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { roomWallFaces } from './finish-defaults';
import { HomeModel, LevelId } from './home-model';
import { describeIssues, formatIssues } from './issues';
import { roomBorders, type WallFaceFinish } from './wall-faces';

type HomeInput = z.input<typeof HomeModel>;
type FaceInput = z.input<typeof WallFaceFinish>;

const realHome = () =>
  JSON.parse(
    readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8'),
  ) as HomeInput;

const d = (value: number) => ({ value, source: 'mock' as const });
const use = (finish: string, rest: Record<string, unknown> = {}) => ({
  finish,
  source: 'estimated-from-photo' as const,
  ...rest,
});

const EAST = 'souterrain-wall-bath-room-kitchen';
const SOUTH = 'souterrain-wall-bath-room-corridor';
const NORTH = 'souterrain-wall-north';

function bathRoom<R extends { id: string }>(rooms: R[]): R {
  const room = rooms.find((r) => r.id === 'souterrain-bath-room');
  if (!room) throw new Error('the home has no bath room');
  return room;
}

function withFaces(faces: FaceInput[], walls = use('paint.plain')) {
  const home = realHome();
  const room = bathRoom(home.rooms);
  room.finishes = { walls, faces };
  return { home, index: home.rooms.indexOf(room) };
}

function issuesOf(faces: FaceInput[]) {
  const { home, index } = withFaces(faces);
  const result = HomeModel.safeParse(home);
  if (result.success) return [];
  const prefix = `rooms[${index}].finishes.faces`;
  return formatIssues(result.error).map((i) => ({
    path: i.path.replace(prefix, ''),
    message: i.message,
  }));
}

describe('the finish of a wall face', () => {
  it('is accepted on a whole face, on a stretch, and as a band with another finish above', () => {
    const { home } = withFaces([
      { wallId: EAST, finish: use('tile.light-20x50', { tint: '#e8dfcc' }) },
      { wallId: SOUTH, from: d(1.76), finish: use('tile.light-60') },
      { wallId: SOUTH, to: d(0.8), finish: use('brick.red') },
      { wallId: NORTH, finish: use('tile.light-60'), upTo: d(1.2), above: use('plaster.fine') },
    ]);
    const result = HomeModel.safeParse(home);
    expect(result.error && describeIssues(formatIssues(result.error))).toBeUndefined();
  });

  it('names a wall of the room, on its level', () => {
    expect(issuesOf([{ wallId: 'no-such-wall', finish: use('tile.light-60') }])).toEqual([
      {
        path: '[0].wallId',
        message:
          'Room "souterrain-bath-room" names wall "no-such-wall", which is not a wall of its level',
      },
    ]);
    expect(
      issuesOf([{ wallId: 'souterrain-wall-south-west', finish: use('tile.light-60') }]),
    ).toEqual([
      {
        path: '[0].wallId',
        message: 'Wall "souterrain-wall-south-west" has no face in room "souterrain-bath-room"',
      },
    ]);
  });

  it('lies on the part of a long wall that the room borders', () => {
    expect(issuesOf([{ wallId: NORTH, to: d(3), finish: use('tile.light-60') }])).toEqual([
      {
        path: '[0].wallId',
        message:
          'Wall "souterrain-wall-north" has no face in room "souterrain-bath-room" between 0 m and 3 m',
      },
    ]);
    expect(
      issuesOf([{ wallId: NORTH, from: d(3), to: d(4), finish: use('tile.light-60') }]),
    ).toEqual([]);
  });

  it('has a stretch inside its wall, and no two finishes on the same stretch', () => {
    expect(issuesOf([{ wallId: EAST, to: d(9), finish: use('tile.light-60') }])).toEqual([
      {
        path: '[0].to',
        message: `The stretch ends at 9 m but wall "${EAST}" is 3.205 m long`,
      },
    ]);
    expect(
      issuesOf([{ wallId: EAST, from: d(2), to: d(1), finish: use('tile.light-60') }]),
    ).toEqual([{ path: '[0].from', message: 'The stretch starts at 2 m and ends at 1 m' }]);
    expect(
      issuesOf([
        { wallId: EAST, to: d(2), finish: use('tile.light-60') },
        { wallId: EAST, from: d(1.5), finish: use('brick.red') },
        { wallId: SOUTH, from: d(1.5), finish: use('brick.red') },
      ]),
    ).toEqual([
      {
        path: '[1]',
        message: `Two finishes of room "souterrain-bath-room" overlap on wall "${EAST}"`,
      },
    ]);
  });

  it('has a band below the top of its wall, and a finish above only over a band', () => {
    expect(issuesOf([{ wallId: EAST, finish: use('tile.light-60'), upTo: d(2.35) }])).toEqual([
      {
        path: '[0].upTo',
        message: `The band stops at 2.35 m but wall "${EAST}" is 2.35 m high`,
      },
    ]);
    expect(
      issuesOf([{ wallId: EAST, finish: use('tile.light-60'), above: use('paint.plain') }]),
    ).toEqual([
      {
        path: '[0].above',
        message: 'A finish above needs "upTo": the height the band stops at',
      },
    ]);
  });

  it('takes finishes for walls only, never turned', () => {
    expect(
      issuesOf([
        {
          wallId: EAST,
          finish: use('wood.oak-laminate'),
          upTo: d(1),
          above: use('tile.light-60', { rotation: 90 }),
        },
      ]),
    ).toEqual([
      {
        path: '[0].finish.finish',
        message: 'Finish "wood.oak-laminate" is not for a wall (it is for a floor)',
      },
      {
        path: '[0].above.rotation',
        message: 'Only the finish of a room floor can be turned',
      },
    ]);
  });
});

describe('roomBorders', () => {
  const outline: [number, number][] = [
    [0, 0],
    [3, 0],
    [3, 2],
    [0, 2],
  ];
  const line = (x0: number, z0: number, x1: number, z1: number) => ({
    start: { x: d(x0), z: d(z0) },
    end: { x: d(x1), z: d(z1) },
    thickness: d(0.2),
  });

  it('finds the side and the stretch of a wall that looks into the room', () => {
    expect(roomBorders(line(-2, -0.1, 5, -0.1), outline)).toEqual([{ side: 1, from: 2, to: 5 }]);
    expect(roomBorders(line(5, -0.1, -2, -0.1), outline)).toEqual([{ side: -1, from: 2, to: 5 }]);
  });

  it('finds nothing for a wall elsewhere, or one without a length', () => {
    expect(roomBorders(line(-2, -3, 5, -3), outline)).toEqual([]);
    expect(roomBorders(line(1, 1, 1, 1), outline)).toEqual([]);
  });
});

describe('roomWallFaces', () => {
  it('resolves each face once: a band draws the room’s walls above it unless it names another', () => {
    const { home } = withFaces(
      [
        { wallId: EAST, finish: use('tile.light-20x50', { tint: '#e8dfcc' }) },
        { wallId: NORTH, from: d(3.5), finish: use('tile.light-60'), upTo: d(1.18) },
        {
          wallId: SOUTH,
          to: d(1),
          finish: use('brick.red'),
          upTo: d(1),
          above: use('plaster.fine'),
        },
      ],
      use('paint.plain', { tint: '#fafafa' }),
    );
    const model = HomeModel.parse(home);
    const room = bathRoom(model.rooms);
    expect(roomWallFaces(model, room)).toEqual([
      {
        wallId: EAST,
        from: 0,
        to: Infinity,
        finish: { finish: 'tile.light-20x50', tint: '#e8dfcc', rotation: 0 },
      },
      {
        wallId: NORTH,
        from: 3.5,
        to: Infinity,
        finish: { finish: 'tile.light-60', tint: '#ffffff', rotation: 0 },
        above: { height: 1.18, finish: { finish: 'paint.plain', tint: '#fafafa', rotation: 0 } },
      },
      {
        wallId: SOUTH,
        from: 0,
        to: 1,
        finish: { finish: 'brick.red', tint: '#ffffff', rotation: 0 },
        above: { height: 1, finish: { finish: 'plaster.fine', tint: '#f2efe8', rotation: 0 } },
      },
    ]);
    const upstairs = LevelId.parse('ground-floor');
    expect(roomWallFaces(model, { ...room, levelId: upstairs })).toEqual([]);
  });
});
