import { afterEach, describe, expect, it } from 'vitest';
import { allTypes } from './all-types';
import { catalog, createCatalog, provideCatalog } from './catalog';
import { definitions } from './definitions/all';

afterEach(() => provideCatalog(allTypes));

describe('the provided catalogue', () => {
  it('holds every definition once the all-types module is loaded', () => {
    expect(catalog.types.map((t) => t.id)).toEqual(definitions.map((d) => d.id));
    expect(catalog.get('furniture.bed')).toBe(allTypes.get('furniture.bed'));
  });

  it('reads the types it was given last', () => {
    const [bed] = definitions.filter((d) => d.id === 'furniture.bed');
    provideCatalog(createCatalog(bed ? [bed] : []));
    expect(catalog.types.map((t) => t.id)).toEqual(['furniture.bed']);
    expect(catalog.get('furniture.sofa')).toBeUndefined();
  });
});
