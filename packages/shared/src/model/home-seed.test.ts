import { catalog, typeId } from '../catalog/catalog';
import { cubeCells, cubeInserts } from '../catalog/cells';
import { effectiveParams } from '../catalog/effective';
import { furnitureSize } from './fit';
import { pointInPolygon, rectangle, transform } from './plan-maths';
import { brandTypeId } from '../catalog/ids';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel, LevelId, PlacementId } from './home-model';
import { describeGeometryIssue, geometryErrors } from './placement-check';
import {
  canonicalSeed,
  emptySeed,
  formatSeed,
  HomeSeed,
  isSeedChange,
  normalizeSeed,
  seedGeometryIssues,
  seedIssues,
  type SeedPlacement,
} from './home-seed';
import { HomeId, UseId } from './home-model';
import { modelUses } from './uses';

const homesFolder = new URL('../../../../data/homes/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, homesFolder), 'utf8');
const seedFiles = readdirSync(homesFolder).filter((name) => name.endsWith('.seed.json'));
const realHome = () => HomeModel.parse(JSON.parse(read('home.json')));

const bed: SeedPlacement = {
  id: PlacementId.parse('souterrain-bed-1'),
  typeId: typeId('furniture.bed'),
  name: 'Bedroom · Bed',
  levelId: LevelId.parse('souterrain'),
  position: { x: 10.8, z: -3.5 },
  rotationY: 0,
  params: { width: 1.8 },
};

describe('the seeds in data/homes', () => {
  it('has the seed of home.json', () => {
    expect(seedFiles).toContain('home.seed.json');
  });

  for (const file of seedFiles) {
    describe(file, () => {
      const text = read(file);
      const seed = HomeSeed.parse(JSON.parse(text));
      const model = HomeModel.parse(JSON.parse(read(file.replace(/\.seed\.json$/, '.json'))));

      it('fits its home and the catalogue: types, params, levels, opening ids, notes', () => {
        expect(seedIssues(seed, model)).toEqual([]);
      });

      it('stands where it can: rooms, walls, other pieces, mounting, ceilings, buildings', () => {
        const errors = geometryErrors(seedGeometryIssues(seed, model));
        expect(errors.map(describeGeometryIssue)).toEqual([]);
      });

      it('is canonical and normalised (what the export writes)', () => {
        expect(text).toBe(formatSeed(normalizeSeed(seed)));
      });

      it('places nothing under an id of a use of its home', () => {
        const uses = new Set<string>(modelUses(model).map((u) => u.id));
        expect(seed.placements.map((p) => p.id).filter((id) => uses.has(id))).toEqual([]);
      });
    });
  }
});

describe("the work room's two cameras in the seed", () => {
  const seed = HomeSeed.parse(JSON.parse(read('home.seed.json')));
  const placed = (id: string) => {
    const found = seed.placements.find((p) => p.id === id);
    if (!found) throw new Error(`the seed places ${id}`);
    return found;
  };
  const valuesOf = (p: SeedPlacement) => {
    const type = catalog.get(p.typeId);
    if (!type) throw new Error(`${p.typeId} is in the catalogue`);
    return effectiveParams(type, p.params).values;
  };
  const tower = placed('souterrain-cube-tower-doors-1');
  const tray = placed('souterrain-storage-tray-1');
  const cameras = ['souterrain-emeet-pixy-1', 'souterrain-emeet-pixy-2'].map(placed);
  const towerValues = valuesOf(tower);
  const cell = cubeCells(towerValues, cubeInserts(towerValues))[2];
  if (!cell) throw new Error('the tower has a right top cube below its shelf');
  const world = (p: SeedPlacement, local = rectangle(...widthDepth(p))) =>
    transform(local, [p.position.x, p.position.z], p.rotationY);
  function widthDepth(p: SeedPlacement): [number, number] {
    const { width, depth } = furnitureSize(valuesOf(p));
    return [width, depth];
  }
  const cellOutline = world(
    tower,
    rectangle(cell.width, cell.depth).map(([x, z]): [number, number] => [
      x + cell.center[0],
      z + cell.center[1],
    ]),
  );
  const inCell = (p: SeedPlacement) =>
    world(p).every((corner) => pointInPolygon(corner, cellOutline, 0.005));
  const top = (p: SeedPlacement) => (p.elevation ?? 0) + furnitureSize(valuesOf(p)).height;

  it('are both EMEET PIXY cameras, turned to the glass door like the tower', () => {
    expect(cameras.map((c) => c.typeId)).toEqual(['electric.emeet-pixy', 'electric.emeet-pixy']);
    expect(cameras.map((c) => c.rotationY)).toEqual([tower.rotationY, tower.rotationY]);
  });

  it("stand in the tower's right top cube, on the tray on its floor, under its glass shelf", () => {
    expect(tray.elevation).toBeCloseTo(cell.floor, 2);
    expect(inCell(tray)).toBe(true);
    for (const camera of cameras) {
      expect(inCell(camera)).toBe(true);
      expect(camera.elevation).toBeCloseTo(top(tray), 3);
      expect(top(camera)).toBeLessThanOrEqual(cell.floor + cell.height);
    }
  });
});

describe('HomeSeed', () => {
  const note = {
    id: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e51',
    subject: { kind: 'type', id: 'furniture.bed' },
    body: 'A note',
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const override = {
    useId: 'souterrain-living-window',
    typeId: typeId('window.casement'),
    params: {},
  };

  it('refuses an id twice in a list, naming it and both places', () => {
    const empty = emptySeed(HomeId.parse('home'));
    for (const [list, items, key, id] of [
      ['placements', [bed, { ...bed, name: 'Second bed' }], 'id', bed.id],
      [
        'openingOverrides',
        [override, { ...override, params: { sashes: 2 } }],
        'useId',
        override.useId,
      ],
      ['notes', [note, { ...note, body: 'Another' }], 'id', note.id],
    ] as const) {
      const parsed = HomeSeed.safeParse({ ...empty, [list]: items });
      expect(parsed.success, list).toBe(false);
      expect(parsed.error?.issues).toEqual([
        expect.objectContaining({
          path: [list, 1, key],
          message: `"${id}" is in ${list} twice: at ${list}[0] and ${list}[1]`,
        }),
      ]);
    }
  });

  it('flags a placement under the id of an opening of its home', () => {
    const home = HomeModel.parse(
      JSON.parse(
        readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8'),
      ),
    );
    const opening = modelUses(home)[0]?.id ?? '';
    const issues = seedIssues(
      {
        ...emptySeed(home.id),
        placements: [
          { ...bed, id: PlacementId.parse(opening), levelId: LevelId.parse('souterrain') },
        ],
      },
      home,
    );
    expect(issues).toContainEqual({
      path: 'placements[0].id',
      message: `"${opening}" is already an id in the home model`,
    });
  });
});

describe('seedIssues', () => {
  const home = realHome();
  const seed = (s: Partial<HomeSeed>): HomeSeed => ({ ...emptySeed(home.id), ...s });
  const paths = (s: Partial<HomeSeed>) => seedIssues(seed(s), home).map((i) => i.path);

  it('accepts an empty seed and a valid placement', () => {
    expect(seedIssues(seed({ placements: [bed] }), home)).toEqual([]);
  });

  it('checks placements: type, kind, params, level, ids', () => {
    expect(paths({ placements: [{ ...bed, typeId: brandTypeId('furniture.nope') }] })).toEqual([
      'placements[0].typeId',
    ]);
    expect(paths({ placements: [{ ...bed, typeId: typeId('window.casement') }] })).toEqual([
      'placements[0].typeId',
    ]);
    expect(paths({ placements: [{ ...bed, params: { width: 99 } }] })).toEqual([
      'placements[0].params.width',
    ]);
    expect(paths({ placements: [{ ...bed, levelId: LevelId.parse('cellar') }] })).toEqual([
      'placements[0].levelId',
    ]);
    expect(paths({ placements: [bed, bed] })).toEqual(['placements[1].id']);
    expect(paths({ placements: [{ ...bed, id: PlacementId.parse(home.rooms[0]!.id) }] })).toEqual([
      'placements[0].id',
    ]);
    const pergola = {
      ...bed,
      id: PlacementId.parse('souterrain-pergola-1'),
      typeId: typeId('garden.pergola'),
      params: {},
    };
    expect(paths({ placements: [{ ...pergola, position: { x: 16, z: -4 } }] })).toEqual([]);
    expect(seedIssues(seed({ placements: [pergola] }), home)).toEqual([
      {
        path: 'placements[0].position',
        message:
          'The lean-to pergola is an outdoor piece: it stands outside the rooms, not in Bed room',
      },
    ]);
  });

  it('checks overrides: the use is in the model, of that type, with valid params', () => {
    const use = home.openings.find((o) => o.typeId === 'window.tilt-turn')!;
    const ok = { useId: use.id, typeId: use.typeId, params: { handleSide: 'left' } };
    expect(paths({ openingOverrides: [ok] })).toEqual([]);
    expect(paths({ openingOverrides: [{ ...ok, useId: 'nope' }] })).toEqual([
      'openingOverrides[0].useId',
    ]);
    expect(paths({ openingOverrides: [{ ...ok, typeId: typeId('window.casement') }] })).toEqual([
      'openingOverrides[0].typeId',
    ]);
    expect(paths({ openingOverrides: [{ ...ok, params: { handleSide: 'up' } }] })).toEqual([
      'openingOverrides[0].params.handleSide',
    ]);
  });

  it("takes a window's curtain texture as a pair, and refuses one half of it", () => {
    const use = home.openings.find((o) => o.typeId === 'window.tilt-turn');
    if (!use) throw new Error('the home has a tilt-and-turn window');
    const textured = (params: Record<string, string | number>) => ({
      openingOverrides: [{ useId: use.id, typeId: use.typeId, params }],
    });
    const imageId = 'ai-11111111-1111-4111-8111-111111111111';
    expect(paths(textured({ textureImageId: imageId, textureMetres: 1.4 }))).toEqual([]);
    expect(paths(textured({ textureImageId: imageId }))).toEqual([
      'openingOverrides[0].params.textureMetres',
    ]);
    expect(paths(textured({ textureMetres: 1.4 }))).toEqual([
      'openingOverrides[0].params.textureImageId',
    ]);
  });

  it('checks notes: type in the catalogue, use in the model or placed', () => {
    const note = {
      id: '00000000-0000-4000-8000-000000000001',
      subject: { kind: 'use' as const, id: UseId.parse(bed.id) },
      body: 'Guest bed',
      createdBy: 'owner' as const,
      updatedBy: 'owner' as const,
      createdAt: '2026-11-19T10:00:00.000Z',
      updatedAt: '2026-11-19T10:00:00.000Z',
    };
    expect(paths({ placements: [bed], notes: [note] })).toEqual([]);
    expect(paths({ notes: [{ ...note, subject: { kind: 'type', id: 'cat.chili' } }] })).toEqual([]);
    expect(paths({ notes: [note] })).toEqual(['notes[0].subject.id']);
    expect(paths({ notes: [{ ...note, subject: { kind: 'type', id: 'window.nope' } }] })).toEqual([
      'notes[0].subject.id',
    ]);
  });

  it('checks the home id', () => {
    expect(seedIssues({ ...emptySeed(HomeId.parse('other')) }, home).map((i) => i.path)).toEqual([
      'homeId',
    ]);
  });
});

describe('canonicalSeed', () => {
  it('sorts by stable id and orders keys, so a diff shows only what changed', () => {
    const b = { ...bed, id: 'a-bed-1', params: { width: 1.8, color: '#112233' } };
    const shuffled = JSON.parse(
      JSON.stringify({
        notes: [],
        openingOverrides: [],
        placements: [bed, b],
        homeId: 'home',
        schemaVersion: 1,
      }),
    ) as HomeSeed;
    const canonical = canonicalSeed(shuffled);
    expect(Object.keys(canonical)).toEqual([
      'schemaVersion',
      'homeId',
      'placements',
      'openingOverrides',
      'notes',
    ]);
    expect(canonical.placements.map((p) => p.id)).toEqual(['a-bed-1', 'souterrain-bed-1']);
    expect(Object.keys(canonical.placements[0]!.params)).toEqual(['color', 'width']);
    expect(formatSeed(canonical)).toBe(formatSeed(canonicalSeed(canonical)));
  });

  it('normalises params like the api (colours lower-cased)', () => {
    const s = normalizeSeed({
      ...emptySeed(HomeId.parse('home')),
      placements: [{ ...bed, params: { color: '#AABBCC' } }],
    });
    expect(s.placements[0]!.params).toEqual({ color: '#aabbcc' });
  });
});

describe('isSeedChange', () => {
  it('is a system change named seed (a deploy) or seed import by … (an import)', () => {
    expect(isSeedChange({ actor: 'system', actorName: 'seed' })).toBe(true);
    expect(isSeedChange({ actor: 'system', actorName: 'seed import by nntin-bot' })).toBe(true);
    expect(isSeedChange({ actor: 'system', actorName: null })).toBe(false);
    expect(isSeedChange({ actor: 'agent', actorName: 'seed' })).toBe(false);
  });
});

describe('mounting and elevation in the seed', () => {
  const home = realHome();
  const cabinet: SeedPlacement = {
    id: PlacementId.parse('souterrain-wall-cabinet-1'),
    typeId: typeId('kitchen.wall-cabinet'),
    name: 'Stair hall · Wall cabinet',
    levelId: LevelId.parse('souterrain'),
    position: { x: 10.76, z: -10.3 },
    rotationY: 0,
    mounting: 'wall',
    elevation: 1.33,
    params: {},
  };

  it('omits them on the floor at 0, so seeds from before them read and write the same', () => {
    const floor = { ...bed, mounting: 'floor' as const, elevation: 0 };
    expect(canonicalSeed({ ...emptySeed(home.id), placements: [floor] }).placements).toEqual([bed]);
    expect(
      Object.keys(canonicalSeed({ ...emptySeed(home.id), placements: [cabinet] }).placements[0]!),
    ).toEqual([
      'id',
      'typeId',
      'name',
      'levelId',
      'position',
      'rotationY',
      'mounting',
      'elevation',
      'params',
    ]);
  });

  it('accepts the type’s mountings and rejects others and an elevation under the ceiling', () => {
    const issues = (p: SeedPlacement) =>
      seedIssues({ ...emptySeed(home.id), placements: [p] }, home).map((i) => i.message);
    expect(issues(cabinet)).toEqual([]);
    expect(issues({ ...cabinet, mounting: 'ceiling' })).toEqual([
      'A wall cabinet cannot be mounted under the ceiling',
    ]);
    const light: SeedPlacement = {
      ...cabinet,
      id: PlacementId.parse('souterrain-downlight-1'),
      typeId: typeId('fixture.downlight'),
      mounting: 'ceiling',
      elevation: 0.5,
    };
    expect(issues(light)).toEqual([
      'A piece under the ceiling has no elevation: it hangs at the ceiling',
    ]);
    expect(issues({ ...light, mounting: undefined, elevation: undefined })).toEqual([
      'A downlight cannot be mounted on the floor',
    ]);
    expect(
      HomeSeed.safeParse({ ...emptySeed(home.id), placements: [{ ...cabinet, elevation: -1 }] })
        .success,
    ).toBe(false);
  });
});
