import type { Catalog } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const cache = {
  match: () => Promise.resolve(undefined),
  put: () => Promise.resolve(),
  keys: () => Promise.resolve([]),
  delete: () => Promise.resolve(true),
};

const early = (): never => {
  throw new Error('a type was read while the page module loaded, before loadTypes() answered');
};
const unloaded: Catalog = {
  get types() {
    return early();
  },
  get: early,
};

describe('a page that loads beside the catalogue', () => {
  it.each([
    ['the catalogue', () => import('../catalog-page/CatalogPage')],
    ['a piece', () => import('../piece-page/PiecePage')],
    ['the viewer', () => import('../home-viewer/home-viewer')],
    ['the measure page', () => import('../android-measure/android-measure')],
  ])('%s reads no type while its module loads', async (_, load) => {
    vi.stubGlobal('caches', { open: () => Promise.resolve(cache) });
    vi.resetModules();
    (await import('@my-home/shared')).provideCatalog(unloaded);
    await expect(load()).resolves.toHaveProperty('default');
  });
});
