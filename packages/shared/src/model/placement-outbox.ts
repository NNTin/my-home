import { z } from 'zod';
import { ParamValues } from '../catalog';
import { LevelId, RoomId } from './home-model';
import { TypeId } from '../catalog';
import {
  ceilingRule,
  Elevation,
  PlacementMounting,
  PlacementVersion,
  PlanPosition,
} from './userdata';

export const PLACEMENT_OUTBOX_VERSION = 1;

const ItemId = z.string().min(1);
const BaseVersion = PlacementVersion;

export const OutboxItem = z
  .strictObject({
    id: ItemId,
    typeId: TypeId,
    name: z.string(),
    levelId: LevelId,
    roomId: RoomId.optional(),
    position: PlanPosition,
    rotationY: z.number(),
    mounting: PlacementMounting.optional(),
    elevation: Elevation.optional(),
    params: ParamValues,
  })
  .superRefine(ceilingRule);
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
