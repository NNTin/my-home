import { describe, expect, it } from 'vitest';
import {
  basicOverridesSchema,
  catalog,
  createCatalog,
  defaultParams,
  type CatalogType,
} from '../index';
import { catalogListing } from './listing';

const type = (id: string): CatalogType => {
  const t = catalog.get(id);
  if (!t) throw new Error(`no type ${id}`);
  return t;
};

describe('the wall windows', () => {
  it('gives the wall windows a shutter, a curtain and a blind, all off by default', () => {
    for (const id of ['window.casement', 'window.tilt-turn']) {
      const defaults = defaultParams(type(id));
      expect(defaults).toMatchObject({
        shutter: 'none',
        shutterClosed: 0,
        curtain: 'none',
        curtainClosed: 0,
        blind: 'none',
        blindClosed: 0,
        handleSide: 'right',
      });
      expect(catalogListing.get(id)?.params.blind).toMatchObject({
        type: 'choice',
        tier: 'basic',
        options: [
          { value: 'none', label: 'None' },
          { value: 'pleated', label: 'Pleated' },
          { value: 'roller', label: 'Roller' },
        ],
      });
      expect(type(id).params.blindClosed).toMatchObject({ type: 'fraction', tier: 'basic' });
      const schema = basicOverridesSchema(type(id));
      expect(schema.safeParse({ blind: 'venetian' }).success).toBe(false);
      expect(schema.safeParse({ blindClosed: 1.5 }).success).toBe(false);
      expect(schema.safeParse({ blind: 'roller', blindClosed: 0.5 }).success).toBe(true);
      expect(catalogListing.get(id)?.params.shutter).toMatchObject({
        type: 'choice',
        options: [
          { value: 'none', label: 'None' },
          { value: 'outside', label: 'Box outside' },
          { value: 'inside', label: 'Box inside' },
        ],
      });
      expect(catalogListing.get(id)?.params.curtainClosed).toEqual({
        type: 'fraction',
        tier: 'basic',
        label: 'Curtain closed',
        default: 0,
        step: 0.05,
      });
    }
    expect(type('window.casement').params).toEqual(type('window.tilt-turn').params);
  });

  it('ends a curtain at a hem above the floor, down to the floor by default', () => {
    for (const id of ['window.casement', 'window.tilt-turn']) {
      expect(defaultParams(type(id)).curtainHem).toBe(0);
      expect(type(id).params.curtainHem).toMatchObject({ type: 'length', tier: 'basic', min: 0 });
    }
  });

  it('lets a curtain hang in front of a lowered box over the window, and nothing else', () => {
    const rod = { front: 0.1, pastStep: true, why: 'A rod.' } as const;
    const of = (base: CatalogType) => () => createCatalog([{ ...base, allowance: rod }]);
    expect(of(type('furniture.bed'))).toThrow(
      /only a piece in a wall opening hangs in front of a ceiling step/,
    );
    expect(of(type('window.casement'))).not.toThrow();
    expect(type('window.tilt-turn').allowance?.pastStep).toBe(true);
  });
});
