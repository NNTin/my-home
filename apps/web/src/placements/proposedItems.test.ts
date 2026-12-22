import { brandTypeId, LevelId, PlacementId, type PlacementEdit } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import type { EditorItem } from '../editor/item';
import { proposedItems, type ProposedItems } from './placementEdits';

const bed: EditorItem = {
  id: 'bed-1',
  typeId: 'furniture.bed',
  name: 'Bed',
  levelId: 'souterrain',
  position: { x: -3, z: 2.5 },
  rotationY: 0,
  params: {},
};
const lamp: EditorItem = { ...bed, id: 'lamp-1', name: 'Lamp', position: { x: 1, z: 1 } };
const versions = new Map([
  ['bed-1', 2],
  ['lamp-1', 1],
]);
const id = (value: string) => PlacementId.parse(value);
const move: PlacementEdit = {
  kind: 'update',
  id: id('bed-1'),
  body: { version: 2, position: { x: -2, z: 2 }, mounting: 'ceiling' },
};

const problemOf = (result: ProposedItems) => (result.ok ? undefined : result.problem);

describe('proposedItems', () => {
  it('creates, moves and removes exactly what the stored edits say', () => {
    const result = proposedItems([bed, lamp], versions, [
      {
        kind: 'create',
        id: 'draft-1',
        body: {
          typeId: brandTypeId('furniture.chair'),
          levelId: LevelId.parse('souterrain'),
          position: { x: 0, z: 0 },
          rotationY: 0,
          params: { seat: 45 },
        },
      },
      move,
      { kind: 'remove', id: id('lamp-1'), version: 1 },
    ]);
    expect(result).toEqual({
      ok: true,
      items: [
        { ...bed, position: { x: -2, z: 2 }, mounting: 'ceiling' },
        expect.objectContaining({ id: 'draft-1', position: { x: 0, z: 0 }, params: { seat: 45 } }),
      ],
    });
  });

  it('blocks a preview whose placement changed or went away since the proposal was saved', () => {
    expect(problemOf(proposedItems([bed, lamp], new Map([['bed-1', 3]]), [move]))).toContain(
      '"Bed" changed after this proposal was saved',
    );
    expect(
      problemOf(proposedItems([bed], versions, [{ kind: 'remove', id: id('lamp-1'), version: 1 }])),
    ).toContain('"lamp-1" changed');
    expect(
      proposedItems([bed], versions, [
        {
          kind: 'create',
          id: 'bed-1',
          body: {
            typeId: brandTypeId('furniture.chair'),
            levelId: LevelId.parse('souterrain'),
            position: { x: 0, z: 0 },
            rotationY: 0,
            params: {},
          },
        },
      ]),
    ).toMatchObject({ ok: false, problem: 'The new item "bed-1" already exists.' });
  });
});
