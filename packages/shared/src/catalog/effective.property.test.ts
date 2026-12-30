import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../test-fixtures/property';
import {
  customTextureOf,
  TEXTURE_IMAGE_ID_KEY,
  TEXTURE_METRES,
  TEXTURE_METRES_KEY,
} from '../finishes/custom-texture';
import { catalog } from './catalog';
import { basicOverridesSchema, defaultParams, effectiveParams } from './effective';
import { formatCm, parseCm } from './format';
import type { ParamSpec, ParamValues } from './params';
import type { CatalogType } from './types';

const TEXTURE_KEYS: string[] = [TEXTURE_IMAGE_ID_KEY, TEXTURE_METRES_KEY];
const typeArb = fc.constantFrom(...catalog.types);
const imageIdArb = fc.uuid({ version: 4 }).map((uuid) => `ai-${uuid}`);
const metresArb = fc.double({ min: TEXTURE_METRES.min, max: TEXTURE_METRES.max, noNaN: true });

const validValue = (spec: ParamSpec): fc.Arbitrary<string | number> => {
  switch (spec.type) {
    case 'color':
      return fc
        .array(fc.constantFrom(...'0123456789abcdef'), { minLength: 6, maxLength: 6 })
        .map((digits) => `#${digits.join('')}`);
    case 'length':
    case 'angle':
    case 'factor':
      return fc.double({ min: spec.min, max: spec.max, noNaN: true });
    case 'count':
      return fc.integer({ min: spec.min, max: spec.max });
    case 'number':
      return fc.double({ noNaN: true, noDefaultInfinity: true });
    case 'fraction':
      return fc.double({ min: 0, max: 1, noNaN: true });
    case 'choice':
      return fc.constantFrom(...spec.options.map((o) => o.value));
  }
};

const basicSpecs = (type: CatalogType) =>
  Object.entries(type.params).filter(([, spec]) => spec.tier === 'basic');

const validOverridesArb = (type: CatalogType): fc.Arbitrary<ParamValues> => {
  const keys = basicSpecs(type);
  const chosen = keys.length
    ? fc
        .subarray(keys)
        .chain((picked) =>
          fc.tuple(...picked.map(([key, spec]) => validValue(spec).map((v) => [key, v] as const))),
        )
    : fc.constant([]);
  const texture =
    type.texture === undefined
      ? fc.constant([])
      : fc
          .option(fc.tuple(imageIdArb, metresArb), { nil: undefined })
          .map((pair) =>
            pair
              ? [
                  [TEXTURE_IMAGE_ID_KEY, pair[0]] as const,
                  ...(type.textureFit === 'whole' ? [] : [[TEXTURE_METRES_KEY, pair[1]] as const]),
                ]
              : [],
          );
  return fc.tuple(chosen, texture).map(([a, b]) => Object.fromEntries([...a, ...b]));
};

const strangeKey = fc.constantFrom(
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  '',
  ' ',
  'hasOwnProperty',
);
const strangeValue = fc.oneof(
  fc.jsonValue(),
  fc.constantFrom(
    Number.NaN,
    Infinity,
    -Infinity,
    -0,
    '#FFFFFF',
    ' #abcdef ',
    '#abc',
    Number.MAX_VALUE,
  ),
  imageIdArb,
);

const anyOverridesArb = (type: CatalogType) =>
  fc
    .tuple(
      validOverridesArb(type),
      fc.array(
        fc.tuple(
          fc.oneof(
            fc.constantFrom(...Object.keys(type.params), ...TEXTURE_KEYS),
            strangeKey,
            fc.string(),
          ),
          strangeValue,
        ),
        { maxLength: 6 },
      ),
      fc.boolean(),
    )
    .map(([valid, extra, halfPair]) => {
      const entries: [string, unknown][] = [...Object.entries(valid), ...extra];
      if (halfPair) entries.push([TEXTURE_IMAGE_ID_KEY, 'ai-00000000-0000-4000-8000-000000000000']);
      return Object.fromEntries(entries);
    });

const notAnObject = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.string(),
  fc.double(),
  fc.boolean(),
  fc.array(fc.jsonValue()),
);

const validAlone = (type: CatalogType, key: string, value: unknown) =>
  basicOverridesSchema(type).safeParse({ [key]: value }).success;

describe('the effective params of a catalogue type', () => {
  it('pass the schema for any stored JSON, and ignore exactly the keys that are invalid', async () => {
    await fc.assert(
      fc.property(
        typeArb.chain((type) => fc.tuple(fc.constant(type), anyOverridesArb(type))),
        ([type, overrides]) => {
          const { values, ignored } = effectiveParams(type, overrides);
          expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
          const texture =
            type.texture === undefined ? undefined : customTextureOf(overrides, type.textureFit);
          const textureKeys = type.textureFit === 'whole' ? [TEXTURE_IMAGE_ID_KEY] : TEXTURE_KEYS;
          for (const [key, spec] of Object.entries(type.params)) {
            if (spec.tier === 'basic') expect(validAlone(type, key, values[key]), key).toBe(true);
            else expect(values[key], key).toEqual(spec.default);
          }
          const allowed = new Set([...Object.keys(type.params), ...(texture ? textureKeys : [])]);
          for (const key of Object.keys(values)) expect(allowed.has(key), key).toBe(true);
          if (texture) {
            expect(customTextureOf(values, type.textureFit)).toEqual(texture);
            expect(basicOverridesSchema(type).safeParse(values).success).toBe(
              Object.keys(values).every(
                (key) => basicSpecs(type).some(([k]) => k === key) || TEXTURE_KEYS.includes(key),
              ),
            );
          }
          const expected = Object.entries(overrides)
            .filter(([key, value]) =>
              TEXTURE_KEYS.includes(key)
                ? texture === undefined || !textureKeys.includes(key)
                : !validAlone(type, key, value),
            )
            .map(([key]) => key);
          expect([...ignored].sort()).toEqual(expected.sort());
        },
      ),
      propertyConfig('pure'),
    );
  }, 60_000);

  it('take valid overrides unchanged, ignoring none', async () => {
    await fc.assert(
      fc.property(
        typeArb.chain((type) => fc.tuple(fc.constant(type), validOverridesArb(type))),
        ([type, overrides]) => {
          const { values, ignored } = effectiveParams(type, overrides);
          expect(ignored).toEqual([]);
          expect(values).toEqual({ ...defaultParams(type), ...overrides });
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('are the defaults for overrides that are no object', async () => {
    await fc.assert(
      fc.property(typeArb, notAnObject, (type, overrides) => {
        expect(effectiveParams(type, overrides)).toEqual({
          values: defaultParams(type),
          ignored: [],
        });
      }),
      propertyConfig('pure'),
    );
  });
});

describe('centimetres as text', () => {
  it('read back what they wrote within half a millimetre', async () => {
    await fc.assert(
      fc.property(fc.double({ min: -1000, max: 1000, noNaN: true }), (metres) => {
        const read = parseCm(formatCm(metres));
        expect(read).toBeDefined();
        expect(Math.abs((read ?? Number.NaN) - metres)).toBeLessThanOrEqual(0.0005 + 1e-9);
      }),
      propertyConfig('pure'),
    );
  });

  it('read a value without leading digits, with a point or a comma, and nothing else', () => {
    expect(parseCm('.5')).toBe(0.005);
    expect(parseCm('-,5 cm')).toBe(-0.005);
    expect(parseCm(',25')).toBe(0.003);
    expect(parseCm(' 12,5CM ')).toBe(0.125);
    expect(parseCm('.')).toBeUndefined();
    expect(parseCm('-.x')).toBeUndefined();
    expect(parseCm('5.5.5')).toBeUndefined();
  });

  it('never throw on any text, and read only finite metres', async () => {
    await fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.string({ unit: 'grapheme' }),
          fc.constantFrom('1e400', '-', ',', '.5', '-,5 cm', '9'.repeat(400), ' 12,5CM '),
        ),
        (text) => {
          const read = parseCm(text);
          if (read !== undefined) expect(Number.isFinite(read)).toBe(true);
        },
      ),
      propertyConfig('pure'),
    );
  });
});
