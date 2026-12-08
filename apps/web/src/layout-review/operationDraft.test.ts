import { expect, it } from 'vitest';
import { mockHome } from '../test/fixtures';
import { appendOperation, previewOf, refusalOf } from './operationDraft';

it('merges repeated edits of the same thing and keeps others apart', () => {
  const door = 'souterrain-patio-door';
  const step = {
    kind: 'moveRoomEdge',
    roomId: 'souterrain-kitchen',
    wallId: 'souterrain-wall-kitchen-bathroom',
  } as const;
  let list = appendOperation([], { kind: 'setOpening', openingId: door, offset: 1.8 });
  list = appendOperation(list, { kind: 'setOpening', openingId: door, width: 1.6 });
  expect(list).toEqual([{ kind: 'setOpening', openingId: door, offset: 1.8, width: 1.6 }]);
  list = appendOperation(list, { ...step, by: 0.05 });
  list = appendOperation(list, { ...step, by: 0.05 });
  expect(list.at(-1)).toEqual({ ...step, by: 0.1 });
  list = appendOperation(list, { ...step, by: -0.1 });
  expect(list).toHaveLength(1);
  list = appendOperation(list, {
    kind: 'setWallThickness',
    wallId: 'souterrain-wall-hall-east',
    thickness: 0.15,
  });
  list = appendOperation(list, {
    kind: 'setWallThickness',
    wallId: 'souterrain-wall-hall-east',
    thickness: 0.2,
  });
  expect(list.at(-1)).toEqual({
    kind: 'setWallThickness',
    wallId: 'souterrain-wall-hall-east',
    thickness: 0.2,
  });
});

it('names the refusal and previews only resolvable drafts', () => {
  expect(
    refusalOf(mockHome, [], { kind: 'moveWall', wallId: 'souterrain-wall-back', by: 0.1 }),
  ).toContain('exterior');
  expect(
    refusalOf(mockHome, [], { kind: 'moveWall', wallId: 'souterrain-wall-hall-east', by: 0.1 }),
  ).toBeUndefined();
  const broken = previewOf(mockHome, [{ kind: 'removeOpening', openingId: 'nope' }]);
  expect(broken.model).toBe(mockHome);
  expect(broken.issues[0]).toContain('Unknown');
});
