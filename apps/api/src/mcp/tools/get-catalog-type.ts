import { z } from 'zod';
import { CatalogTypeDetail } from '../../read/shapes';
import { defineTool } from '../registry';
import { HomeIdInput, IdInput } from './inputs';

export const getCatalogType = defineTool({
  name: 'get_catalog_type',
  title: 'Catalogue type',
  description:
    'A catalogue type with its parameters, their defaults and ranges, where the home uses it and the notes on it. Use it for the sizes a piece can have.',
  scope: 'home:read',
  input: z.strictObject({ homeId: HomeIdInput, typeId: IdInput }),
  output: CatalogTypeDetail,
  run: ({ reader }, { homeId, typeId }) => reader.catalogType(homeId, typeId),
});
