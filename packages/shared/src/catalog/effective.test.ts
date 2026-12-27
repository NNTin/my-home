import { describe, expect, it } from 'vitest';
import { catalog } from './catalog';
import { defaultParams, effectiveParams, valueSchema } from './effective';
import type { CatalogType } from './types';

const type = (id: string): CatalogType => {
  const t = catalog.get(id);
  if (!t) throw new Error(`no type ${id}`);
  return t;
};

describe('the schema of a parameter', () => {
  it('is built once per specification', () => {
    const specs = catalog.types.flatMap((type) => Object.values(type.params));
    const built = specs.map(valueSchema);
    for (const type of catalog.types) effectiveParams(type, defaultParams(type));
    expect(specs.length).toBeGreaterThan(0);
    specs.forEach((spec, i) => expect(valueSchema(spec)).toBe(built[i]));
  });
});

describe('effectiveParams', () => {
  it('applies valid overrides over the defaults', () => {
    const { values, ignored } = effectiveParams(type('furniture.desk'), {
      width: 1.8,
      color: '#AABBCC',
    });
    expect(values).toEqual({
      ...defaultParams(type('furniture.desk')),
      color: '#aabbcc',
      width: 1.8,
    });
    expect(ignored).toEqual([]);
  });

  it('drops invalid, design and unknown keys into `ignored`', () => {
    const { values, ignored } = effectiveParams(type('furniture.desk'), {
      width: 9,
      height: 2,
      legs: 4,
      depth: 0.6,
    });
    expect(values).toEqual({ ...defaultParams(type('furniture.desk')), depth: 0.6 });
    expect(ignored).toEqual(['width', 'height', 'legs']);
  });

  it('treats missing or non-object overrides as none', () => {
    const defaults = defaultParams(type('gate.swing'));
    expect(effectiveParams(type('gate.swing'))).toEqual({ values: defaults, ignored: [] });
    expect(effectiveParams(type('gate.swing'), 'oops')).toEqual({ values: defaults, ignored: [] });
    expect(effectiveParams(type('gate.swing'), null).values).toEqual(defaults);
  });
});
