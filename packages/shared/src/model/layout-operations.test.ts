import { typeId } from '../catalog/catalog';
import { brandTypeId } from '../catalog/ids';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel, LevelId, OpeningId, type Point, RoomId, WallId } from './home-model';
import {
  LayoutOperation,
  type LayoutConsequence,
  type LayoutOperation as Operation,
  type LayoutOperationIssue,
} from './layout-operations';
import { resolveLayout } from './layout-resolve';

const home = (): HomeModel =>
  HomeModel.parse(
    JSON.parse(
      readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8'),
    ),
  );
const xz = (p: Point) => [p.x.value, p.z.value];
const wall = (model: HomeModel, id: string) => {
  const match = model.walls.find((w) => w.id === id);
  if (!match) throw new Error(`no wall ${id}`);
  return match;
};
const room = (model: HomeModel, id: string) => {
  const match = model.rooms.find((r) => r.id === id);
  if (!match) throw new Error(`no room ${id}`);
  return match.outline.map(xz);
};
const opening = (model: HomeModel, id: string) => {
  const match = model.openings.find((o) => o.id === id);
  if (!match) throw new Error(`no opening ${id}`);
  return match;
};

interface Wanted {
  operation?: number;
  id?: string;
  text: string;
}
const found = (issues: readonly LayoutOperationIssue[], wanted: Wanted) =>
  issues.some(
    (issue) =>
      issue.message.includes(wanted.text) &&
      (wanted.operation === undefined || issue.operation === wanted.operation) &&
      (wanted.id === undefined || issue.id === wanted.id),
  );

interface Effect {
  operation?: number;
  feature?: LayoutConsequence['feature'];
  id: string;
  effect: LayoutConsequence['effect'];
}
const follows = (consequences: readonly LayoutConsequence[], wanted: Effect) =>
  consequences.some(
    (c) =>
      c.id === wanted.id &&
      c.effect === wanted.effect &&
      (wanted.operation === undefined || c.operation === wanted.operation) &&
      (wanted.feature === undefined || c.feature === wanted.feature),
  );

function resolved(model: HomeModel, operations: Operation[]) {
  const result = resolveLayout(model, operations);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result;
}

function refused(model: HomeModel, operations: Operation[]) {
  const result = resolveLayout(model, operations);
  if (result.ok) throw new Error('expected a refusal');
  return result.issues;
}

describe('moveWall', () => {
  it('carries the T-junction, the rooms on both faces and the doors on the wall', () => {
    const before = home();
    const { after, consequences, affected } = resolved(before, [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: -0.2 },
    ]);
    const moved = wall(after, 'souterrain-wall-hall-west');
    expect([xz(moved.start), xz(moved.end)]).toEqual([
      [-0.3, -3.85],
      [-0.3, 3.85],
    ]);
    expect(xz(wall(after, 'souterrain-wall-living-bedroom').end)).toEqual([-0.3, 1]);
    expect(room(after, 'souterrain-hallway')).toEqual([
      [-0.3, -4],
      [1.5, -4],
      [1.5, 4],
      [-0.3, 4],
    ]);
    expect(room(after, 'souterrain-living-room')).toContainEqual([-0.3, 1]);
    expect(room(after, 'souterrain-bedroom')).toContainEqual([-0.3, 4]);
    expect(opening(after, 'souterrain-living-door').offset.value).toBe(2.35);
    for (const id of [
      'souterrain-hallway',
      'souterrain-living-room',
      'souterrain-bedroom',
      'souterrain-wall-hall-west',
      'souterrain-wall-living-bedroom',
    ])
      expect(affected).toContain(id);
    expect(
      follows(consequences, { operation: 0, id: 'souterrain-living-door', effect: 'moved' }),
    ).toBe(true);
    expect(follows(consequences, { id: 'souterrain-wall-living-bedroom', effect: 'moved' })).toBe(
      true,
    );
    expect(HomeModel.safeParse(after).success).toBe(true);
  });

  it('keeps a window in place when its wall grows at the start', () => {
    const { after } = resolved(home(), [
      {
        kind: 'addOpening',
        id: OpeningId.parse('kitchen-bath-hatch'),
        name: 'Hatch',
        wallId: WallId.parse('souterrain-wall-kitchen-bathroom'),
        type: 'window',
        typeId: typeId('window.casement'),
        offset: 1,
        width: 0.8,
        height: 0.6,
        sill: 1.2,
      },
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-east'), by: 0.2 },
    ]);
    expect(xz(wall(after, 'souterrain-wall-kitchen-bathroom').start)).toEqual([1.3, 0.5]);
    expect(opening(after, 'kitchen-bath-hatch').offset.value).toBe(1.2);
  });

  it('refuses exterior walls, a squeezed room and a wall pushed through its neighbour', () => {
    const exterior = refused(home(), [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-back'), by: 0.1 },
    ]);
    expect(found(exterior, { operation: 0, text: 'exterior' })).toBe(true);
    const squeezed = refused(home(), [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: -1.85 },
    ]);
    expect(found(squeezed, { operation: 0, text: 'shorter than 0.3' })).toBe(true);
    const through = refused(home(), [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: -0.1 },
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: -2.2 },
    ]);
    expect(through.length).toBeGreaterThan(0);
    expect(through.every(({ operation }) => operation === 1)).toBe(true);
  });

  it('refuses a door that the moved junction would run into', () => {
    const issues = refused(home(), [
      { kind: 'setOpening', openingId: OpeningId.parse('souterrain-bedroom-door'), offset: 5.05 },
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-living-bedroom'), by: 0.2 },
    ]);
    expect(found(issues, { id: 'souterrain-bedroom-door', text: 'run into' })).toBe(true);
  });
});

describe('room and wall limits', () => {
  it('refuses a move that would pull a room side off its wall', () => {
    const before = home();
    const hallEast = wall(before, 'souterrain-wall-hall-east');
    before.walls = [
      ...before.walls.filter(({ id }) => id !== hallEast.id),
      { ...hallEast, end: { x: hallEast.end.x, z: { value: 0, source: 'mock' } } },
      {
        ...hallEast,
        id: WallId.parse('souterrain-wall-hall-east-south'),
        start: { x: hallEast.start.x, z: { value: 0.2, source: 'mock' } },
      },
    ];
    before.openings = before.openings.filter(({ wallId }) => wallId !== hallEast.id);
    const issues = refused(before, [{ kind: 'moveWall', wallId: hallEast.id, by: -0.2 }]);
    expect(found(issues, { operation: 0, text: 'leave its wall' })).toBe(true);
  });

  it('refuses a move that would shrink a connected wall to nothing', () => {
    const issues = refused(home(), [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: 4.3 },
    ]);
    expect(found(issues, { id: 'souterrain-wall-living-bedroom', text: 'shorter than 0.1' })).toBe(
      true,
    );
  });
});

describe('moveRoomEdge', () => {
  it('grows the room by moving the wall away from it', () => {
    const { after } = resolved(home(), [
      {
        kind: 'moveRoomEdge',
        roomId: RoomId.parse('souterrain-kitchen'),
        wallId: WallId.parse('souterrain-wall-kitchen-bathroom'),
        by: 0.3,
      },
    ]);
    expect(room(after, 'souterrain-kitchen')).toContainEqual([5, 0.8]);
    expect(room(after, 'souterrain-bathroom')).toContainEqual([1.5, 0.8]);
    expect(xz(wall(after, 'souterrain-wall-kitchen-bathroom').start)).toEqual([1.5, 0.8]);
  });

  it('grows an L-shaped room whose centroid lies across the moved edge', () => {
    const before = home();
    const living = before.rooms.find(({ id }) => id === 'souterrain-living-room');
    const hallWest = wall(before, 'souterrain-wall-hall-west');
    if (!living) throw new Error('no living room');
    const at = (x: number, z: number): Point => ({
      x: { value: x, source: 'mock' },
      z: { value: z, source: 'mock' },
    });
    before.rooms = [
      ...before.rooms,
      {
        ...living,
        id: RoomId.parse('souterrain-l-room'),
        name: 'L room',
        outline: [at(-5, -4), at(-1, -4), at(-1, -3), at(-4, -3), at(-4, 0), at(-5, 0)],
      },
    ];
    before.walls = [
      ...before.walls,
      {
        ...hallWest,
        id: WallId.parse('souterrain-wall-l-inner'),
        start: at(-4, -3),
        end: at(-1, -3),
      },
      { ...hallWest, id: WallId.parse('souterrain-wall-l-arm'), start: at(-4, -3), end: at(-4, 0) },
    ];
    const { after } = resolved(before, [
      {
        kind: 'moveRoomEdge',
        roomId: RoomId.parse('souterrain-l-room'),
        wallId: WallId.parse('souterrain-wall-l-inner'),
        by: 0.1,
      },
    ]);
    expect(room(after, 'souterrain-l-room')).toEqual([
      [-5, -4],
      [-1, -4],
      [-1, -2.9],
      [-4, -2.9],
      [-4, 0],
      [-5, 0],
    ]);
    expect(xz(wall(after, 'souterrain-wall-l-arm').start)).toEqual([-4, -2.9]);
  });

  it('refuses a wall that is not on the room and an exterior side', () => {
    const elsewhere = refused(home(), [
      {
        kind: 'moveRoomEdge',
        roomId: RoomId.parse('souterrain-kitchen'),
        wallId: WallId.parse('souterrain-wall-hall-west'),
        by: 0.1,
      },
    ]);
    expect(found(elsewhere, { text: 'not on an edge' })).toBe(true);
    const exterior = refused(home(), [
      {
        kind: 'moveRoomEdge',
        roomId: RoomId.parse('souterrain-living-room'),
        wallId: WallId.parse('souterrain-wall-west'),
        by: 0.1,
      },
    ]);
    expect(found(exterior, { text: 'exterior' })).toBe(true);
  });
});

describe('openings', () => {
  it('resizes around an anchor, also on exterior walls', () => {
    const { after } = resolved(home(), [
      {
        kind: 'setOpening',
        openingId: OpeningId.parse('souterrain-living-window'),
        width: 1.4,
        anchor: 'centre',
      },
    ]);
    const window = opening(after, 'souterrain-living-window');
    expect([window.offset.value, window.width.value]).toEqual([1.25, 1.4]);
    expect(window.width.source).toBe('measured');
    expect(window.height).toEqual(opening(home(), 'souterrain-living-window').height);
  });

  it('refuses an opening past its wall end, over another opening or into a junction', () => {
    const past = refused(home(), [
      { kind: 'setOpening', openingId: OpeningId.parse('souterrain-living-door'), offset: 7.2 },
    ]);
    expect(found(past, { operation: 0, text: 'past the end' })).toBe(true);
    const over = refused(home(), [
      {
        kind: 'moveOpening',
        openingId: OpeningId.parse('souterrain-bedroom-door'),
        toWallId: WallId.parse('souterrain-wall-hall-west'),
        offset: 2.5,
      },
    ]);
    expect(found(over, { text: 'overlap' })).toBe(true);
    const junction = refused(home(), [
      { kind: 'setOpening', openingId: OpeningId.parse('souterrain-living-door'), offset: 4.4 },
    ]);
    expect(found(junction, { text: 'run into' })).toBe(true);
  });

  it('refuses an anchored resize that would start before the wall instead of clamping it', () => {
    const issues = refused(home(), [
      {
        kind: 'setOpening',
        openingId: OpeningId.parse('souterrain-living-window'),
        width: 4,
        anchor: 'centre',
      },
    ]);
    expect(
      found(issues, { operation: 0, id: 'souterrain-living-window', text: 'past the end' }),
    ).toBe(true);
  });

  it('adds, moves and removes openings, and refuses unknown or duplicate ids', () => {
    const { after, affected } = resolved(home(), [
      { kind: 'removeOpening', openingId: OpeningId.parse('souterrain-bathroom-door') },
      {
        kind: 'moveOpening',
        openingId: OpeningId.parse('souterrain-kitchen-door'),
        toWallId: WallId.parse('souterrain-wall-kitchen-bathroom'),
        offset: 1,
      },
    ]);
    expect(after.openings.some(({ id }) => id === 'souterrain-bathroom-door')).toBe(false);
    expect(opening(after, 'souterrain-kitchen-door').wallId).toBe(
      'souterrain-wall-kitchen-bathroom',
    );
    expect(affected).toEqual(['souterrain-kitchen-door', 'souterrain-bathroom-door']);
    const unknown = refused(home(), [
      { kind: 'removeOpening', openingId: OpeningId.parse('nope') },
    ]);
    expect(found(unknown, { text: 'Unknown' })).toBe(true);
    const duplicate = refused(home(), [
      {
        kind: 'addOpening',
        id: OpeningId.parse('souterrain-living-door'),
        name: 'Again',
        wallId: WallId.parse('souterrain-wall-hall-west'),
        type: 'door',
        typeId: typeId('door.interior'),
        offset: 0.3,
        width: 0.8,
        height: 2,
        sill: 0,
      },
    ]);
    expect(found(duplicate, { text: 'already exists' })).toBe(true);
  });

  it('passes the home model rules through, naming the operation', () => {
    const issues = refused(home(), [
      { kind: 'setOpening', openingId: OpeningId.parse('souterrain-living-door'), height: 0.5 },
      {
        kind: 'addOpening',
        id: OpeningId.parse('souterrain-new-window'),
        name: 'New window',
        wallId: WallId.parse('souterrain-wall-hall-east'),
        type: 'window',
        typeId: brandTypeId('window.no-such-type'),
        offset: 2.8,
        width: 0.8,
        height: 1,
        sill: 1,
      },
    ]);
    expect(found(issues, { operation: 1, id: 'souterrain-new-window', text: 'Unknown' })).toBe(
      true,
    );
  });
});

describe('walls and dependents', () => {
  it('sets an interior thickness and refuses an exterior one', () => {
    const { after } = resolved(home(), [
      {
        kind: 'setWallThickness',
        wallId: WallId.parse('souterrain-wall-hall-west'),
        thickness: 0.2,
      },
    ]);
    expect(wall(after, 'souterrain-wall-hall-west').thickness.value).toBe(0.2);
    const exterior = refused(home(), [
      { kind: 'setWallThickness', wallId: WallId.parse('souterrain-wall-front'), thickness: 0.2 },
    ]);
    expect(found(exterior, { text: 'exterior' })).toBe(true);
    expect(
      LayoutOperation.safeParse({
        kind: 'setWallThickness',
        wallId: WallId.parse('w'),
        thickness: 0.7,
      }).success,
    ).toBe(false);
  });

  it('asks to check a ceiling over a resized room', () => {
    const before = home();
    const hallway = before.rooms.find(({ id }) => id === 'souterrain-hallway');
    if (!hallway) throw new Error('no hallway');
    before.ceilings = [
      {
        id: 'hall-ceiling',
        name: 'Hall ceiling',
        levelId: LevelId.parse('souterrain'),
        outline: hallway.outline,
        height: { value: 2.4, source: 'mock' },
      },
    ];
    const { consequences } = resolved(before, [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: -0.1 },
    ]);
    expect(follows(consequences, { feature: 'ceiling', id: 'hall-ceiling', effect: 'check' })).toBe(
      true,
    );
  });

  it('is pure and deterministic, and an empty list changes nothing', () => {
    const before = home();
    const copy = structuredClone(before);
    const operations: Operation[] = [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-east'), by: -0.15 },
    ];
    expect(resolveLayout(before, operations)).toEqual(resolveLayout(before, operations));
    expect(before).toEqual(copy);
    expect(resolved(before, [])).toEqual({
      ok: true,
      after: before,
      consequences: [],
      affected: [],
    });
  });
});
