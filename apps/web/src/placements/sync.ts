import {
  catalog,
  type CreatePlacementBody,
  type ListPlacementsResponse,
  type Placement,
  type UpdatePlacementBody,
} from '@my-home/shared';
import type { PlacementEdit } from '@my-home/shared';
import type { EditorItem } from '../editor/item';
import {
  canonical,
  changedFields,
  createBody,
  pendingOps,
  proposalEdit,
  toEditorItem,
  updateBody,
  type Known,
  type PendingOp,
} from './placementEdits';
export { changedFields, pendingOps, toEditorItem, type PendingOp } from './placementEdits';
import type { Failure } from '../api/request';
import { saveLoop, work, type SaveLoop } from '../save';
import { publisher } from '../published/states';
import { opStore, type KeptOp, type OpStore } from './outbox';
import { problem, reasonOf, type Problem } from '../problem/problem';

const whyNot = (failure: Failure): Problem =>
  problem(reasonOf(failure) || 'The server gave no reason.', failure);
export { opStore, type KeptOp, type OpStore, type Outbox } from './outbox';

export type SyncStatus =
  'saved' | 'draft' | 'pending' | 'saving' | 'offline' | 'signed-out' | 'rejected' | 'conflict';

export interface SyncState {
  status: SyncStatus;
  error?: Problem;
  changedElsewhere?: string[];
  kept?: KeptOp[];
  restored: boolean;
}

export interface SyncView extends SyncState {
  dismissKept(): void;
}

type SyncedState = SyncState & { status: Exclude<SyncStatus, 'draft'> };

export interface PlacementsClient {
  list(homeId: string): Promise<ListPlacementsResponse>;
  create(homeId: string, body: CreatePlacementBody): Promise<Placement>;
  update(homeId: string, id: string, body: UpdatePlacementBody): Promise<Placement>;
  remove(homeId: string, id: string, version: number): Promise<Placement>;
  restore(homeId: string, id: string): Promise<Placement>;
}

export interface SyncOptions {
  homeId: string;
  api: PlacementsClient;
  ops?: OpStore;
  onChange(state: SyncState): void;
  onSynced(from: string, item: EditorItem | undefined): void;
  retryMs?: number;
}

const sameChange = (op: PendingOp) =>
  canonical({ op: op.op, id: op.id, item: 'item' in op ? op.item : null });

export class PlacementSync {
  private known = new Map<string, Known>();
  private desired = new Map<string, EditorItem>();
  private aliases = new Map<string, string>();
  private refused = false;
  private kept: KeptOp[] = [];
  private done: string | undefined;
  private readonly loop: SaveLoop;
  private state: SyncedState = { status: 'saved', restored: false };
  private readonly ops: OpStore;
  private readonly retryMs: number;
  private readonly saved = publisher('save');

  constructor(private readonly options: SyncOptions) {
    this.ops = options.ops ?? opStore();
    this.retryMs = options.retryMs ?? 5000;
    this.loop = saveLoop({
      retryMs: this.retryMs,
      begin: () => {
        this.done = undefined;
      },
      next: () => this.next(),
      step: () => this.update(),
      settled: () => this.persist(),
      offline: (failure) => {
        this.state = { ...this.state, error: whyNot(failure) };
      },
      rested: () => this.update(),
    });
  }

  get current(): SyncState {
    return this.state;
  }

  get idle(): boolean {
    return !this.loop.running && this.pending().length === 0;
  }

  open(placements: Placement[]): EditorItem[] {
    this.setServer(placements);
    const stale: string[] = [];
    let restored = false;
    const outbox = this.ops.read(this.options.homeId);
    this.kept = outbox.kept;
    for (const op of outbox.ops) {
      const k = this.known.get(op.id);
      if (op.op === 'create') {
        if (!k && !this.desired.has(op.id)) {
          this.desired.set(op.id, op.item);
          restored = true;
        }
      } else if (k && k.version === op.baseVersion) {
        if (op.op === 'update') this.desired.set(op.id, op.item);
        else this.desired.delete(op.id);
        restored = true;
      } else if (k) {
        stale.push(k.item.name);
      }
    }
    this.persist();
    this.state = { status: 'saved', restored };
    if (stale.length > 0) this.state.changedElsewhere = stale;
    this.update();
    this.loop.kick();
    return [...this.desired.values()];
  }

  refresh(placements: Placement[]): EditorItem[] | undefined {
    if (!this.idle) return undefined;
    return this.settle(placements);
  }

  settle(placements: Placement[]): EditorItem[] | undefined {
    if (this.loop.running) return undefined;
    this.setServer(placements);
    this.persist();
    this.update();
    return [...this.desired.values()];
  }

  savedItems(): EditorItem[] {
    return [...this.known.values()].filter((row) => !row.removed).map(({ item }) => item);
  }

  savedVersions(): Map<string, number> {
    return new Map(
      [...this.known].filter(([, row]) => !row.removed).map(([id, row]) => [id, row.version]),
    );
  }

  proposal(items: readonly EditorItem[]): PlacementEdit[] {
    const desired = new Map(items.map((item) => [item.id, item]));
    return pendingOps(this.known, desired).flatMap((op) => proposalEdit(this.known, op));
  }

  edit(items: readonly EditorItem[]) {
    const next = new Map<string, EditorItem>();
    for (const item of items) {
      const id = this.aliases.get(item.id) ?? item.id;
      if (id === item.id) next.set(id, item);
      else {
        const restored = { ...item, id, name: item.name || this.known.get(id)?.item.name || '' };
        next.set(id, restored);
        this.options.onSynced(item.id, restored);
      }
    }
    const before = canonical(this.pending());
    this.desired = next;
    const after = this.pending();
    if (canonical(after) === before) return;
    const rest = { ...this.state };
    delete rest.changedElsewhere;
    this.state = rest;
    this.refused = false;
    this.persist();
    this.update();
    this.loop.kick();
  }

  dismissKept() {
    this.kept = [];
    this.persist();
    this.update();
  }

  flush() {
    return this.loop.flush();
  }

  close() {
    this.loop.close();
    this.saved.clear();
  }

  private setServer(placements: Placement[]) {
    this.known = new Map(
      placements.map((p) => [
        p.id,
        { item: toEditorItem(p), version: p.version, removed: p.trash !== null },
      ]),
    );
    this.desired = new Map(
      placements.filter((p) => p.trash === null).map((p) => [p.id, toEditorItem(p)]),
    );
  }

  private pending() {
    return pendingOps(this.known, this.desired);
  }

  private persist() {
    this.ops.write(this.options.homeId, { ops: this.pending(), kept: this.kept });
  }

  private set(state: SyncedState) {
    this.state = state;
    this.saved.set(state.status);
    this.options.onChange(state);
  }

  private update() {
    const { restored, error, changedElsewhere } = this.state;
    const base: SyncedState = { status: 'saved', restored };
    if (changedElsewhere) base.changedElsewhere = changedElsewhere;
    if (this.kept.length > 0) base.kept = this.kept;
    const open = this.pending();
    let next: SyncedState;
    if (open.length > 0 && this.loop.offline && !this.loop.signedOut) {
      next = { ...base, status: 'offline' };
    } else if (open.length > 0 && this.loop.busy) next = { ...base, status: 'saving' };
    else if (open.length > 0 && this.loop.signedOut) next = { ...base, status: 'signed-out' };
    else if (open.length > 0) next = { ...base, status: 'pending' };
    else if (this.refused) next = { ...base, status: 'rejected' };
    else if (changedElsewhere) next = { ...base, status: 'conflict' };
    else next = base;
    if (error !== undefined && (next.status === 'offline' || next.status === 'rejected')) {
      next.error = error;
    }
    this.set(next);
  }

  private revert(id: string) {
    const k = this.known.get(id);
    const item = k && !k.removed ? k.item : undefined;
    if (item) this.desired.set(id, item);
    else this.desired.delete(id);
    this.options.onSynced(id, item);
  }

  private next() {
    for (;;) {
      const op = this.pending()[0];
      if (!op) return undefined;
      if (sameChange(op) !== this.done) return this.work(op);
      this.revert(op.id);
    }
  }

  private work(op: PendingOp) {
    return work({
      run: async () => {
        const perform = async () => {
          const { api, homeId } = this.options;
          if (op.op === 'create') {
            const { item } = op;
            const created = await api.create(homeId, createBody(item));
            this.remember(created);
            this.aliases.set(op.id, created.id);
            const now = this.desired.get(op.id);
            this.desired = new Map(
              [...this.desired].map(([id, i]) =>
                id === op.id
                  ? [created.id, { ...i, id: created.id, name: i.name || created.name }]
                  : [id, i],
              ),
            );
            const synced = now && { ...now, id: created.id, name: now.name || created.name };
            if (synced) this.options.onSynced(op.id, synced);
            return;
          }
          if (op.op === 'delete') {
            this.remember(await api.remove(homeId, op.id, op.baseVersion));
            return;
          }
          let version = op.baseVersion;
          if (op.restore) {
            const restored = await api.restore(homeId, op.id);
            this.remember(restored);
            version = restored.version;
          }
          const k = this.known.get(op.id);
          if (!k) return;
          const body = changedFields(k.item, op.item);
          if (Object.keys(body).length === 0) return;
          this.remember(await api.update(homeId, op.id, updateBody(version, body)));
        };
        await perform();
        this.done = sameChange(op);
      },
      changed: () => this.reload(op.id),
      refused: (failure) => {
        if (this.pending().some((p) => sameChange(p) === sameChange(op))) this.revert(op.id);
        this.refused = true;
        this.state = { ...this.state, error: whyNot(failure) };
      },
    });
  }

  private remember(p: Placement) {
    this.known.set(p.id, {
      item: toEditorItem(p),
      version: p.version,
      removed: p.trash !== null,
    });
  }

  private async reload(id: string) {
    const { items } = await this.options.api.list(this.options.homeId);
    const fresh = items.find((p) => p.id === id);
    const local = this.desired.get(id);
    const name =
      this.known.get(id)?.item.name ||
      fresh?.name ||
      local?.name ||
      (local && (catalog.get(local.typeId)?.name ?? local.typeId)) ||
      id;
    if (fresh) this.remember(fresh);
    else this.known.delete(id);
    const item = fresh && fresh.trash === null ? toEditorItem(fresh) : undefined;
    if (item) this.desired.set(id, item);
    else this.desired.delete(id);
    this.options.onSynced(id, item);
    const names = [...new Set([...(this.state.changedElsewhere ?? []), name])];
    this.state = { ...this.state, changedElsewhere: names };
  }
}
