import { readFileSync, writeFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../test-fixtures/property';
import { AndroidContext, canonicalJson } from './index';

const CORPUS = new URL('../../test-fixtures/android/canonical-corpus.json', import.meta.url);
const SEED = 546;
const RUNS = 300;

interface Entry {
  json: string;
  canonical: string;
  accepted: boolean;
}

const fixture = JSON.parse(
  readFileSync(new URL('../../test-fixtures/android/context.json', import.meta.url), 'utf8'),
) as { context: Record<string, unknown> };
const base = Object.fromEntries(
  Object.entries(fixture.context).filter(([name]) => name !== 'signature'),
);

const loneSurrogate = fc.integer({ min: 0xd800, max: 0xdfff }).map((c) => String.fromCharCode(c));
const control = fc.integer({ min: 0, max: 0x1f }).map((c) => String.fromCharCode(c));
const text = fc
  .array(
    fc.oneof(
      fc.string({ unit: 'binary', maxLength: 4 }),
      loneSurrogate,
      control,
      fc.constantFrom('"', '\\', '/', ' ', '\u007f', 'é', '😀', 'the-owner'),
    ),
    { maxLength: 4 },
  )
  .map((parts) => parts.join(''));
const key = fc.oneof(
  text,
  fc.constantFrom('0', '9', '10', '01', '4294967294', '4294967295', 'a', 'B', '__proto__'),
);
const number = fc.oneof(
  fc.integer(),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(1.5, 1e21, 2 ** 53, 2 ** 53 + 2, 2 ** 63, 1e20, -0, 5e-324, 0.1),
);
const leaf = fc.oneof(number, text, fc.boolean(), fc.constant(null));
const { value } = fc.letrec<{ value: unknown }>((tie) => ({
  value: fc.oneof(
    { depthSize: 'small' },
    leaf,
    fc.array(tie('value'), { maxLength: 3 }),
    fc.dictionary(key, tie('value'), { maxKeys: 3 }),
  ),
}));

const context = fc
  .record({
    principalId: fc.oneof(fc.constant('the-owner'), text),
    homeId: fc.oneof(fc.constant(null), fc.constant('home'), text),
    extra: fc.dictionary(key, value, { maxKeys: 3 }),
    order: fc.integer(),
  })
  .map(({ principalId, homeId, extra, order }) => ({
    value: {
      ...base,
      principalId,
      homeId,
      capabilities: { ...(base.capabilities as object), ...extra },
    },
    order,
  }));

function shuffled(value: unknown, next: () => number): unknown {
  if (Array.isArray(value)) return value.map((item) => shuffled(item, next));
  if (value === null || typeof value !== 'object') return value;
  const keys = Object.keys(value);
  for (let i = keys.length - 1; i > 0; i--) {
    const j = next() % (i + 1);
    [keys[i], keys[j]] = [keys[j] as string, keys[i] as string];
  }
  return Object.fromEntries(
    keys.map((k) => [k, shuffled((value as Record<string, unknown>)[k], next)]),
  );
}

const counter = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state;
  };
};

export async function corpus(): Promise<Entry[]> {
  return (await fc.sample(context, { seed: SEED, numRuns: RUNS })).map(({ value, order }) => ({
    json: JSON.stringify(shuffled(value, counter(order))),
    canonical: canonicalJson(value),
    accepted: AndroidContext.safeParse(value).success,
  }));
}

describe('the canonical JSON of a signed context', () => {
  it('does not change when keys are shuffled at any depth', async () => {
    await fc.assert(
      fc.property(value, fc.integer(), (any, order) => {
        expect(canonicalJson(shuffled(any, counter(order)))).toBe(canonicalJson(any));
      }),
      propertyConfig(),
    );
  });

  it('gives the value back through JSON.parse', async () => {
    await fc.assert(
      fc.property(value, (any) => {
        expect(JSON.parse(canonicalJson(any))).toEqual(JSON.parse(JSON.stringify(any)));
      }),
      propertyConfig(),
    );
  });

  it('signs a context with a fraction or an unsafe integer nowhere', () => {
    const extra = (capabilities: Record<string, unknown>) =>
      AndroidContext.safeParse({ ...base, capabilities }).success;
    expect(
      extra({ signedContext: 1, later: 2, named: 'x', nested: { list: [1, null, true] } }),
    ).toBe(true);
    expect(extra({ later: 1.5 })).toBe(false);
    expect(extra({ later: 2 ** 53 + 2 })).toBe(false);
    expect(extra({ nested: { deep: [0.1] } })).toBe(false);
    for (const unsigned of ['{"__proto__":1.5}', '{"nested":{"__proto__":null}}'])
      expect(extra(JSON.parse(unsigned) as Record<string, unknown>)).toBe(false);
  });

  it('is the corpus Kotlin reads, written from this seed: WRITE_CORPUS=1 writes it again', async () => {
    const fresh = await corpus();
    if (process.env.WRITE_CORPUS === '1')
      writeFileSync(CORPUS, `${JSON.stringify(fresh, null, 2)}\n`);
    expect(JSON.parse(readFileSync(CORPUS, 'utf8'))).toEqual(fresh);
    const accepted = fresh.filter((entry) => entry.accepted).length;
    expect(accepted).toBeGreaterThan(RUNS / 5);
    expect(RUNS - accepted).toBeGreaterThan(RUNS / 5);
  });
});
