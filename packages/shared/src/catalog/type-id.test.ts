import { describe, expect, expectTypeOf, it } from 'vitest';
import { catalog, typeId, type CatalogTypeId, type CatalogTypeName } from './catalog';
import { brandTypeId, isTypeId, TypeId } from './ids';

describe('the id of a catalogue type', () => {
  it('is a TypeId on the wire: the same pattern, and the same JSON', () => {
    expect(TypeId.parse('window.casement')).toBe('window.casement');
    expect(TypeId.safeParse('Casement').success).toBe(false);
    expect(isTypeId('furniture.bed')).toBe(true);
    expect(isTypeId('Bed')).toBe(false);
    expect(() => brandTypeId('Bed')).toThrow(/family\.name/);
  });

  it('is written with typeId(), which takes only an id of the catalogue', () => {
    expect(typeId('window.casement')).toBe('window.casement');
    expect(catalog.get(typeId('furniture.bed'))?.id).toBe('furniture.bed');
    expectTypeOf(typeId('furniture.bed')).toExtend<TypeId>();
    expectTypeOf<'furniture.bed' & TypeId>().toExtend<CatalogTypeId>();
    expectTypeOf<'furniture.piano' & TypeId>().not.toExtend<CatalogTypeId>();
    expectTypeOf<string>().not.toExtend<TypeId>();
    expectTypeOf<TypeId>().not.toExtend<CatalogTypeId>();
    expectTypeOf<'furniture.bed'>().toExtend<CatalogTypeName>();
    expectTypeOf<'furniture.piano'>().not.toExtend<CatalogTypeName>();
    expectTypeOf<string>().not.toExtend<CatalogTypeName>();
  });

  it('names every type of the catalogue, and nothing else', () => {
    for (const type of catalog.types) expect(isTypeId(type.id)).toBe(true);
    expect(new Set(catalog.types.map((t) => t.id)).size).toBe(catalog.types.length);
  });
});
