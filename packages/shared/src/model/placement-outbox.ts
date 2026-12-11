import { z } from 'zod';
import { ParamValues } from '../catalog';
import { Id } from './home-model';
import { CreatePlacementBody, UpdatePlacementBody } from './userdata';

export const PLACEMENT_OUTBOX_VERSION = 1;

const ItemId = z.string().min(1);
const BaseVersion = UpdatePlacementBody.shape.version;

export const OutboxItem = CreatePlacementBody.omit({
  name: true,
  roomId: true,
  params: true,
}).extend({
  id: ItemId,
  name: z.string(),
  roomId: Id.optional(),
  rotationY: z.number(),
  params: ParamValues,
});
export type OutboxItem = z.infer<typeof OutboxItem>;

export const OutboxOp = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('create'), id: ItemId, item: OutboxItem }),
  z.strictObject({
    op: z.literal('update'),
    id: ItemId,
    item: OutboxItem,
    baseVersion: BaseVersion,
    restore: z.boolean().optional(),
  }),
  z.strictObject({ op: z.literal('delete'), id: ItemId, baseVersion: BaseVersion }),
]);
export type OutboxOp = z.infer<typeof OutboxOp>;

export const KeptOutboxOp = z.strictObject({
  build: z.string().nullable(),
  op: z.unknown(),
  error: z.string(),
});
export type KeptOutboxOp = z.infer<typeof KeptOutboxOp>;

export const PlacementOutbox = z.strictObject({
  v: z.literal(PLACEMENT_OUTBOX_VERSION),
  build: z.string(),
  ops: z.array(z.unknown()),
  kept: z.array(KeptOutboxOp),
});
export type PlacementOutbox = z.infer<typeof PlacementOutbox>;
