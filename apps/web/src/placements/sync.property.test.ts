import { typeId } from '@my-home/shared';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { ApiRequestError, placementsApi } from '../api';
import { editorReducer, initialEditorState } from '../editor/editorState';
import type { EditorItem } from '../editor/item';
import { fakeApi } from '../test/fakeApi';
import { editorItem, testPlacement } from '../test/fixtures';
import { nth } from '../test/nth';
import { changedFields, PlacementSync, toEditorItem, type OpStore, type Outbox } from './sync';

const RETRY_MS = 20;

type Outcome = 'offline' | 'unavailable' | 'refused' | 'touched';

const bed = testPlacement();
const chair = testPlacement({
  id: 'souterrain-chair-1',
  typeId: typeId('furniture.chair'),
  name: 'Bedroom · Chair',
  position: { x: -2, z: 1.5 },
});

const settle = () => vi.advanceTimersByTimeAsync(0);

class World {
  readonly server = fakeApi({ placements: [bed, chair] });
  stored: Outbox = { ops: [], kept: [] };
  readonly store: OpStore = {
    read: () => structuredClone(this.stored),
    write: (_, outbox) => {
      this.stored = structuredClone(outbox);
    },
  };
  network: Outcome[] = [];
  editor: EditorItem[] = [];
  dropped: EditorItem[] = [];
  added = 0;
  deleted = new Set<string>();
  sync!: PlacementSync;

  constructor(readonly s: fc.Scheduler) {}

  private async call<T>(id: string | undefined, run: () => Promise<T>): Promise<T> {
    await this.s.schedule(Promise.resolve(id ?? 'create'));
    const outcome = this.network.shift();
    if (outcome === 'offline') throw new TypeError('Failed to fetch');
    if (outcome === 'unavailable') throw new ApiRequestError('down', 503, undefined);
    if (outcome === 'refused') throw new ApiRequestError('too wide', 422, undefined);
    if (outcome === 'touched' && id && this.server.placements.has(id)) {
      this.server.touch(id, { rotationY: 3 });
    }
    return run();
  }

  readonly api = {
    list: (homeId: string) => this.call(undefined, () => placementsApi.list(homeId)),
    create: (...a: Parameters<typeof placementsApi.create>) =>
      this.call(undefined, () => placementsApi.create(...a)),
    update: (...a: Parameters<typeof placementsApi.update>) =>
      this.call(a[1], () => placementsApi.update(...a)),
    remove: (...a: Parameters<typeof placementsApi.remove>) =>
      this.call(a[1], async () => {
        const removed = await placementsApi.remove(...a);
        if (!this.editor.some((i) => i.id === removed.id)) this.deleted.add(removed.id);
        return removed;
      }),
    restore: (...a: Parameters<typeof placementsApi.restore>) =>
      this.call(a[1], () => placementsApi.restore(...a)),
  };

  async open() {
    const { items } = await placementsApi.list('mock-home');
    this.sync = new PlacementSync({
      homeId: 'mock-home',
      api: this.api,
      ops: this.store,
      retryMs: RETRY_MS,
      onChange: () => {},
      onSynced: (from, item) => {
        if (item && from !== item.id && this.editor.some((i) => i.id === from))
          this.deleted.delete(item.id);
        const state = initialEditorState(this.editor);
        this.editor = editorReducer(state, { type: 'synced', from, item }).items;
      },
    });
    this.editor = this.sync.open(items);
    await settle();
  }

  async drain() {
    while (this.s.count() > 0) {
      await this.s.waitOne();
      await settle();
    }
  }
}

type Change =
  | { kind: 'turn'; at: number; rotationY: number }
  | { kind: 'drop'; at: number }
  | { kind: 'add' }
  | { kind: 'undo' };

class Edit implements fc.AsyncCommand<object, World> {
  constructor(readonly change: Change) {}
  check = () => true;
  async run(_: object, w: World) {
    const c = this.change;
    const n = w.editor.length;
    if (c.kind === 'turn' && n > 0) {
      const at = c.at % n;
      w.editor[at] = { ...nth(w.editor, at), rotationY: c.rotationY };
    } else if (c.kind === 'drop' && n > 0) {
      w.dropped.push(...w.editor.splice(c.at % n, 1));
    } else if (c.kind === 'add') {
      w.added++;
      w.editor.push(
        editorItem({
          id: `new-${w.added}`,
          name: '',
          typeId: typeId('furniture.desk'),
          position: { x: -3 + w.added / 10, z: 2 },
        }),
      );
    } else if (c.kind === 'undo') {
      const back = w.dropped.pop();
      if (back && !w.editor.some((i) => i.id === back.id)) {
        w.deleted.delete(back.id);
        w.editor.push(back);
      }
    }
    w.sync.edit(w.editor);
    await settle();
  }
  toString = () => `edit ${JSON.stringify(this.change)}`;
}

class Answer implements fc.AsyncCommand<object, World> {
  check = () => true;
  async run(_: object, w: World) {
    if (w.s.count() > 0) await w.s.waitOne();
    await settle();
  }
  toString = () => 'answer';
}

class Network implements fc.AsyncCommand<object, World> {
  constructor(readonly outcome: Outcome) {}
  check = () => true;
  async run(_: object, w: World) {
    w.network.push(this.outcome);
    await Promise.resolve();
  }
  toString = () => `next call ${this.outcome}`;
}

class Wait implements fc.AsyncCommand<object, World> {
  constructor(readonly ms: number) {}
  check = () => true;
  async run(_: object, w: World) {
    await vi.advanceTimersByTimeAsync(this.ms);
    expect(w.sync.current.status).not.toBe('draft');
  }
  toString = () => `wait ${this.ms}`;
}

class Reload implements fc.AsyncCommand<object, World> {
  check = () => true;
  async run(_: object, w: World) {
    w.sync.close();
    await w.drain();
    w.dropped = [];
    await w.open();
  }
  toString = () => 'reload';
}

const change: fc.Arbitrary<Change> = fc.oneof(
  fc.record({
    kind: fc.constant('turn' as const),
    at: fc.nat(5),
    rotationY: fc.integer({ min: 0, max: 2 }),
  }),
  fc.record({ kind: fc.constant('drop' as const), at: fc.nat(5) }),
  fc.constant({ kind: 'add' as const }),
  fc.constant({ kind: 'undo' as const }),
);

const commands = fc.commands(
  [
    change.map((c) => new Edit(c)),
    change.map((c) => new Edit(c)),
    fc.constant(new Answer()),
    fc.constant(new Answer()),
    fc.constant(new Answer()),
    fc
      .constantFrom<Outcome>('offline', 'unavailable', 'refused', 'touched')
      .map((o) => new Network(o)),
    fc.constantFrom(1, RETRY_MS, 3 * RETRY_MS).map((ms) => new Wait(ms)),
    fc.constant(new Reload()),
  ],
  { maxCommands: 25 },
);

async function heal(w: World) {
  w.network = [];
  const settled = () => w.sync.idle && w.s.count() === 0 && vi.getTimerCount() === 0;
  for (let round = 0; round < 20 && !settled(); round++) {
    await w.drain();
    await vi.advanceTimersByTimeAsync(RETRY_MS);
  }
  await w.drain();
  await w.sync.flush();
}

describe('placement sync, under any order of edits, answers, failures and reloads', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('remaps the temporary id when undo follows the answer to a dropped create', async () => {
    const world = new World(fc.schedulerFor([1, 2, 3]));
    await world.open();
    await new Edit({ kind: 'add' }).run({}, world);
    await new Edit({ kind: 'drop', at: 2 }).run({}, world);
    await new Answer().run({}, world);
    expect(world.editor).toHaveLength(2);
    await new Edit({ kind: 'undo' }).run({}, world);
    await new Answer().run({}, world);
    await heal(world);
    const desk = world.editor.find((item) => item.typeId === 'furniture.desk');
    expect(desk).toMatchObject({ id: 'souterrain-desk-1', name: 'Bedroom · Desk' });
    expect(world.server.placements.get('souterrain-desk-1')?.trash).toBeNull();
    world.sync.close();
  });

  it('refreshes a conflicted deletion even if undo empties the outbox while offline', async () => {
    const world = new World(fc.schedulerFor([1, 2, 3]));
    await world.open();
    world.network.push('touched', 'offline');
    await new Edit({ kind: 'drop', at: 0 }).run({}, world);
    await world.drain();
    expect(world.sync.current.status).toBe('offline');
    await new Edit({ kind: 'undo' }).run({}, world);
    await heal(world);
    expect(world.editor.find((item) => item.id === bed.id)?.rotationY).toBe(3);
    expect(world.sync.current.status).toBe('conflict');
    world.sync.close();
  });

  it('converges to what the editor shows, empties the outbox and brings back no deleted item', async () => {
    await fc.assert(
      fc.asyncProperty(fc.scheduler(), commands, async (s, cmds) => {
        vi.clearAllTimers();
        const world = new World(s);
        await world.open();
        await fc.asyncModelRun(() => ({ model: {}, real: world }), cmds);
        await heal(world);

        expect(world.sync.idle).toBe(true);
        expect(['saved', 'conflict', 'rejected']).toContain(world.sync.current.status);
        expect(world.stored).toEqual({ ops: [], kept: [] });
        expect(vi.getTimerCount()).toBe(0);

        const live = [...world.server.placements.values()].filter((p) => p.trash === null);
        expect(live.map((p) => p.id).sort()).toEqual(world.editor.map((i) => i.id).sort());
        for (const row of live) {
          const shown = nth(
            world.editor.filter((i) => i.id === row.id),
            0,
          );
          expect(changedFields(toEditorItem(row), shown)).toEqual({});
        }
        for (const id of world.deleted) {
          expect(world.server.placements.get(id)?.trash).not.toBeNull();
        }
        world.sync.close();
      }),
      propertyConfig(),
    );
  });
});
