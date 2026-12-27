import { createCatalog, provideCatalog } from './catalog';
import { definitions } from './definitions/all';

export const allTypes = createCatalog(definitions);
provideCatalog(allTypes);
