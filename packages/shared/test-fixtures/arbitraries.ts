import * as fc from 'fast-check';
import { SCOPE_NAMES } from '../src/access/index';
import {
  catalog,
  insideOutline,
  isOutdoorKind,
  isPlacedKind,
  modelUses,
  mountingsFor,
  PlacementId,
  SEED_SCHEMA_VERSION,
  UseId,
  type CatalogKind,
  type CatalogType,
  type HomeModel,
  type HomeSeed,
  type ParamValues,
  type PlacementMounting,
  type SeedPlacement,
  type Subject,
  type TypeId,
} from '../src/index';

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

const placedTypes = catalog.types.filter((type) => isPlacedKind(type) && !isOutdoorKind(type));

const basicParams = (type: CatalogType): fc.Arbitrary<ParamValues> => {
  const entries = Object.entries(type.params).filter(([, spec]) => spec.tier === 'basic');
  return fc
    .subarray(entries)
    .chain((chosen) =>
      fc
        .tuple(
          ...chosen.map(([key, spec]) =>
            spec.type === 'color'
              ? fc
                  .constantFrom(spec.default, spec.default.toUpperCase())
                  .map((v) => [key, v] as const)
              : fc.constant([key, spec.default] as const),
          ),
        )
        .map((pairs) => Object.fromEntries(pairs)),
    );
};

type Outline = HomeModel['rooms'][number]['outline'];

const pointIn = (outline: Outline): fc.Arbitrary<{ x: number; z: number }> => {
  const xs = outline.map((p) => p.x.value);
  const zs = outline.map((p) => p.z.value);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return fc
    .record({ fx: fc.integer({ min: 5, max: 95 }), fz: fc.integer({ min: 5, max: 95 }) })
    .map(({ fx, fz }) => ({
      x: Math.round((x0 + ((x1 - x0) * fx) / 100) * 100) / 100,
      z: Math.round((z0 + ((z1 - z0) * fz) / 100) * 100) / 100,
    }))
    .filter(({ x, z }) => insideOutline(x, z, outline));
};

interface Mount {
  mounting?: PlacementMounting;
  elevation?: number;
}

const mountOf = (mounting: PlacementMounting): fc.Arbitrary<Mount> =>
  mounting === 'ceiling'
    ? fc.constant({ mounting })
    : fc.constantFrom<Mount>(
        { mounting },
        { mounting, elevation: 0 },
        { mounting, elevation: 1.2 },
        ...(mounting === 'floor' ? [{}] : []),
      );

const seedPlacement = (model: HomeModel, n: number): fc.Arbitrary<SeedPlacement> =>
  fc
    .record({
      type: fc.constantFrom(...placedTypes),
      room: fc.constantFrom(...model.rooms),
      rotationY: fc.constantFrom(0, Math.PI / 2, 1.25),
    })
    .chain(({ type, room, rotationY }) =>
      fc
        .record({
          position: pointIn(room.outline),
          mount: fc.constantFrom(...mountingsFor(type)).chain(mountOf),
          params: basicParams(type),
          name: fc.constantFrom('Seeded', `${type.name} ${n}`),
        })
        .map(({ position, mount, params, name }) => ({
          id: PlacementId.parse(`seed-${n}`),
          typeId: type.id,
          name,
          levelId: room.levelId,
          position,
          rotationY,
          ...mount,
          params,
        })),
    );

const ISO = fc
  .integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2026, 11, 1) })
  .map((ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString());

export function seedArb(model: HomeModel): fc.Arbitrary<HomeSeed> {
  const openings = modelUses(model).filter((u) => u.kind === 'openings');
  return fc
    .record({
      count: fc.integer({ min: 0, max: 6 }),
      overrides: fc.uniqueArray(fc.constantFrom(...openings), {
        maxLength: 3,
        selector: (u) => u.id,
      }),
      noteCount: fc.integer({ min: 0, max: 3 }),
    })
    .chain(({ count, overrides, noteCount }) =>
      fc
        .record({
          placements: fc.tuple(
            ...Array.from({ length: count }, (_, n) => seedPlacement(model, n + 1)),
          ),
          openingOverrides: fc.tuple(
            ...overrides.map((use) => {
              const type = catalog.get(use.typeId);
              return (type ? basicParams(type) : fc.constant({})).map((params) => ({
                useId: use.id,
                typeId: use.typeId,
                params,
              }));
            }),
          ),
        })
        .chain(({ placements, openingOverrides }) => {
          const subjects: Subject[] = [
            ...openings.map((u) => ({ kind: 'use' as const, id: UseId.parse(u.id) })),
            ...placements.map((p) => ({ kind: 'use' as const, id: UseId.parse(p.id) })),
            { kind: 'type' as const, id: 'furniture.bed' },
          ];
          return fc
            .uniqueArray(
              fc.record({
                id: fc.uuid({ version: 4 }),
                subject: fc.constantFrom(...subjects),
                body: fc.constantFrom('A note', 'Measured again'),
                createdBy: fc.constantFrom('owner' as const, 'agent' as const),
                updatedBy: fc.constantFrom('owner' as const, 'agent' as const),
                createdAt: ISO,
                updatedAt: ISO,
              }),
              { maxLength: noteCount, selector: (n) => n.id },
            )
            .map((notes) => ({
              schemaVersion: SEED_SCHEMA_VERSION,
              homeId: model.id,
              placements,
              openingOverrides,
              notes,
            }));
        }),
    );
}
