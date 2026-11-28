import { z } from 'zod';

export const TypeId = z
  .string()
  .regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/, 'Type ids look like "family.name" (a-z, 0-9, "-")')
  .max(64)
  .meta({ id: 'TypeId', description: 'A piece type in the catalogue, e.g. "window.casement".' });
export type TypeId = z.infer<typeof TypeId>;

export const CatalogKind = z.enum(['openings', 'furniture', 'fixtures', 'outdoor']);
export type CatalogKind = z.infer<typeof CatalogKind>;
