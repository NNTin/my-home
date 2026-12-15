import { z } from 'zod';
import { TypeId } from '../catalog/ids';
import { OpeningType } from '../catalog/opening-type';
import { DimensionSource, Id, Name, OpeningId, RoomId, WallId } from './home-model';

export const LAYOUT_LIMITS = Object.freeze({
  wallThickness: { min: 0.05, max: 0.6 },
  openingWidth: { min: 0.3, max: 4 },
  openingHeight: { min: 0.3, max: 3 },
  openingSill: { min: 0, max: 2.5 },
  roomEdge: 0.3,
  wallLength: 0.1,
  move: 5,
});

const Metres = (min: number, max: number) => z.number().min(min).max(max);
const Shift = Metres(-LAYOUT_LIMITS.move, LAYOUT_LIMITS.move).refine((by) => by !== 0, {
  message: 'A move needs a distance',
});
const Offset = z.number().nonnegative().max(100);
const Width = Metres(LAYOUT_LIMITS.openingWidth.min, LAYOUT_LIMITS.openingWidth.max);
const Height = Metres(LAYOUT_LIMITS.openingHeight.min, LAYOUT_LIMITS.openingHeight.max);
const Sill = Metres(LAYOUT_LIMITS.openingSill.min, LAYOUT_LIMITS.openingSill.max);

const provenance = {
  source: DimensionSource.exclude(['geodata']).optional(),
  note: z.string().trim().min(1).max(200).optional(),
};

export const MoveWall = z.strictObject({
  kind: z.literal('moveWall'),
  wallId: WallId,
  by: Shift,
  ...provenance,
});

export const SetWallThickness = z.strictObject({
  kind: z.literal('setWallThickness'),
  wallId: WallId,
  thickness: Metres(LAYOUT_LIMITS.wallThickness.min, LAYOUT_LIMITS.wallThickness.max),
  ...provenance,
});

export const MoveRoomEdge = z.strictObject({
  kind: z.literal('moveRoomEdge'),
  roomId: RoomId,
  wallId: WallId,
  by: Shift,
  ...provenance,
});

export const OpeningAnchor = z.enum(['start', 'centre', 'end']);
export type OpeningAnchor = z.infer<typeof OpeningAnchor>;

export const SetOpening = z
  .strictObject({
    kind: z.literal('setOpening'),
    openingId: OpeningId,
    offset: Offset.optional(),
    width: Width.optional(),
    height: Height.optional(),
    sill: Sill.optional(),
    anchor: OpeningAnchor.optional(),
    ...provenance,
  })
  .refine((op) => [op.offset, op.width, op.height, op.sill].some((value) => value !== undefined), {
    message: 'Set at least one of offset, width, height or sill',
  });

export const MoveOpening = z.strictObject({
  kind: z.literal('moveOpening'),
  openingId: OpeningId,
  toWallId: WallId,
  offset: Offset,
  ...provenance,
});

export const AddOpening = z.strictObject({
  kind: z.literal('addOpening'),
  id: OpeningId,
  name: Name,
  wallId: WallId,
  type: OpeningType,
  typeId: TypeId,
  offset: Offset,
  width: Width,
  height: Height,
  sill: Sill,
  ...provenance,
});

export const RemoveOpening = z.strictObject({
  kind: z.literal('removeOpening'),
  openingId: OpeningId,
});

const PlanPoint = z.strictObject({
  x: z.number().min(-1000).max(1000),
  z: z.number().min(-1000).max(1000),
});

export const SplitRoom = z.strictObject({
  kind: z.literal('splitRoom'),
  roomId: RoomId,
  from: PlanPoint,
  to: PlanPoint,
  newRoomId: RoomId,
  newRoomName: Name,
  wallId: WallId,
  thickness: Metres(LAYOUT_LIMITS.wallThickness.min, LAYOUT_LIMITS.wallThickness.max),
  height: Metres(1, 6).optional(),
  ...provenance,
});

export const MergeRooms = z.strictObject({
  kind: z.literal('mergeRooms'),
  roomIds: z.tuple([RoomId, RoomId]),
});

export const LayoutOperation = z.discriminatedUnion('kind', [
  MoveWall,
  SetWallThickness,
  MoveRoomEdge,
  SetOpening,
  MoveOpening,
  AddOpening,
  RemoveOpening,
  SplitRoom,
  MergeRooms,
]);
export type LayoutOperation = z.infer<typeof LayoutOperation>;
export type LayoutOperationKind = LayoutOperation['kind'];

export const LayoutOperations = z.array(LayoutOperation).min(1).max(200);

export const LayoutFeatureKind = z.enum([
  'room',
  'wall',
  'opening',
  'ceiling',
  'stair',
  'placement',
]);
export type LayoutFeatureKind = z.infer<typeof LayoutFeatureKind>;

export const LayoutConsequence = z.strictObject({
  operation: z.number().int().nonnegative(),
  feature: LayoutFeatureKind,
  id: Id,
  effect: z.enum(['moved', 'resized', 'added', 'removed', 'check']),
  message: z.string(),
});
export type LayoutConsequence = z.infer<typeof LayoutConsequence>;

export const LayoutOperationIssue = z.strictObject({
  operation: z.number().int().nonnegative().nullable(),
  id: z.string().optional(),
  path: z.string(),
  message: z.string(),
});
export type LayoutOperationIssue = z.infer<typeof LayoutOperationIssue>;
