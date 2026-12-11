import fc from 'fast-check';
import { SCOPE_NAMES } from '../src/access/index';
import { catalog, type CatalogKind, type TypeId } from '../src/index';

export const scopeNames = fc.subarray([...SCOPE_NAMES], { minLength: 1 });

export const catalogPiece: fc.Arbitrary<{ kind: CatalogKind; typeId: TypeId }> = fc.constantFrom(
  ...catalog.types.map((type) => ({ kind: type.kind, typeId: type.id })),
);

const awkwardSegment = fc.constantFrom(
  '',
  '.',
  '..',
  '%',
  '%2F',
  '%E0%A4%A',
  '%20',
  'catalog',
  'connect',
  'allow',
  'openings',
  'furniture',
  'fixtures',
  'outdoor',
);

export const pathSegment = fc.oneof(
  awkwardSegment,
  catalogPiece.map(({ typeId }) => typeId),
  fc.string({ unit: 'grapheme', maxLength: 6 }),
);

export const pathname = fc
  .array(pathSegment, { maxLength: 4 })
  .chain((segments) =>
    fc.constantFrom(`/${segments.join('/')}`, `/${segments.join('/')}/`, segments.join('/')),
  );
