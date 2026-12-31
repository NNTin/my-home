import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  distance,
  operationArb,
  operationsArb,
  splitOf,
} from '../../test-fixtures/layout-arbitraries';
import { propertyConfig } from '../../test-fixtures/property';
import { HomeModel, OpeningId, type Polygon, RoomId, type Wall, WallId } from './home-model';
import { validRoomOutline } from './layout-geometry';
import { LayoutOperations, type LayoutOperation } from './layout-operations';
import { resolveLayout } from './layout-resolve';

const load = (path: string) =>
  HomeModel.parse(JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')));

const HOMES = [
  ['the mock home', load('../../test-fixtures/mock-home.json')],
  ['data/homes/home.json', load('../../../../data/homes/home.json')],
] as const;

const near = (a: number, b: number) => Math.abs(a - b) <= 0.001 + 1e-9;
const TIMEOUT = 120_000;

const area = (outline: Polygon) => {
  let twice = 0;
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length] ?? p;
    twice += p.x.value * q.z.value - q.x.value * p.z.value;
  });
  return Math.abs(twice) / 2;
};

const sameRing = (a: Polygon, b: Polygon) => {
  if (a.length !== b.length) return false;
  const close = (p: Polygon[number], q: Polygon[number] | undefined) =>
    q !== undefined && near(p.x.value, q.x.value) && near(p.z.value, q.z.value);
  const turns = (list: Polygon) => list.map((_, i) => [...list.slice(i), ...list.slice(0, i)]);
  return [...turns(b), ...turns([...b].reverse())].some((turn) =>
    a.every((p, i) => close(p, turn[i])),
  );
};

const digest = (model: HomeModel) => ({
  walls: Object.fromEntries(
    model.walls.map((w) => [
      w.id,
      [w.start.x, w.start.z, w.end.x, w.end.z, w.thickness, w.height].map((d) => d.value),
    ]),
  ),
  rooms: new Map(model.rooms.map((r) => [r.id, r.outline])),
  openings: Object.fromEntries(
    model.openings.map((o) => [
      o.id,
      [o.wallId, ...[o.offset, o.width, o.height, o.sill].map((d) => d.value)],
    ]),
  ),
});

function expectSameGeometry(after: HomeModel, before: HomeModel) {
  const [a, b] = [digest(after), digest(before)];
  expect(Object.keys(a.walls).sort()).toEqual(Object.keys(b.walls).sort());
  for (const [id, values] of Object.entries(a.walls))
    values.forEach((v, i) => expect(near(v, b.walls[id]?.[i] ?? NaN), `${id}[${i}]`).toBe(true));
  expect([...a.rooms.keys()].sort()).toEqual([...b.rooms.keys()].sort());
  for (const [id, outline] of a.rooms)
    expect(sameRing(outline, b.rooms.get(id) ?? []), `room ${id}`).toBe(true);
  expect(Object.keys(a.openings).sort()).toEqual(Object.keys(b.openings).sort());
  for (const [id, [wall, ...values]] of Object.entries(a.openings)) {
    const [wallWas, ...was] = b.openings[id] ?? [];
    expect(wall).toBe(wallWas);
    values.forEach((v, i) => expect(near(Number(v), Number(was[i])), `${id}[${i}]`).toBe(true));
  }
}

const resolved = (model: HomeModel, operations: readonly LayoutOperation[]) => {
  const result = resolveLayout(model, operations);
  return result.ok ? result.after : undefined;
};

const changed = (before: HomeModel, after: HomeModel) => {
  const ids = new Set<string>();
  for (const key of ['rooms', 'walls', 'openings'] as const) {
    const was = new Map<string, string>(before[key].map((item) => [item.id, JSON.stringify(item)]));
    const now = new Set<string>(after[key].map(({ id }) => id));
    for (const item of after[key]) if (was.get(item.id) !== JSON.stringify(item)) ids.add(item.id);
    for (const id of was.keys()) if (!now.has(id)) ids.add(id);
  }
  return ids;
};

const areaByLevel = (model: HomeModel) => {
  const totals = new Map<string, number>();
  for (const room of model.rooms)
    totals.set(room.levelId, (totals.get(room.levelId) ?? 0) + area(room.outline));
  return totals;
};

const WALL_MOVES: [string, number][] = [
  ['ground-floor-wall-office-lobby-east', 1.011],
  ['ground-floor-wall-office-lobby-east', 1.03],
  ['ground-floor-wall-office-lobby-east', -1.03],
  ['ground-floor-wall-office-library', 1.031],
  ['ground-floor-wall-office-library', 1.057],
  ['ground-floor-wall-office-library', 1.098],
];
const wallMoves = (interior: readonly Wall[]) =>
  WALL_MOVES.flatMap(([id, by]): [Wall, number][] => {
    const wall = interior.find((w) => w.id === id);
    return wall ? [[wall, by]] : [];
  });

type SplitRoom = Extract<LayoutOperation, { kind: 'splitRoom' }>;
const SPLITS: SplitRoom[] = [
  {
    kind: 'splitRoom',
    roomId: RoomId.parse('first-floor-automation-room'),
    from: { x: 5.4, z: -1.561 },
    to: { x: 7.9, z: -1.561 },
    newRoomId: RoomId.parse('split-room-1'),
    newRoomName: 'Split 1',
    wallId: WallId.parse('split-wall-1'),
    thickness: 0.05,
  },
];
const splits = (home: HomeModel) =>
  SPLITS.filter((split) => home.rooms.some(({ id }) => id === split.roomId)).map(
    (split): [SplitRoom] => [split],
  );

describe.each(HOMES)('sequences of layout operations on %s', (_name, home) => {
  const interior = home.walls.filter(({ kind }) => kind === 'interior');

  it(
    'resolves soundly: a valid model that keeps the fixed geometry, or issues at real operations',
    async () => {
      await fc.assert(
        fc.property(operationsArb(home), (operations) => {
          expect(LayoutOperations.safeParse(operations).success).toBe(true);
          const snapshot = JSON.stringify(home);
          const result = resolveLayout(home, operations);
          expect(JSON.stringify(home)).toBe(snapshot);
          expect(resolveLayout(home, operations)).toEqual(result);
          if (!result.ok) {
            expect(result.issues.length).toBeGreaterThan(0);
            for (const issue of result.issues) {
              expect(issue.operation).not.toBeNull();
              expect(issue.operation ?? -1).toBeGreaterThanOrEqual(0);
              expect(issue.operation ?? Infinity).toBeLessThan(operations.length);
            }
            return;
          }
          const { after, affected } = result;
          expect(HomeModel.safeParse(after).success).toBe(true);
          expect(after.building.footprint).toEqual(home.building.footprint);
          for (const wall of home.walls.filter(({ kind }) => kind === 'exterior'))
            expect(after.walls.find(({ id }) => id === wall.id)).toEqual(wall);
          for (const room of after.rooms)
            expect(validRoomOutline(room.outline), room.id).toBe(true);
          expect(new Set(affected).size).toBe(affected.length);
          expect(new Set(affected)).toEqual(changed(home, after));
        }),
        propertyConfig('pure'),
      );
    },
    TIMEOUT,
  );

  it(
    'moves an interior wall back within a millimetre',
    async () => {
      await fc.assert(
        fc.property(fc.constantFrom(...interior), distance, (wall, by) => {
          const moved = resolved(home, [{ kind: 'moveWall', wallId: wall.id, by }]);
          if (!moved) return;
          const back = resolved(moved, [{ kind: 'moveWall', wallId: wall.id, by: -by }]);
          expect(back, `back by ${-by}`).toBeDefined();
          if (back) expectSameGeometry(back, home);
        }),
        { ...propertyConfig<[Wall, number]>('pure'), examples: wallMoves(interior) },
      );
    },
    TIMEOUT,
  );

  it(
    'sets a wall thickness back',
    async () => {
      await fc.assert(
        fc.property(
          fc.constantFrom(...interior),
          fc.integer({ min: 50, max: 600 }).map((n) => n / 1000),
          (wall, thickness) => {
            const op = (t: number): LayoutOperation => ({
              kind: 'setWallThickness',
              wallId: wall.id,
              thickness: t,
            });
            const set = resolved(home, [op(thickness)]);
            if (!set) return;
            const back = resolved(set, [op(wall.thickness.value)]);
            expect(back).toBeDefined();
            if (back) expectSameGeometry(back, home);
          },
        ),
        propertyConfig('pure'),
      );
    },
    TIMEOUT,
  );

  it(
    'moves an opening along its wall and back',
    async () => {
      await fc.assert(
        fc.property(fc.constantFrom(...home.openings), distance, (opening, by) => {
          const at = (offset: number): LayoutOperation => ({
            kind: 'setOpening',
            openingId: opening.id,
            offset,
          });
          const moved = resolved(home, [at(opening.offset.value + by)]);
          if (!moved) return;
          const back = resolved(moved, [at(opening.offset.value)]);
          expect(back).toBeDefined();
          if (back) expectSameGeometry(back, home);
        }),
        propertyConfig('pure'),
      );
    },
    TIMEOUT,
  );

  it(
    'adds an opening and removes it again, leaving the model as it was',
    async () => {
      await fc.assert(
        fc.property(
          operationArb(home, 1).filter((op) => op.kind === 'addOpening'),
          (add) => {
            if (add.kind !== 'addOpening') return;
            const added = resolved(home, [add]);
            if (!added) return;
            const removed = resolveLayout(added, [{ kind: 'removeOpening', openingId: add.id }]);
            expect(removed.ok).toBe(true);
            if (removed.ok) expect(removed.after).toEqual(home);
          },
        ),
        propertyConfig('pure'),
      );
    },
    TIMEOUT,
  );

  it(
    'splits a room and merges it back, keeping the area of every level',
    async () => {
      await fc.assert(
        fc.property(
          fc.constantFrom(...home.rooms).chain((room) => splitOf(room, 1)),
          (split) => {
            const result = resolveLayout(home, [split]);
            if (!result.ok) return;
            const levels = areaByLevel(home);
            for (const [level, total] of areaByLevel(result.after))
              expect(near(total, levels.get(level) ?? NaN), level).toBe(true);
            const merged = resolved(result.after, [
              { kind: 'mergeRooms', roomIds: [split.roomId, split.newRoomId] },
            ]);
            expect(merged).toBeDefined();
            if (merged) expectSameGeometry(merged, home);
          },
        ),
        { ...propertyConfig<[SplitRoom]>('pure'), examples: splits(home) },
      );
    },
    TIMEOUT,
  );

  it(
    'resolves a batch as the same steps one at a time, when every step resolves',
    async () => {
      await fc.assert(
        fc.property(operationsArb(home), (operations) => {
          let model: HomeModel | undefined = home;
          for (const op of operations) model = model && resolved(model, [op]);
          if (!model) return;
          const batch = resolved(home, operations);
          expect(batch).toBeDefined();
          if (batch) expectSameGeometry(batch, model);
        }),
        propertyConfig('pure'),
      );
    },
    TIMEOUT,
  );
});

describe('the counterexamples the properties found', () => {
  const [, house] = HOMES[1];
  const issuesOf = (model: HomeModel, operations: LayoutOperation[]) => {
    const result = resolveLayout(model, operations);
    return result.ok ? [] : result.issues;
  };

  it('blames the removal of an apartment entrance on the operation that removed it', () => {
    const issues = issuesOf(house, [
      {
        kind: 'setOpening',
        openingId: OpeningId.parse('window-souterrain-living-room-south'),
        width: 0.3,
      },
      { kind: 'removeOpening', openingId: OpeningId.parse('door-souterrain-corridor-patio') },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({ operation: 1, id: 'door-souterrain-corridor-patio' }),
    );
  });

  it('merges a split room back although one of its sides never had a wall', () => {
    const split = resolveLayout(house, [
      {
        kind: 'splitRoom',
        roomId: RoomId.parse('souterrain-corridor'),
        from: { x: 5.067, z: -7.265 },
        to: { x: 5.067, z: -5.91 },
        newRoomId: RoomId.parse('split-room-1'),
        newRoomName: 'Split 1',
        wallId: WallId.parse('split-wall-1'),
        thickness: 0.05,
      },
    ]);
    if (!split.ok) throw new Error(JSON.stringify(split.issues));
    const merged = resolved(split.after, [
      {
        kind: 'mergeRooms',
        roomIds: [RoomId.parse('souterrain-corridor'), RoomId.parse('split-room-1')],
      },
    ]);
    expect(merged).toBeDefined();
    if (merged) expectSameGeometry(merged, house);
  });

  it('blames a wall that comes loose on the operation that thinned its neighbour', () => {
    const issues = issuesOf(house, [
      {
        kind: 'setOpening',
        openingId: OpeningId.parse('window-souterrain-living-room-south'),
        width: 0.3,
      },
      {
        kind: 'setWallThickness',
        wallId: WallId.parse('souterrain-wall-living-room-boiler-room'),
        thickness: 0.05,
      },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({ operation: 1, id: 'souterrain-wall-recess-return' }),
    );
  });

  it('refuses to push a wall into a parallel wall beside it', () => {
    const issues = issuesOf(house, [
      {
        kind: 'moveWall',
        wallId: WallId.parse('ground-floor-wall-stairwell-south'),
        by: 4.25,
      },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({
        operation: 0,
        id: 'ground-floor-wall-stairwell-south',
        message:
          'Wall "ground-floor-wall-stairwell-south" would run into wall "ground-floor-wall-reception-lounge-south"',
      }),
    );
  });

  it('refuses to move a wall onto the line of a wall it then joins', () => {
    const issues = issuesOf(house, [
      { kind: 'moveWall', wallId: WallId.parse('ground-floor-wall-office-library'), by: 1.098 },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({
        operation: 0,
        id: 'ground-floor-wall-office-library',
        message:
          'Wall "ground-floor-wall-office-library" would join the line of wall "ground-floor-wall-kitchen-meeting-room"',
      }),
    );
  });

  it('refuses to move a wall end into the end of a parallel wall beside its line', () => {
    const issues = issuesOf(house, [
      { kind: 'moveWall', wallId: WallId.parse('ground-floor-wall-office-library'), by: 1.057 },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({
        operation: 0,
        id: 'ground-floor-wall-office-library',
        message:
          'Wall "ground-floor-wall-office-library" would run into wall "ground-floor-wall-kitchen-meeting-room"',
      }),
    );
  });

  it('refuses a split that runs along a side of the room', () => {
    const [split] = SPLITS;
    if (!split) throw new Error('no split');
    expect(issuesOf(house, [split])).toContainEqual(
      expect.objectContaining({
        operation: 0,
        id: 'first-floor-automation-room',
        message: 'The split runs along a side of room "first-floor-automation-room"',
      }),
    );
  });

  it('moves an interior wall back off the line of an exterior wall it was moved onto', () => {
    const op = (by: number): LayoutOperation => ({
      kind: 'moveWall',
      wallId: WallId.parse('souterrain-wall-living-room-boiler-room'),
      by,
    });
    const moved = resolved(house, [op(-0.11)]);
    const back = moved && resolved(moved, [op(0.11)]);
    expect(back).toBeDefined();
    if (back) expectSameGeometry(back, house);
  });
});
