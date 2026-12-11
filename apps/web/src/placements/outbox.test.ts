import { afterEach, describe, expect, it } from 'vitest';
import { editorItem } from '../test/fixtures';
import { nth } from '../test/nth';
import type { EditorItem } from '../editor/item';
import { PLACEMENT_OUTBOX_VERSION as OUTBOX_VERSION } from '@my-home/shared';
import { describeKept, opStore } from './outbox';
import type { PendingOp } from './placementEdits';

const KEY = 'my-home:placement-ops:mock-home';

const bed = editorItem({ id: 'souterrain-bed-1', roomId: 'souterrain-bedroom' });
const lamp = editorItem({
  id: 'new-1',
  typeId: 'fixture.downlight',
  name: '',
  mounting: 'ceiling',
});
const shelf = editorItem({ id: 'shelf-1', mounting: 'wall', elevation: 1.2, params: { width: 1 } });

const ops: PendingOp[] = [
  { op: 'create', id: 'new-1', item: lamp },
  { op: 'update', id: 'souterrain-bed-1', item: bed, baseVersion: 3 },
  { op: 'update', id: 'shelf-1', item: shelf, baseVersion: 1, restore: true },
  { op: 'delete', id: 'souterrain-chair-1', baseVersion: 2 },
];

afterEach(() => localStorage.clear());

describe('the placement outbox', () => {
  it('keeps pending ops as a versioned record with the build that wrote it', () => {
    const store = opStore(localStorage);
    store.write('mock-home', { ops, kept: [] });
    const record: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    expect(record).toMatchObject({ v: OUTBOX_VERSION, build: 'dev', kept: [] });
    expect(store.read('mock-home')).toEqual({ ops, kept: [] });
    store.write('mock-home', { ops: [], kept: [] });
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(store.read('mock-home')).toEqual({ ops: [], kept: [] });
  });

  it('keeps an op that no longer parses for the owner, and replays the rest', () => {
    const noLevel: Partial<EditorItem> = { ...bed };
    delete noLevel.levelId;
    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: OUTBOX_VERSION,
        build: 'abcdef123456',
        kept: [],
        ops: [{ op: 'update', id: bed.id, item: noLevel, baseVersion: 3 }, ops[3]],
      }),
    );
    const outbox = opStore(localStorage).read('mock-home');
    expect(outbox.ops).toEqual([ops[3]]);
    expect(outbox.kept).toHaveLength(1);
    expect(outbox.kept[0]).toMatchObject({
      build: 'abcdef123456',
      op: { op: 'update', id: bed.id, item: noLevel },
    });
    expect(nth(outbox.kept, 0).error).toMatch(/levelId/);
    expect(describeKept(nth(outbox.kept, 0))).toBe('update of Bedroom · Bed, page abcdef1');
  });

  it('keeps the ops of an older record shape one by one, and kept ops survive a write', () => {
    localStorage.setItem(KEY, JSON.stringify([{ op: 'delete', id: 'x', baseVersion: 1 }, 7]));
    const store = opStore(localStorage);
    const outbox = store.read('mock-home');
    expect(outbox.ops).toEqual([]);
    expect(outbox.kept.map((k) => k.op)).toEqual([{ op: 'delete', id: 'x', baseVersion: 1 }, 7]);
    expect(outbox.kept.every((k) => k.build === null)).toBe(true);
    expect(outbox.kept.map(describeKept)).toEqual(['delete of x', 'change of an item']);
    store.write('mock-home', { ops: [nth(ops, 3)], kept: outbox.kept });
    expect(store.read('mock-home')).toEqual({ ops: [ops[3]], kept: outbox.kept });
  });

  it('keeps a record that is not JSON', () => {
    localStorage.setItem(KEY, 'nope');
    expect(opStore(localStorage).read('mock-home').kept).toEqual([
      { build: null, op: 'nope', error: 'not JSON' },
    ]);
  });
});
