import {
  KeptOutboxOp,
  OutboxOp,
  PLACEMENT_OUTBOX_VERSION,
  PlacementOutbox,
  type OutboxItem,
} from '@my-home/shared';
import type { EditorItem } from '../editor/item';
import { readStored, removeStored, writeStored } from '../storage/stored';
import type { PendingOp } from './placementEdits';

export type KeptOp = KeptOutboxOp;

export interface Outbox {
  ops: PendingOp[];
  kept: KeptOp[];
}

export interface OpStore {
  read(homeId: string): Outbox;
  write(homeId: string, outbox: Outbox): void;
}

const PREFIX = 'my-home:placement-ops:';

const buildId: unknown = import.meta.env.VITE_BUILD_ID;
export const BUILD_ID = typeof buildId === 'string' && buildId !== '' ? buildId : 'dev';

const fieldOf = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)[key]
    : undefined;

const buildOf = (raw: unknown): string | null => {
  const build = fieldOf(raw, 'build');
  return typeof build === 'string' ? build : null;
};

const toItem = ({ roomId, mounting, elevation, ...rest }: OutboxItem): EditorItem => ({
  ...rest,
  ...(roomId !== undefined && { roomId }),
  ...(mounting !== undefined && { mounting }),
  ...(elevation !== undefined && { elevation }),
});

const toPendingOp = (op: OutboxOp): PendingOp => {
  if (op.op === 'delete') return op;
  if (op.op === 'create') return { ...op, item: toItem(op.item) };
  const { restore, ...rest } = op;
  return { ...rest, item: toItem(op.item), ...(restore !== undefined && { restore }) };
};

export function describeKept({ op, build }: KeptOp): string {
  const kind = fieldOf(op, 'op');
  const name = fieldOf(fieldOf(op, 'item'), 'name');
  const id = fieldOf(op, 'id');
  const what = typeof kind === 'string' ? kind : 'change';
  const of =
    typeof name === 'string' && name !== '' ? name : typeof id === 'string' ? id : 'an item';
  return `${what} of ${of}${build === null ? '' : `, page ${build.slice(0, 7)}`}`;
}

export function opStore(storage?: Storage): OpStore {
  return {
    read(homeId) {
      const stored = readStored(PREFIX + homeId, PlacementOutbox, storage);
      if (stored.kind === 'absent') return { ops: [], kept: [] };
      if (stored.kind === 'unreadable') {
        const { raw, error } = stored;
        const build = buildOf(raw);
        const ops: unknown[] = Array.isArray(raw) ? raw : [raw];
        return { ops: [], kept: ops.map((op) => ({ build, op, error })) };
      }
      const { build, ops, kept } = stored.value;
      const outbox: Outbox = { ops: [], kept: [...kept] };
      for (const raw of ops) {
        const op = OutboxOp.safeParse(raw);
        if (op.success) outbox.ops.push(toPendingOp(op.data));
        else outbox.kept.push({ build, op: raw, error: op.error.message });
      }
      return outbox;
    },
    write(homeId, { ops, kept }) {
      if (ops.length === 0 && kept.length === 0) removeStored(PREFIX + homeId, storage);
      else {
        const record: PlacementOutbox = { v: PLACEMENT_OUTBOX_VERSION, build: BUILD_ID, ops, kept };
        writeStored(PREFIX + homeId, PlacementOutbox, record, storage);
      }
    },
  };
}
