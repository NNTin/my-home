import { CatalogKind } from '@my-home/shared';
import { z } from 'zod';

const Ref = z.string();
const Metres = z.number();
const SquareMetres = z.number();
const Degrees = z.number();

export const DEFAULT_PAGE = 50;
export const MAX_PAGE = 200;

export const PageInput = z.strictObject({
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE)
    .optional()
    .describe(`How many items to answer: ${DEFAULT_PAGE} when left out, ${MAX_PAGE} at most.`),
  cursor: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe('The nextCursor of the answer before, to continue the list.'),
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
      digital: z
        .boolean()
        .describe(
          'A designed digital space: its rooms are invented on purpose and describe no real flat.',
        ),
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
  bounds: z
    .strictObject({ width: Metres, depth: Metres })
    .describe('The extent of the room along x (width) and z (depth).'),
  ceilingHeight: z
    .strictObject({ lowest: Metres, highest: Metres })
    .describe('The clear height: the same twice unless part of the ceiling is lowered.'),
  finishes: z.strictObject({
    floor: z.string().nullable(),
    walls: z.string().nullable(),
    ceiling: z.string().nullable(),
  }),
});
export type RoomSummary = z.infer<typeof RoomSummary>;

export const OtherSide = z
  .strictObject({ outside: z.boolean(), roomIds: z.array(Ref) })
  .describe('What is beyond: the outside (an exterior wall), or the rooms with these ids.');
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
      length: Metres.describe('The stretch of the wall along this room.'),
      fullLength: Metres.describe('The whole wall, which may run along several rooms.'),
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
  position: z
    .strictObject({ x: Metres, z: Metres })
    .describe('The centre of the piece in the plan of the house.'),
  rotation: Degrees.describe('About the vertical axis, in degrees.'),
  mounting: z.enum(['floor', 'wall', 'ceiling']),
  elevation: Metres.describe('The height of its underside above the floor.'),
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
  type: z.enum(['color', 'length', 'count', 'fraction', 'angle', 'factor', 'choice']),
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
  levelId: Ref.optional().describe('Only the rooms of this level (an id of get_home).'),
  apartmentId: Ref.optional().describe('Only the rooms of this apartment (an id of get_home).'),
});
export type RoomFilter = z.infer<typeof RoomFilter>;

export const OpeningFilter = PageInput.extend({
  roomId: Ref.optional().describe('Only the windows and doors of this room.'),
  levelId: Ref.optional().describe('Only those of this level.'),
  kind: OpeningKind.optional().describe('Only windows, or only doors (French doors included).'),
});
export type OpeningFilter = z.infer<typeof OpeningFilter>;

const Query = z.string().trim().min(1).max(200);

export const FurnitureFilter = PageInput.extend({
  roomId: Ref.optional().describe('Only what stands in this room.'),
  levelId: Ref.optional().describe('Only what stands on this level.'),
  typeId: Ref.optional().describe('Only pieces of this catalogue type, such as furniture.bed.'),
  query: Query.optional().describe('Words that the name, the id or the type must contain.'),
});
export type FurnitureFilter = z.infer<typeof FurnitureFilter>;

export const CatalogTypeFilter = PageInput.extend({
  kind: CatalogKind.optional().describe('Only types of this kind.'),
  query: Query.optional().describe('Words that the name or the id must contain.'),
});
export type CatalogTypeFilter = z.infer<typeof CatalogTypeFilter>;

export const SearchInput = PageInput.extend({
  query: Query.describe('One or more words; every word must be found.'),
  kinds: z.array(SearchKind).min(1).optional().describe('Search only these kinds.'),
});
export type SearchInput = z.infer<typeof SearchInput>;

const Named = z.strictObject({ id: Ref, name: z.string() });

export const ShownHome = z.strictObject({
  home: Named,
  level: Named,
  apartment: Named.nullable(),
  focus: Named.nullable(),
  rooms: z.array(z.strictObject({ id: Ref, name: z.string(), floorArea: SquareMetres })),
  message: z.string(),
});
export type ShownHome = z.infer<typeof ShownHome>;

const PlanRectangle = z.strictObject({
  minX: Metres,
  minZ: Metres,
  maxX: Metres,
  maxZ: Metres,
});

const Triple = z.tuple([Metres, Metres, Metres]);

export const TakenFrom = z.strictObject({
  kind: z.literal('camera'),
  camera: z.strictObject({ position: Triple, target: Triple, fov: Degrees }),
});

const pictured = <M extends z.ZodType, T extends z.ZodType>(mimeType: M, taken: T) =>
  z.strictObject({
    index: z.number().int().nonnegative(),
    label: z.string(),
    mimeType,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    taken,
  });

const PlanImage = pictured(
  z.literal('image/png'),
  z.strictObject({
    kind: z.literal('plan'),
    metresPerPixel: z.number().positive(),
    rectangle: PlanRectangle,
    labels: z.boolean(),
  }),
);
const ViewImage = pictured(z.literal('image/jpeg'), TakenFrom);

export const CapturedPlan = z.strictObject({
  level: Named,
  room: Named.nullable(),
  images: z.array(PlanImage),
});
export type CapturedPlan = z.infer<typeof CapturedPlan>;

export const CapturedPlanOrView = z.strictObject({
  level: Named,
  room: Named.nullable(),
  images: z.array(z.union([PlanImage, ViewImage])),
});

export const CapturedViews = z.strictObject({
  level: Named,
  room: Named.nullable(),
  piece: Named.nullable(),
  images: z.array(ViewImage),
});
export type CapturedViews = z.infer<typeof CapturedViews>;
