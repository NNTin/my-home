import { OpeningId, RoomId, typeId, WallId } from '@my-home/shared';
import { resolveLayout, type LayoutOperation } from '@my-home/shared/layout';
import { expect, it } from 'vitest';
import { mockHome } from '../test/fixtures';
import {
  dragOpening,
  dragRoomEdge,
  EXTERIOR_SIDE,
  roomEdges,
  type DragOperation,
  type RoomEdge,
} from './dragGeometry';
import { refusalOf } from './operationDraft';

function feature<T>(item: T | undefined): T {
  if (item === undefined) throw new Error('Expected the feature in the test home');
  return item;
}
const check = (operation: LayoutOperation) => refusalOf(mockHome, [], operation);
const resolves = (operation: LayoutOperation | undefined) =>
  operation !== undefined && resolveLayout(mockHome, [operation]).ok;
const side = (roomId: string, x: number): RoomEdge => {
  const room = feature(mockHome.rooms.find(({ id }) => id === roomId));
  return feature(roomEdges(room).find(({ start, end }) => start[0] === x && end[0] === x));
};
function dragging(drag: DragOperation | string): DragOperation {
  if (typeof drag === 'string') throw new Error(drag);
  return drag;
}

it('turns a room side drag into moveRoomEdge, positive when the room grows', () => {
  const move = dragging(dragRoomEdge(mockHome, side('souterrain-living-room', -0.5), check));
  expect(move([0.3, 0])).toEqual({
    operation: {
      kind: 'moveRoomEdge',
      roomId: RoomId.parse('souterrain-living-room'),
      wallId: WallId.parse('souterrain-wall-hall-west'),
      by: 0.3,
    },
  });
  expect(move([0, 1])).toEqual({});
});

it('stops a room side where its junction would reach a door, and says why', () => {
  const move = dragging(dragRoomEdge(mockHome, side('souterrain-living-room', -0.5), check));
  const step = move([3, 0]);
  expect(step.limit).toBeDefined();
  expect(resolves(step.operation)).toBe(true);
  const by = step.operation?.kind === 'moveRoomEdge' ? step.operation.by : 0;
  expect(by).toBe(0.44);
  expect(step.limit).toContain('souterrain-entrance-door');
});

it('does not drag a side on an exterior wall', () => {
  expect(dragRoomEdge(mockHome, side('souterrain-living-room', -5), check)).toBe(EXTERIOR_SIDE);
});

it('slides a door until it meets a junction and widens a window from its end', () => {
  const door = feature(mockHome.openings.find(({ id }) => id === 'souterrain-patio-door'));
  const wall = feature(mockHome.walls.find(({ id }) => id === door.wallId));
  const step = dragOpening(wall, door, 'move', check)([30, 0]);
  expect(step.limit).toContain('souterrain-patio-door');
  expect(resolves(step.operation)).toBe(true);
  expect(dragOpening(wall, door, 'move', check)([0.2, 0])).toEqual({
    operation: { kind: 'setOpening', openingId: door.id, offset: 1.85 },
  });

  const window = feature(mockHome.openings.find(({ id }) => id === 'souterrain-bedroom-window'));
  const host = feature(mockHome.walls.find(({ id }) => id === window.wallId));
  expect(dragOpening(host, window, 'end', check)([0.3, 0])).toEqual({
    operation: { kind: 'setOpening', openingId: window.id, width: 1.8 },
  });
  const narrowed = dragOpening(host, window, 'start', check)([1.4, 0]);
  expect(narrowed.limit).toBeDefined();
  expect(resolves(narrowed.operation)).toBe(true);
});

it('stops a room at its smallest size, whether dragged itself or squeezed by its neighbour', () => {
  const bare = { ...mockHome, openings: [] };
  const bareCheck = (operation: LayoutOperation) => refusalOf(bare, [], operation);
  const hallway = feature(bare.rooms.find(({ id }) => id === 'souterrain-hallway'));
  const own = feature(
    roomEdges(hallway).find(({ start, end }) => start[0] === 1.5 && end[0] === 1.5),
  );
  const shrink = dragging(dragRoomEdge(bare, own, bareCheck))([-3, 0]);
  expect(shrink.limit).toContain('shorter than 0.3');
  expect(shrink.operation).toMatchObject({ kind: 'moveRoomEdge', by: -1.7 });
  const living = feature(bare.rooms.find(({ id }) => id === 'souterrain-living-room'));
  const shared = feature(
    roomEdges(living).find(({ start, end }) => start[0] === -0.5 && end[0] === -0.5),
  );
  const squeeze = dragging(dragRoomEdge(bare, shared, bareCheck))([3, 0]);
  expect(squeeze.limit).toContain('souterrain-hallway');
  expect(squeeze.operation).toMatchObject({ kind: 'moveRoomEdge', by: 1.7 });
});

it('stops an opening at the end of its wall and at the next opening', () => {
  const window = feature(mockHome.openings.find(({ id }) => id === 'souterrain-living-window'));
  const wall = feature(mockHome.walls.find(({ id }) => id === window.wallId));
  const start = dragOpening(wall, window, 'start', check)([0, -3]);
  expect(start.limit).toContain('past the end');
  expect(start.operation).toEqual({
    kind: 'setOpening',
    openingId: window.id,
    offset: 0,
    width: 2.55,
  });
  const second = resolveLayout(mockHome, [
    {
      kind: 'addOpening',
      id: OpeningId.parse('souterrain-second-window'),
      name: 'Second window',
      wallId: wall.id,
      type: 'window',
      typeId: typeId('window.casement'),
      offset: 3,
      width: 1,
      height: 0.9,
      sill: 1.4,
    },
  ]);
  if (!second.ok) throw new Error('Expected the second window to fit');
  const twoWindows = second.after;
  const slide = dragOpening(wall, window, 'move', (operation) =>
    refusalOf(twoWindows, [], operation),
  )([0, 3]);
  expect(slide.limit).toContain('overlap');
  expect(slide.operation).toEqual({ kind: 'setOpening', openingId: window.id, offset: 1.8 });
});
