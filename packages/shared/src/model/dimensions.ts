import { z } from 'zod';

export const DimensionSource = z
  .enum(['mock', 'estimated-from-photo', 'measured', 'geodata', 'designed'])
  .meta({ id: 'DimensionSource', description: 'Where a dimension value comes from.' });
export type DimensionSource = z.infer<typeof DimensionSource>;

const dimension = (value: z.ZodNumber, id: string, description: string) =>
  z
    .strictObject({
      value,
      source: DimensionSource,
      note: z.string().max(500).optional(),
    })
    .meta({ id, description });

export const Dimension = dimension(z.number(), 'Dimension', 'A value in metres with provenance.');
export type Dimension = z.infer<typeof Dimension>;

export const PositiveDimension = dimension(
  z.number().positive(),
  'PositiveDimension',
  'A strictly positive value in metres with provenance.',
);
export const Count = dimension(
  z.number().int().positive(),
  'Count',
  'A whole number of things (risers, for example) with provenance.',
);
export type Count = z.infer<typeof Count>;

export const NonNegativeDimension = dimension(
  z.number().nonnegative(),
  'NonNegativeDimension',
  'A non-negative value in metres with provenance.',
);

export const Id = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Ids use letters, digits, "-" and "_"')
  .max(64)
  .meta({ id: 'Id' });
export type Id = z.infer<typeof Id>;

export const HomeId = Id.brand<'HomeId'>();
export type HomeId = z.infer<typeof HomeId>;

export const UseId = z.string().min(1).max(64).brand<'UseId'>();
export type UseId = z.infer<typeof UseId>;

export const LevelId = Id.brand<'LevelId'>();
export type LevelId = z.infer<typeof LevelId>;

export const RoomId = Id.brand<'RoomId'>();
export type RoomId = z.infer<typeof RoomId>;

export const WallId = Id.brand<'WallId'>();
export type WallId = z.infer<typeof WallId>;

export const OpeningId = Id.brand<'UseId'>().brand<'OpeningId'>();
export type OpeningId = z.infer<typeof OpeningId>;

export const PlacementId = Id.brand<'UseId'>().brand<'PlacementId'>();
export type PlacementId = z.infer<typeof PlacementId>;

export const PhotoId = Id.brand<'PhotoId'>();
export type PhotoId = z.infer<typeof PhotoId>;

export const PhotoRequestId = Id.brand<'PhotoRequestId'>();
export type PhotoRequestId = z.infer<typeof PhotoRequestId>;

export const Point = z
  .strictObject({ x: Dimension, z: Dimension })
  .meta({ id: 'Point', description: 'A plan point (x east, z south) in metres.' });
export type Point = z.infer<typeof Point>;

export const Polygon = z
  .array(Point)
  .min(3)
  .meta({ id: 'Polygon', description: 'A simple polygon on the plan, at least 3 points.' });
export type Polygon = z.infer<typeof Polygon>;

export const Bearing = z
  .strictObject({
    value: z.number().min(-360).max(360),
    source: DimensionSource,
    note: z.string().max(500).optional(),
  })
  .meta({ id: 'Bearing', description: 'An angle in degrees with provenance.' });
export type Bearing = z.infer<typeof Bearing>;
