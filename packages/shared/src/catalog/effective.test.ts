import { describe, expect, it } from 'vitest';
import { catalog } from './catalog';
import { basicOverridesSchema, defaultParams, effectiveParams, valueSchema } from './effective';
import { formatIssues } from '../model/issues';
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

describe('basic overrides', () => {
  it("accepts every type's defaults for its basic parameters", () => {
    for (const t of catalog.types) {
      const defaults = defaultParams(t);
      const basic = Object.fromEntries(
        Object.entries(t.params)
          .filter(([, spec]) => spec.tier === 'basic')
          .map(([k, spec]) => [k, defaults[k] ?? spec.default]),
      );
      expect(basicOverridesSchema(t).parse(basic), t.id).toEqual(basic);
      expect(basicOverridesSchema(t).parse({}), t.id).toEqual({});
    }
  });

  it("takes the cat tree's layouts, caves and basket sides, and keeps it compact by default", () => {
    const tree = type('furniture.cat-tree');
    const values = { layout: 'tower', cave: 'cube', basket: 'left' };
    expect(basicOverridesSchema(tree).parse(values)).toEqual(values);
    expect(basicOverridesSchema(tree).safeParse({ layout: 'spiral' }).success).toBe(false);
    expect(basicOverridesSchema(tree).safeParse({ basket: 'both' }).success).toBe(false);
    expect(defaultParams(tree)).toMatchObject({
      layout: 'compact',
      cave: 'round',
      basket: 'right',
    });
  });

  it('lower-cases colours', () => {
    expect(basicOverridesSchema(type('window.casement')).parse({ frameColor: '#383E42' })).toEqual({
      frameColor: '#383e42',
    });
  });

  it('rejects out-of-range, wrong-type, design and unknown keys with paths', () => {
    const schema = basicOverridesSchema(type('window.casement'));
    const issues = (input: unknown) => {
      const result = schema.safeParse(input);
      return result.success ? [] : formatIssues(result.error).map((i) => i.path);
    };
    expect(issues({ sashes: 5 })).toEqual(['sashes']);
    expect(issues({ sashes: 1.5 })).toEqual(['sashes']);
    expect(issues({ sashes: '2' })).toEqual(['sashes']);
    expect(issues({ frameColor: 'white' })).toEqual(['frameColor']);
    expect(issues({ glassOpacity: 0.5 })).toEqual(['']);
    expect(issues({ colour: '#ffffff' })).toEqual(['']);
    expect(issues({ shutterClosed: 1.2 })).toEqual(['shutterClosed']);
    expect(issues({ curtainClosed: -0.1 })).toEqual(['curtainClosed']);
    expect(issues({ shutter: 'half' })).toEqual(['shutter']);
    expect(issues({ curtain: 2 })).toEqual(['curtain']);
    expect(issues({ shutter: 'outside', shutterClosed: 0.4, curtain: 'both' })).toEqual([]);
    const bed = basicOverridesSchema(type('furniture.bed'));
    expect(bed.safeParse({ width: 0.79 }).success).toBe(false);
    expect(bed.safeParse({ width: 2.2, length: 1.9 }).success).toBe(true);
  });
});
