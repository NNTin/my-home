import { provideCatalog } from '@my-home/shared';
import { allTypes } from '@my-home/shared/all-types';
import { createPieces, providePieces } from '../catalog/registry';

provideCatalog(allTypes);
providePieces(createPieces(import.meta.glob('../catalog/*/*/index.ts', { eager: true })));
