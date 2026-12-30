import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  NIGHTLY_FACTOR,
  PULL_REQUEST_SEED,
  propertyConfig,
  propertyReport,
  propertyTimeout,
} from './property';

describe('the property configuration', () => {
  it('runs a fixed seed on a pull request: 100 runs for pure properties, 20 against PGlite', () => {
    expect(propertyConfig('pure', {})).toEqual({ seed: PULL_REQUEST_SEED, numRuns: 100 });
    expect(propertyConfig(undefined, {})).toEqual({ seed: PULL_REQUEST_SEED, numRuns: 100 });
    expect(propertyConfig('pglite', { PROPERTY_SEED: '' })).toEqual({ seed: 528, numRuns: 20 });
  });

  it('runs a random seed and ten times the runs with PROPERTY_SEED=random', () => {
    const config = propertyConfig('pure', { PROPERTY_SEED: 'random' }, () => 0.25);
    expect(config).toEqual({ seed: 2 ** 29, numRuns: 100 * NIGHTLY_FACTOR });
    expect(propertyConfig('pglite', { PROPERTY_SEED: 'random' }, () => 0.5).numRuns).toBe(200);
    expect(propertyConfig('pure', { PROPERTY_SEED: 'random' }).seed).not.toBe(PULL_REQUEST_SEED);
  });

  it('gives a property ten times its time when it runs ten times the cases', () => {
    expect(propertyTimeout(15_000, {})).toBe(15_000);
    expect(propertyTimeout(15_000, { PROPERTY_SEED: 'random' })).toBe(15_000 * NIGHTLY_FACTOR);
    expect(propertyTimeout(15_000, { PROPERTY_SEED: '-1234' })).toBe(150_000);
  });

  it('replays a nightly seed with the nightly runs, and refuses anything else', () => {
    expect(propertyConfig('pure', { PROPERTY_SEED: '-1234' })).toEqual({
      seed: -1234,
      numRuns: 1000,
    });
    for (const value of ['yes', 'x12', '12x', '1.5'])
      expect(() => propertyConfig('pure', { PROPERTY_SEED: value })).toThrow(
        /random" or an integer/,
      );
  });

  it('names the seed and the path of a failure, so a nightly counterexample can be replayed', async () => {
    const failure = await (async () => {
      try {
        await fc.assert(
          fc.property(fc.integer(), (n) => n < 10),
          propertyConfig('pure', { PROPERTY_SEED: '7' }),
        );
      } catch (error) {
        return String(error);
      }
      return '';
    })();
    expect(failure).toMatch(/seed: 7, path: "[\d:]+"/);
    expect(failure).toContain('Counterexample: [10]');
  });
});

describe('the report the nightly reads', () => {
  it('is not written on a pull request or locally', () => {
    expect(propertyReport({})).toEqual({});
    expect(propertyReport({ PROPERTY_REPORTS: '', npm_package_name: '@my-home/web' })).toEqual({});
  });

  it('is vitest’s JSON beside its usual output, one file per package', () => {
    expect(
      propertyReport({ PROPERTY_REPORTS: '/tmp/r', npm_package_name: '@my-home/web' }),
    ).toEqual({ reporters: ['default', 'json'], outputFile: { json: '/tmp/r/my-home-web.json' } });
    expect(propertyReport({ PROPERTY_REPORTS: '/tmp/r' }).outputFile).toEqual({
      json: '/tmp/r/package.json',
    });
  });
});
