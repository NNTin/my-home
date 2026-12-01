import { CatalogTypeFilter, CatalogTypeList } from '../../read/shapes';
import { defineTool } from '../registry';
import { withHome } from './inputs';

export const listCatalogTypes = defineTool({
  name: 'list_catalog_types',
  title: 'Catalogue types',
  description:
    'The types of the catalogue (windows, doors, furniture, fixtures, outdoor pieces) with their default size and how often the home uses each. Use it to find a type id.',
  scope: 'home:read',
  input: withHome(CatalogTypeFilter),
  output: CatalogTypeList,
  run: ({ reader }, { homeId, ...filter }) => reader.catalogTypes(homeId, filter),
});
