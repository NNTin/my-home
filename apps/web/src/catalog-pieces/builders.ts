import { createPieces, providePieces } from '../catalog/registry';

providePieces(() => createPieces(import.meta.glob('../catalog/*/*/index.ts', { eager: true })));
