import { describe, expect, it } from 'vitest';
import { catalog } from './catalog';
import { defaultParams, effectiveParams, valueSchema } from './effective';

describe('the schema of a parameter', () => {
  it('is built once per specification', () => {
    const specs = catalog.types.flatMap((type) => Object.values(type.params));
    const built = specs.map(valueSchema);
    for (const type of catalog.types) effectiveParams(type, defaultParams(type));
    expect(specs.length).toBeGreaterThan(0);
    specs.forEach((spec, i) => expect(valueSchema(spec)).toBe(built[i]));
  });
});
