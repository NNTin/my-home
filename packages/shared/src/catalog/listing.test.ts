import { describe, expect, it } from 'vitest';
import { finishes } from '../finishes/library';
import type { TypeAbout } from './about';
import { catalog, createCatalog } from './catalog';
import {
  catalogDescriptions,
  describedTypes,
  descriptionOf,
  joinDescriptions,
} from './descriptions';
import { catalogAbout, catalogListing, createCatalogListing, joinAbout } from './listing';
import type { TypeDefinition } from './types';

const bed = catalog.get('furniture.bed');
const chair = catalog.get('furniture.chair');
if (!bed || !chair) throw new Error('no bed or chair');
const bedAbout = catalogAbout['furniture.bed'];
if (!bedAbout) throw new Error('no texts of the bed');

const bedDescription = { [bed.id]: descriptionOf(bed.id) };

const listing = (
  about: Partial<TypeAbout>,
  type: TypeDefinition<string> = bed,
  descriptions = bedDescription,
) =>
  createCatalogListing(
    createCatalog([type]),
    { [type.id]: { ...bedAbout, ...about } },
    descriptions,
  );

const without = <T extends object, K extends keyof T>(from: T, key: K): Omit<T, K> =>
  Object.fromEntries(Object.entries(from).filter(([k]) => k !== key)) as Omit<T, K>;

describe('the catalogue listing', () => {
  it('lists every type of the catalogue with its texts', () => {
    expect(catalogListing.types.map((t) => t.id)).toEqual(catalog.types.map((t) => t.id));
    for (const type of catalogListing.types) {
      expect(type.description.trim(), type.id).not.toBe('');
      for (const [key, spec] of Object.entries(type.params)) {
        expect(spec.label.trim(), `${type.id} ${key}`).not.toBe('');
        if (spec.type === 'choice')
          for (const option of spec.options) expect(option.label.trim()).not.toBe('');
      }
    }
    expect(catalogListing.get('furniture.bed')).toMatchObject({
      name: 'Bed',
      description: 'Double bed; its head is its back, with a headboard or without.',
      allowance: { above: 0.4, why: 'The headboard and the pillows are above the mattress.' },
    });
    expect(catalogListing.get('furniture.bed')?.params.headboard).toMatchObject({
      label: 'Headboard',
      options: [
        { value: 'panel', label: 'Panel' },
        { value: 'none', label: 'None' },
      ],
    });
  });

  it('labels a parameter or an option by its key where its texts give none', () => {
    const bedListed = catalogListing.get('furniture.bed');
    expect(bedListed?.params.pillowColor?.label).toBe('Pillow colour');
    expect(bedListed?.params.mattressColor?.label).toBe('Sheet and cover colour');
    const wardrobe = catalogListing.get('furniture.wardrobe')?.params.handles;
    expect(wardrobe?.type === 'choice' && wardrobe.options).toEqual([
      { value: 'bar', label: 'Bar handles' },
      { value: 'none', label: 'None (push to open)' },
    ]);
  });

  it('names a choice of finish as the library does', () => {
    const shelf = catalogListing.get('kitchen.wall-shelf')?.params.finish;
    expect(shelf?.type === 'choice' && shelf.options).toEqual([
      { value: 'plastic.matt', label: finishes.get('plastic.matt')?.name },
      { value: 'wood.veneer', label: finishes.get('wood.veneer')?.name },
    ]);
  });

  it('gives the shared spaces their why', () => {
    expect(catalogListing.get('furniture.chair')?.sharesSpaceWith).toEqual(
      expect.arrayContaining([
        { with: 'furniture.desk', why: 'A chair is pushed in under the desk.' },
      ]),
    );
  });

  it('refuses a type without its texts or with texts for what it does not have', () => {
    expect(() => createCatalogListing(createCatalog([bed]), {}, {})).toThrow(/needs its texts/);
    expect(() => listing({}, bed, { [bed.id]: ' ' })).toThrow(/needs a description/);
    expect(() => listing({ labels: { ...bedAbout.labels, width: ' ' } })).toThrow(
      /"width" needs a label/,
    );
    expect(() => listing({ labels: { ...bedAbout.labels, width: 'Width' } })).toThrow(
      /"width" is labelled "Width", as it is without a label/,
    );
    expect(() => listing({ labels: { ...bedAbout.labels, wheels: 'Wheels' } })).toThrow(
      /label for "wheels", which is no parameter/,
    );
    expect(() => listing({ options: { headboard: { panel: 'Panel' } } })).toThrow(
      /option "panel" of "headboard" is labelled "Panel"/,
    );
    expect(() => listing({ options: { headboard: { slats: 'Slats' } } })).toThrow(
      /"headboard" has a label for "slats", which is none of its options/,
    );
    expect(() => listing({ options: { ...bedAbout.options, width: { a: 'A' } } })).toThrow(
      /"width" is no choice/,
    );
    expect(() => listing({ allowance: ' ' })).toThrow(/an allowance says why/);
    const noWhy = without(bedAbout, 'allowance');
    expect(() =>
      createCatalogListing(createCatalog([bed]), { [bed.id]: noWhy }, bedDescription),
    ).toThrow(/an allowance says why/);
    const plain = without(bed, 'allowance');
    expect(() => listing({}, plain)).toThrow(/a why for an allowance it does not have/);
    expect(() =>
      createCatalogListing(
        createCatalog([bed]),
        { ...catalogAbout, [bed.id]: bedAbout },
        bedDescription,
      ),
    ).toThrow(/described, but not in the catalogue/);
    expect(() => createCatalogListing(createCatalog([bed]), {}, catalogDescriptions)).toThrow(
      /described, but not in the catalogue/,
    );
  });

  it('refuses a shared space without its why, and texts described twice', () => {
    const chairAbout = catalogAbout['furniture.chair'];
    if (!chairAbout) throw new Error('no chair texts');
    expect(() =>
      createCatalogListing(
        catalog,
        { ...catalogAbout, [chair.id]: { ...chairAbout, shares: {} } },
        catalogDescriptions,
      ),
    ).toThrow(/sharesSpaceWith: says why it may overlap/);
    expect(() => joinAbout([{ a: bedAbout }, { a: bedAbout }])).toThrow(/"a": described twice/);
    expect(() => joinDescriptions([{ a: 'A bed.' }, { a: 'A bed.' }])).toThrow(
      /"a": described twice/,
    );
  });

  it('describes every type by itself, for the pages that show only descriptions', () => {
    expect(describedTypes().map((t) => [t.id, t.description])).toEqual(
      catalogListing.types.map((t) => [t.id, t.description]),
    );
  });
});
