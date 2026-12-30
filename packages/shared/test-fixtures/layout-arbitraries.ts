import * as fc from 'fast-check';
import { typeId } from '../src/catalog/catalog';
import { OpeningId, RoomId, WallId, type HomeModel, type Room } from '../src/model/home-model';
import { SAME_M, SLACK_M } from '../src/model/layout-geometry';
import { LAYOUT_LIMITS, type LayoutOperation } from '../src/model/layout-operations';

type Of<K extends LayoutOperation['kind']> = Extract<LayoutOperation, { kind: K }>;

const UNKNOWN = {
  wall: WallId.parse('no-such-id'),
  room: RoomId.parse('no-such-id'),
  opening: OpeningId.parse('no-such-id'),
};

const idFrom = <T extends string>(ids: readonly T[], unknown: T) =>
  ids.length === 0
    ? fc.constant(unknown)
    : fc.oneof(
        { weight: 9, arbitrary: fc.constantFrom(...ids) },
        { weight: 1, arbitrary: fc.constant(unknown) },
      );

const mm = (metres: number) => Math.round(metres * 1000) / 1000;

const EDGES = [0.001, SAME_M, SLACK_M, SLACK_M + 0.001, SLACK_M - 0.001, 0.02, 0.3, 1, 5];

export const distance = fc
  .oneof(
    fc.constantFrom(...EDGES),
    fc.integer({ min: 1, max: 5000 }).map((n) => n / 1000),
  )
  .chain((d) => fc.constantFrom(d, -d));

const within = (min: number, max: number) =>
  fc.oneof(
    fc.constantFrom(min, max),
    fc.integer({ min: Math.round(min * 1000), max: Math.round(max * 1000) }).map((n) => n / 1000),
  );

const provenance = fc.constantFrom(
  {},
  { source: 'estimated-from-photo' as const },
  { note: 'Measured' },
);

const ids = (model: HomeModel) => ({
  walls: model.walls.map(({ id }) => id),
  interior: model.walls.filter(({ kind }) => kind === 'interior').map(({ id }) => id),
  rooms: model.rooms.map(({ id }) => id),
  openings: model.openings.map(({ id }) => id),
});

const thickness = within(LAYOUT_LIMITS.wallThickness.min, LAYOUT_LIMITS.wallThickness.max);
const width = within(LAYOUT_LIMITS.openingWidth.min, LAYOUT_LIMITS.openingWidth.max);
const height = within(LAYOUT_LIMITS.openingHeight.min, LAYOUT_LIMITS.openingHeight.max);
const sill = within(LAYOUT_LIMITS.openingSill.min, LAYOUT_LIMITS.openingSill.max);
const offset = within(0, 14);

const box = (room: Room) => {
  const xs = room.outline.map(({ x }) => x.value);
  const zs = room.outline.map(({ z }) => z.value);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};

export const splitOf = (room: Room, n: number): fc.Arbitrary<Of<'splitRoom'>> => {
  const { x0, x1, z0, z1 } = box(room);
  return fc
    .record({
      across: fc.boolean(),
      at: fc.integer({ min: 15, max: 85 }),
      thickness: within(LAYOUT_LIMITS.wallThickness.min, 0.2),
    })
    .map(({ across, at, thickness }) => {
      const x = mm(x0 + ((x1 - x0) * at) / 100);
      const z = mm(z0 + ((z1 - z0) * at) / 100);
      return {
        kind: 'splitRoom',
        roomId: room.id,
        from: across ? { x, z: z0 } : { x: x0, z },
        to: across ? { x, z: z1 } : { x: x1, z },
        newRoomId: RoomId.parse(`split-room-${n}`),
        newRoomName: `Split ${n}`,
        wallId: WallId.parse(`split-wall-${n}`),
        thickness,
      };
    });
};

export function operationArb(model: HomeModel, n: number): fc.Arbitrary<LayoutOperation> {
  const { walls, interior, rooms, openings } = ids(model);
  const wallId = fc.oneof(idFrom(interior, UNKNOWN.wall), idFrom(walls, UNKNOWN.wall));
  const roomId = idFrom(rooms, UNKNOWN.room);
  const openingId = idFrom(openings, UNKNOWN.opening);
  const split = model.rooms.length
    ? fc.constantFrom(...model.rooms).chain((room) => splitOf(room, n))
    : fc.constant<LayoutOperation>({ kind: 'removeOpening', openingId: UNKNOWN.opening });
  const earlier = Array.from({ length: n - 1 }, (_, k) => RoomId.parse(`split-room-${k + 1}`));
  return fc.oneof(
    fc
      .record({ wallId, by: distance, provenance })
      .map(({ provenance: p, ...op }): Of<'moveWall'> => ({ kind: 'moveWall', ...op, ...p })),
    fc
      .record({ wallId, thickness })
      .map((op): Of<'setWallThickness'> => ({ kind: 'setWallThickness', ...op })),
    fc
      .record({ roomId, wallId, by: distance })
      .map((op): Of<'moveRoomEdge'> => ({ kind: 'moveRoomEdge', ...op })),
    fc
      .record(
        {
          openingId,
          offset,
          width,
          height,
          sill,
          anchor: fc.constantFrom('start' as const, 'centre' as const, 'end' as const),
        },
        { requiredKeys: ['openingId', 'width'] },
      )
      .map((op): Of<'setOpening'> => ({ kind: 'setOpening', ...op })),
    fc
      .record({ openingId, toWallId: wallId, offset })
      .map((op): Of<'moveOpening'> => ({ kind: 'moveOpening', ...op })),
    fc
      .record({ wallId, door: fc.boolean(), offset, width, height, sill })
      .map(({ door, ...rest }): Of<'addOpening'> => ({
        kind: 'addOpening',
        id: OpeningId.parse(`added-opening-${n}`),
        name: `Added ${n}`,
        type: door ? 'door' : 'window',
        typeId: door ? typeId('door.interior') : typeId('window.casement'),
        ...rest,
      })),
    openingId.map((id): Of<'removeOpening'> => ({ kind: 'removeOpening', openingId: id })),
    split,
    fc
      .tuple(roomId, earlier.length ? fc.oneof(roomId, fc.constantFrom(...earlier)) : roomId)
      .map(([a, b]): Of<'mergeRooms'> => ({ kind: 'mergeRooms', roomIds: [a, b] })),
  );
}

export const operationsArb = (model: HomeModel) =>
  fc
    .integer({ min: 1, max: 6 })
    .chain((count) =>
      fc.tuple(...Array.from({ length: count }, (_, n) => operationArb(model, n + 1))),
    );
