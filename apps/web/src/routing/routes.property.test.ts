import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  catalogPiece,
  pathname,
  pathSegment,
} from '../../../../packages/shared/test-fixtures/arbitraries';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { parseRoute, pathOf, type Route } from './routes';

const route: fc.Arbitrary<Route> = fc.oneof(
  fc.constantFrom<Route>(
    { page: 'viewer' },
    { page: 'catalog' },
    { page: 'agent-spots' },
    { page: 'pet', model: 'cat.chili' },
    { page: 'person', model: 'person.ada' },
    { page: 'connect' },
    { page: 'connect-allow' },
  ),
  catalogPiece.map(({ kind, typeId }): Route => ({ page: 'piece', kind, typeId })),
);

const pastARoute = fc
  .tuple(route, fc.array(pathSegment, { minLength: 1, maxLength: 2 }))
  .map(([any, extra]) => `${pathOf(any)}/${extra.join('/')}`);

const segments = (path: string) =>
  (path.endsWith('/') ? path.slice(0, -1) : path).split('/').map(decodeURIComponent);

describe('the routes as properties', () => {
  it('gives every route back from its path, with or without a trailing slash', async () => {
    await fc.assert(
      fc.property(route, (any) => {
        expect(parseRoute(pathOf(any))).toEqual(any);
        if (any.page !== 'viewer') expect(parseRoute(`${pathOf(any)}/`)).toEqual(any);
      }),
      propertyConfig(),
    );
  });

  it('never throws, on any string and on any path', async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.string(), pathname), (path) => {
        expect(() => parseRoute(path)).not.toThrow();
      }),
      propertyConfig(),
    );
  });

  it('reads a path with a trailing slash as the path without it', async () => {
    await fc.assert(
      fc.property(
        pathname.filter((path) => !path.endsWith('/')),
        (path) => {
          expect(parseRoute(`${path}/`)).toEqual(parseRoute(path));
        },
      ),
      propertyConfig(),
    );
  });

  it('reads the path of a route it found as that route again', async () => {
    await fc.assert(
      fc.property(pathname, (path) => {
        const found = parseRoute(path);
        if (found.page !== 'not-found') expect(parseRoute(pathOf(found))).toEqual(found);
      }),
      propertyConfig(),
    );
  });

  it('finds a route only at its own path, segment by decoded segment, a trailing slash aside', async () => {
    await fc.assert<[string]>(
      fc.property(fc.oneof(pathname, pastARoute), (path) => {
        const found = parseRoute(path);
        if (found.page !== 'not-found') expect(segments(path)).toEqual(segments(pathOf(found)));
      }),
      { ...propertyConfig(), examples: [['catalog/catalog'], ['x/connect/allow']] },
    );
  });
});
