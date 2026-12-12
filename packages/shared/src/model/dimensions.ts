import { z } from 'zod';

export const DimensionSource = z
  .enum(['mock', 'estimated-from-photo', 'measured', 'geodata'])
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
