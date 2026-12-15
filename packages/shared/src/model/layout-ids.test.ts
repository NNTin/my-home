import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { HomeId, Id, LevelId, OpeningId, RoomId, WallId } from './home-model';
import { MoveRoomEdge } from './layout-operations';

type Edge = z.infer<typeof MoveRoomEdge>;

describe('the ids of the layout', () => {
  it('are Ids on the wire: the same pattern, and the same JSON', () => {
    const edge = MoveRoomEdge.parse({
      kind: 'moveRoomEdge',
      roomId: 'souterrain-bed-room',
      wallId: 'souterrain-wall-hall-west',
      by: 0.2,
    });
    expect(JSON.parse(JSON.stringify(edge))).toEqual({
      kind: 'moveRoomEdge',
      roomId: 'souterrain-bed-room',
      wallId: 'souterrain-wall-hall-west',
      by: 0.2,
    });
    for (const brand of [LevelId, RoomId, WallId, OpeningId])
      expect(brand.safeParse('no spaces allowed').success).toBe(false);
  });

  it('are not any string, nor the id of another thing', () => {
    const ids = [LevelId, RoomId, WallId, OpeningId, HomeId] as const;
    expectTypeOf<Id>().not.toExtend<RoomId>();
    expectTypeOf<WallId>().not.toExtend<RoomId>();
    expectTypeOf<RoomId>().not.toExtend<WallId>();
    expectTypeOf<LevelId>().not.toExtend<RoomId>();
    expectTypeOf<OpeningId>().not.toExtend<WallId>();
    expectTypeOf<HomeId>().not.toExtend<LevelId>();
    expectTypeOf<RoomId>().toExtend<string>();
    expect(ids).toHaveLength(5);
  });

  it('refuse a moveRoomEdge with the room and the wall swapped', () => {
    const roomId = RoomId.parse('souterrain-bed-room');
    const wallId = WallId.parse('souterrain-wall-hall-west');
    expectTypeOf({ kind: 'moveRoomEdge' as const, roomId, wallId, by: 0.2 }).toExtend<Edge>();
    expectTypeOf({
      kind: 'moveRoomEdge' as const,
      roomId: wallId,
      wallId: roomId,
      by: 0.2,
    }).not.toExtend<Edge>();
  });
});
