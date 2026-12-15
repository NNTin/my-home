import fc from 'fast-check';
import {
  brandTypeId,
  LevelId,
  type Placement,
  type PlacementMounting,
  typeId,
} from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { elevationOfItem, mountingOfItem, type EditorItem } from '../editor/item';
import { testPlacement } from '../test/fixtures';
import { nth } from '../test/nth';
import {
  changedFields,
  pendingOps,
  proposalEdit,
  rebasePlacements,
  toEditorItem,
  type Known,
  type PendingOp,
} from './placementEdits';

const finite = fc.double({ min: -10, max: 10, noNaN: true });
const elevation = fc.oneof(fc.constantFrom(0, -0), fc.double({ min: 0, max: 3, noNaN: true }));
const params = fc.dictionary(
  fc.constantFrom('width', 'depth', 'color', 'lightColor'),
  fc.oneof(fc.double({ min: 0.1, max: 4, noNaN: true }), fc.constantFrom('#aabbcc', '#06f6ad')),
  { maxKeys: 3 },
);
const types: [string, PlacementMounting[]][] = [
  ['furniture.bed', ['floor']],
  ['kitchen.wall-cabinet', ['wall', 'floor']],
  ['fixture.downlight', ['ceiling']],
];
const ids = ['a', 'b', 'c', 'd'];

const placement = (id: string) =>
  fc
    .record({
      type: fc.constantFrom(...types),
      mounting: fc.nat(1),
      x: finite,
      z: finite,
      rotationY: finite,
      elevation,
      params,
      version: fc.integer({ min: 1, max: 9 }),
      removed: fc.boolean(),
      name: fc.constantFrom('Bed', 'Shelf · 2'),
    })
    .map(({ type: [typeId, mountings], mounting, x, z, removed, ...rest }) =>
      testPlacement({
        ...rest,
        id,
        typeId: brandTypeId(typeId),
        mounting: nth(mountings, mounting % mountings.length),
        position: { x, z },
        trash: removed
          ? { removedAt: '2026-01-02T00:00:00.000Z', purgeAt: '2026-02-01T00:00:00.000Z' }
          : null,
      }),
    );

const placements = fc
  .subarray(ids, { minLength: 1 })
  .chain((chosen) => fc.tuple(...chosen.map(placement)));

const knownOf = (rows: readonly Placement[]) =>
  new Map<string, Known>(
    rows.map((p) => [
      p.id,
      { item: toEditorItem(p), version: p.version, removed: p.trash !== null },
    ]),
  );

type Change =
  | { kind: 'keep' }
  | { kind: 'drop' }
  | { kind: 'move'; x: number; z: number }
  | { kind: 'turn'; rotationY: number }
  | { kind: 'mount'; mounting: PlacementMounting; elevation: number }
  | { kind: 'params'; params: Record<string, string | number> }
  | { kind: 'rename'; name: string };

const change: fc.Arbitrary<Change> = fc.oneof(
  fc.constant({ kind: 'keep' as const }),
  fc.constant({ kind: 'drop' as const }),
  fc.record({ kind: fc.constant('move' as const), x: finite, z: finite }),
  fc.record({ kind: fc.constant('turn' as const), rotationY: finite }),
  fc.record({
    kind: fc.constant('mount' as const),
    mounting: fc.constantFrom<PlacementMounting>('floor', 'wall', 'ceiling'),
    elevation,
  }),
  fc.record({ kind: fc.constant('params' as const), params }),
  fc.record({ kind: fc.constant('rename' as const), name: fc.constantFrom('', 'Renamed') }),
);

function applied(item: EditorItem, c: Change): EditorItem | undefined {
  switch (c.kind) {
    case 'keep':
      return item;
    case 'drop':
      return undefined;
    case 'move':
      return { ...item, position: { x: c.x, z: c.z } };
    case 'turn':
      return { ...item, rotationY: c.rotationY };
    case 'mount': {
      const next = { ...item };
      delete next.mounting;
      delete next.elevation;
      return {
        ...next,
        ...(c.mounting !== 'floor' && { mounting: c.mounting }),
        ...(c.mounting !== 'ceiling' && c.elevation !== 0 && { elevation: c.elevation }),
      };
    }
    case 'params':
      return { ...item, params: c.params };
    case 'rename':
      return { ...item, name: c.name };
  }
}

const fresh = (n: number): EditorItem => ({
  id: `new-${n}`,
  typeId: typeId('furniture.desk'),
  name: '',
  levelId: LevelId.parse('souterrain'),
  position: { x: n, z: 1 },
  rotationY: 0,
  params: {},
});

const scenario = (restore: boolean) =>
  placements.chain((rows) =>
    fc
      .record({
        rows: fc.constant(rows),
        changes: fc.array(change, { minLength: rows.length, maxLength: rows.length }),
        added: fc.nat(2),
        back: fc.array(fc.boolean(), { minLength: rows.length, maxLength: rows.length }),
      })
      .map(({ rows: r, changes, added, back }) => {
        const desired = new Map<string, EditorItem>();
        r.forEach((p, k) => {
          if (p.trash !== null) {
            if (restore && back[k]) desired.set(p.id, toEditorItem(p));
            return;
          }
          const item = applied(toEditorItem(p), nth(changes, k));
          if (item) desired.set(p.id, item);
        });
        for (let n = 1; n <= added; n++) desired.set(fresh(n).id, fresh(n));
        return { rows: r, desired };
      }),
  );

const echo = (item: EditorItem, version: number): Placement =>
  testPlacement({
    id: item.id,
    typeId: brandTypeId(item.typeId),
    name: item.name || 'Named by the server',
    levelId: LevelId.parse(item.levelId),
    position: { ...item.position },
    rotationY: item.rotationY,
    mounting: mountingOfItem(item),
    elevation: elevationOfItem(item),
    params: { ...item.params },
    version,
  });

function server(known: Map<string, Known>, op: PendingOp): Placement {
  const version = (known.get(op.id)?.version ?? 0) + 1;
  if (op.op === 'delete') {
    const row = known.get(op.id);
    if (!row) throw new Error(`${op.id} is deleted but not known`);
    return {
      ...echo(row.item, version),
      trash: { removedAt: '2026-01-02T00:00:00.000Z', purgeAt: '2026-02-01T00:00:00.000Z' },
    };
  }
  return echo(op.item, version);
}

describe('pending ops', () => {
  it('sees no change between an item and itself, nor between a placement read twice', () => {
    fc.assert(
      fc.property(placement('a'), (p) => {
        const item = toEditorItem(p);
        expect(changedFields(item, item)).toEqual({});
        expect(changedFields(toEditorItem(p), toEditorItem(structuredClone(p)))).toEqual({});
        const shuffled = Object.fromEntries(Object.entries(item.params).reverse());
        expect(changedFields(item, { ...item, params: shuffled })).toEqual({});
        expect(changedFields(item, { ...item, name: '' })).toEqual({});
      }),
      {
        ...propertyConfig(),
        examples: [
          [testPlacement({ id: 'a', typeId: typeId('fixture.downlight'), mounting: 'ceiling' })],
          [
            testPlacement({
              id: 'a',
              typeId: typeId('fixture.downlight'),
              mounting: 'ceiling',
              elevation: 2,
            }),
          ],
          [testPlacement({ id: 'a', elevation: -0 })],
          [testPlacement({ id: 'a', mounting: 'wall', elevation: 0 })],
        ],
      },
    );
  });

  it('reaches a fixpoint: once the server has applied every op, nothing is pending', () => {
    fc.assert(
      fc.property(scenario(true), ({ rows, desired }) => {
        const known = knownOf(rows);
        const ops = pendingOps(known, desired);
        expect(new Set(ops.map((op) => op.id)).size).toBe(ops.length);
        for (const op of ops) {
          const row = server(known, op);
          known.set(op.id, {
            item: toEditorItem(row),
            version: row.version,
            removed: row.trash !== null,
          });
        }
        expect(pendingOps(known, desired)).toEqual([]);
      }),
      propertyConfig(),
    );
  });
});

describe('rebasing placements', () => {
  const saved = (rows: readonly Placement[]) => rows.filter((p) => p.trash === null);
  const same = (a: readonly EditorItem[], b: ReadonlyMap<string, EditorItem>) => {
    expect(a.map((i) => i.id).sort()).toEqual([...b.keys()].sort());
    for (const item of a) expect(changedFields(item, b.get(item.id) ?? item)).toEqual({});
  };

  it('gives the draft back from the saved rows and the proposal, all at once or one by one', () => {
    fc.assert(
      fc.property(scenario(false), fc.nat(), ({ rows, desired }, cut) => {
        const known = knownOf(rows);
        const edits = pendingOps(known, desired).flatMap((op) => proposalEdit(known, op));
        const items = [...desired.values()];
        const all = rebasePlacements(saved(rows), items, edits);
        same(all, desired);

        const at = edits.length === 0 ? 0 : cut % (edits.length + 1);
        const first = rebasePlacements(saved(rows), items, edits.slice(0, at));
        const halfway = first.map((item) => echo(item, 1));
        same(rebasePlacements(halfway, items, edits.slice(at)), desired);
      }),
      propertyConfig(),
    );
  });
});
