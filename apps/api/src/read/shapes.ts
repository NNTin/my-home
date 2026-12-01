import { CatalogKind } from '@my-home/shared';
import { z } from 'zod';

const Ref = z.string();
const Metres = z.number();
const SquareMetres = z.number();
const Degrees = z.number();

export const DEFAULT_PAGE = 50;
export const MAX_PAGE = 200;

export const PageInput = z.strictObject({
  limit: z.number().int().min(1).max(MAX_PAGE).optional(),
  cursor: z.string().min(1).max(200).optional(),
});
export type PageInput = z.infer<typeof PageInput>;

const page = <T extends z.ZodType>(item: T) =>
  z.strictObject({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    nextCursor: z.string().nullable(),
  });

export interface Page<T> {
  items: T[];
  total: number;
  nextCursor: string | null;
}

export const HomeOverview = z.strictObject({
  id: Ref,
  name: z.string(),
  description: z.string().nullable(),
  levels: z.array(
    z.strictObject({
      id: Ref,
      name: z.string(),
      elevation: Metres,
      height: Metres,
      floorArea: SquareMetres,
      rooms: z.number().int().nonnegative(),
    }),
  ),
  apartments: z.array(
    z.strictObject({
      id: Ref,
      name: z.string(),
      levelIds: z.array(Ref),
      floorArea: SquareMetres,
      rooms: z.number().int().nonnegative(),
    }),
  ),
  counts: z.strictObject({
    rooms: z.number().int().nonnegative(),
    openings: z.number().int().nonnegative(),
    furniture: z.number().int().nonnegative(),
  }),
});
export type HomeOverview = z.infer<typeof HomeOverview>;

export const RoomSummary = z.strictObject({
  id: Ref,
  name: z.string(),
  levelId: Ref,
  apartmentId: Ref.nullable(),
  floorArea: SquareMetres,
  perimeter: Metres,
  bounds: z.strictObject({ width: Metres, depth: Metres }),
  ceilingHeight: z.strictObject({ lowest: Metres, highest: Metres }),
  finishes: z.strictObject({
    floor: z.string().nullable(),
    walls: z.string().nullable(),
    ceiling: z.string().nullable(),
  }),
});
export type RoomSummary = z.infer<typeof RoomSummary>;

export const OtherSide = z.strictObject({
  outside: z.boolean(),
  roomIds: z.array(Ref),
});
export type OtherSide = z.infer<typeof OtherSide>;

export const OpeningKind = z.enum(['window', 'door']);
export type OpeningKind = z.infer<typeof OpeningKind>;

export const UseStatus = z.enum(['ok', 'needs-attention']);

export const NoteAnswer = z.strictObject({
  id: Ref,
  subject: z.strictObject({ kind: z.enum(['type', 'use']), id: Ref }),
  body: z.string(),
  updatedAt: z.string(),
});
export type NoteAnswer = z.infer<typeof NoteAnswer>;

const TypeRef = z.strictObject({ id: Ref, name: z.string() });

export const RoomDetail = RoomSummary.extend({
  walls: z.array(
    z.strictObject({
      id: Ref,
      kind: z.enum(['exterior', 'interior']),
      length: Metres,
      fullLength: Metres,
      thickness: Metres,
      otherSide: OtherSide,
    }),
  ),
  openings: z.array(
    z.strictObject({
      id: Ref,
      name: z.string(),
      kind: OpeningKind,
      openingType: z.string(),
      width: Metres,
      height: Metres,
      sill: Metres,
      wallId: Ref,
      otherSide: OtherSide,
    }),
  ),
  furniture: z.array(
    z.strictObject({
      id: Ref,
      name: z.string(),
      type: TypeRef,
      footprint: z.strictObject({ width: Metres, depth: Metres }),
    }),
  ),
  notes: z.array(NoteAnswer),
});
export type RoomDetail = z.infer<typeof RoomDetail>;

const Parameters = z.record(z.string(), z.union([z.string(), z.number()]));

export const OpeningAnswer = z.strictObject({
  id: Ref,
  name: z.string(),
  kind: OpeningKind,
  openingType: z.string(),
  type: TypeRef,
  width: Metres,
  height: Metres,
  sill: Metres,
  wallId: Ref,
  levelId: Ref,
  roomIds: z.array(Ref),
  outside: z.boolean(),
  parameters: Parameters,
  status: UseStatus,
  problems: z.array(z.string()),
});
export type OpeningAnswer = z.infer<typeof OpeningAnswer>;

export const FurnitureAnswer = z.strictObject({
  id: Ref,
  name: z.string(),
  type: TypeRef,
  roomId: Ref.nullable(),
  levelId: Ref,
  size: z.strictObject({ width: Metres, depth: Metres, height: Metres }),
  position: z.strictObject({ x: Metres, z: Metres }),
  rotation: Degrees,
  mounting: z.enum(['floor', 'wall', 'ceiling']),
  elevation: Metres,
  status: UseStatus,
  problems: z.array(z.string()),
});
export type FurnitureAnswer = z.infer<typeof FurnitureAnswer>;

const Size = z.strictObject({ width: Metres, depth: Metres, height: Metres });

export const CatalogTypeAnswer = z.strictObject({
  id: Ref,
  kind: CatalogKind,
  name: z.string(),
  defaultSize: Size.nullable(),
  uses: z.number().int().nonnegative(),
});
export type CatalogTypeAnswer = z.infer<typeof CatalogTypeAnswer>;

export const CatalogParameter = z.strictObject({
  key: z.string(),
  label: z.string(),
  type: z.enum(['color', 'length', 'count', 'fraction', 'choice']),
  default: z.union([z.string(), z.number()]),
  min: z.number().nullable(),
  max: z.number().nullable(),
  step: z.number().nullable(),
  options: z.array(z.strictObject({ value: z.string(), label: z.string() })).nullable(),
});
export type CatalogParameter = z.infer<typeof CatalogParameter>;

export const CatalogTypeDetail = z.strictObject({
  id: Ref,
  kind: CatalogKind,
  name: z.string(),
  description: z.string(),
  mounting: z.enum(['floor', 'wall', 'ceiling']).nullable(),
  defaultSize: Size.nullable(),
  parameters: z.array(CatalogParameter),
  uses: z.array(z.strictObject({ id: Ref, name: z.string(), roomIds: z.array(Ref) })),
  notes: z.array(NoteAnswer),
});
export type CatalogTypeDetail = z.infer<typeof CatalogTypeDetail>;

export const SearchKind = z.enum(['room', 'opening', 'furniture', 'catalog-type', 'note']);
export type SearchKind = z.infer<typeof SearchKind>;

export const SearchMatch = z.strictObject({
  kind: SearchKind,
  id: Ref,
  name: z.string(),
  roomId: Ref.nullable(),
  matched: z.strictObject({ field: z.enum(['name', 'id', 'type', 'body']), text: z.string() }),
});
export type SearchMatch = z.infer<typeof SearchMatch>;

export const RoomList = page(RoomSummary);
export const OpeningList = page(OpeningAnswer);
export const FurnitureList = page(FurnitureAnswer);
export const CatalogTypeList = page(CatalogTypeAnswer);
export const SearchResults = page(SearchMatch);

export const RoomFilter = PageInput.extend({
  levelId: Ref.optional(),
  apartmentId: Ref.optional(),
});
export type RoomFilter = z.infer<typeof RoomFilter>;

export const OpeningFilter = PageInput.extend({
  roomId: Ref.optional(),
  levelId: Ref.optional(),
  kind: OpeningKind.optional(),
});
export type OpeningFilter = z.infer<typeof OpeningFilter>;

const Query = z.string().trim().min(1).max(200);

export const FurnitureFilter = PageInput.extend({
  roomId: Ref.optional(),
  levelId: Ref.optional(),
  typeId: Ref.optional(),
  query: Query.optional(),
});
export type FurnitureFilter = z.infer<typeof FurnitureFilter>;

export const CatalogTypeFilter = PageInput.extend({
  kind: CatalogKind.optional(),
  query: Query.optional(),
});
export type CatalogTypeFilter = z.infer<typeof CatalogTypeFilter>;

export const SearchInput = PageInput.extend({
  query: Query,
  kinds: z.array(SearchKind).min(1).optional(),
});
export type SearchInput = z.infer<typeof SearchInput>;
