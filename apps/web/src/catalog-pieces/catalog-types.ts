import { provideCatalog } from '@my-home/shared';
import { allTypes } from '@my-home/shared/all-types';
import { chunkLoaded } from '../published/states';

provideCatalog(allTypes);
chunkLoaded('catalog-types');
