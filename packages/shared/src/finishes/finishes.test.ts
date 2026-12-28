import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel, LevelId, OutbuildingKind, OutdoorAreaKind } from '../model/home-model';
import { GeneratedImageId } from './custom-texture';
import {
  assetManifest,
  createFinishLibrary,
  deviceTextureFiles,
  deviceTotals,
  finishes,
  measuredRoughness,
  measuredRoughnessOf,
  repeatText,
  textureFiles,
  textureMemoryBytes,
  type Finish,
  type FinishSource,
  type FinishSurface,
} from './index';
import {
  buildingFinishes,
  CUT_FINISH,
  DEFAULT_FINISHES,
  interiorLevelId,
  modelledInside,
  outbuildingFinishes,
  outdoorAreaFinish,
  resolveFinish,
  roomFinishes,
  SHELL_FINISHES,
  stairFinishes,
  TERRAIN_FINISH,
  withoutFinishes,
  type ResolvedFinish,
} from '../model/finish-defaults';
import { createFinishListing, finishListing, joinAbout } from './listing';

const readHome = (path: string) =>
  HomeModel.parse(JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')));
const realHome = () => readHome('../../../../data/homes/home.json');
const mockHome = () => readHome('../../test-fixtures/mock-home.json');

const plain: Finish = {
  id: 'paint.test',
  name: 'Test paint',
  surfaces: ['wall'],
  tint: '#ffffff',
  tintable: true,
  roughness: 1,
  metalness: 0,
};
const MAPS = ['color', 'normal'] as const;
const textured: Finish = {
  ...plain,
  id: 'wood.test',
  texture: { id: 'wood-test', maps: MAPS },
  tileSize: 1,
};

const source: FinishSource = {
  provider: 'Poly Haven',
  assetId: 'x',
  url: 'https://polyhaven.com/a/x',
  licence: 'CC0-1.0',
  fetched: '2026-11-23',
};

describe('the finish library', () => {
  it('has the finishes of the design and those added from photos, in library order', () => {
    expect(finishes.finishes.map((f) => f.id)).toEqual([
      'tile.oak-look',
      'tile.light-60',
      'concrete.screed',
      'floor.neutral',
      'plaster.fine',
      'paint.plain',
      'tile.light-20x50',
      'brick.red',
      'shell.neutral',
      'render.facade',
      'roof.clay-tile',
      'cut.dark',
      'grass.lawn',
      'paving.concrete-slab',
      'gravel.fine',
      'asphalt.plain',
      'soil.plain',
      'stone.rubble',
      'wood.veneer',
      'fabric.weave',
      'metal.brushed',
      'ceramic.white',
      'plastic.matt',
      'glass.clear',
    ]);
    expect(finishes.finishes.filter((f) => f.texture)).toHaveLength(16);
    expect(new Set(finishes.finishes.flatMap((f) => (f.texture ? [f.texture.id] : []))).size).toBe(
      15,
    );
    expect(finishes.get('paint.plain')?.tintable).toBe(true);
    expect(finishes.get('nope.nope')).toBeUndefined();
  });

  it('takes every texture from a CC0 library, with a tile size', () => {
    expect(finishListing.map((f) => f.id)).toEqual(finishes.finishes.map((f) => f.id));
    for (const finish of finishListing) {
      expect(finish, finish.id).toMatchObject(finishes.get(finish.id)!);
      expect(finish.description.length, finish.id).toBeGreaterThan(20);
      expect(finish.source === undefined, finish.id).toBe(finish.texture === undefined);
    }
    for (const finish of finishListing.filter((f) => f.texture)) {
      expect(finish.source?.licence, finish.id).toBe('CC0-1.0');
      expect(['Poly Haven', 'ambientCG'], finish.id).toContain(finish.source?.provider);
      expect(finish.tileSize, finish.id).toBeGreaterThan(0);
    }
  });

  it('draws a tile of 60 cm: four tiles each way in one repeat of 2.4 m', () => {
    expect(finishes.get('tile.light-60')).toMatchObject({
      tileSize: 2.4,
      surfaces: ['floor', 'wall', 'part'],
    });
  });

  it('draws a wall tile of 20 by 50 cm with the files of the 60 cm tile: four tiles each way in 2 m by 0.8 m', () => {
    const [square, flat] = [finishes.get('tile.light-60'), finishes.get('tile.light-20x50')];
    if (!square || !flat) throw new Error('the library has both tiles');
    expect(flat).toMatchObject({ tileSize: 2, tileHeight: 0.8, surfaces: ['wall', 'part'] });
    expect(flat.texture).toEqual({ ...square.texture, sharedWith: 'tile.light-60' });
    expect(textureFiles(flat)).toEqual(textureFiles(square));
    expect(square.tileHeight).toBeUndefined();
  });

  it('lets a finish share the texture set of an earlier one only by naming it, with the same maps', () => {
    const shared = (
      texture: Partial<NonNullable<Finish['texture']>>,
      rest: Partial<Finish> = {},
    ) => ({
      ...textured,
      id: 'wood.other',
      texture: { id: 'wood-test', maps: MAPS, sharedWith: 'wood.test', ...texture },
      ...rest,
    });
    expect(createFinishLibrary([textured, shared({}, { tileHeight: 0.5 })]).finishes).toHaveLength(
      2,
    );
    expect(() => createFinishLibrary([shared({}), textured])).toThrow(
      'texture set "wood-test" is not the set of "wood.test"',
    );
    expect(() => createFinishLibrary([textured, shared({ sharedWith: 'wood.gone' })])).toThrow(
      'is not the set of "wood.gone"',
    );
    expect(() => createFinishLibrary([textured, shared({ maps: ['normal'] })])).toThrow(
      'a shared texture set is drawn with the maps of "wood.test"',
    );
    expect(() => createFinishLibrary([textured, shared({}, { tileHeight: 0 })])).toThrow(
      'the tile height is in metres',
    );
    expect(() => createFinishLibrary([{ ...plain, tileHeight: 1 }])).toThrow(
      'a plain finish has no tile size',
    );
  });

  it('counts a shared file once in what a device fetches, and says whose files a finish draws', () => {
    const library = createFinishLibrary([
      textured,
      {
        ...textured,
        id: 'wood.other',
        tileHeight: 0.5,
        texture: { id: 'wood-test', maps: MAPS, sharedWith: 'wood.test' },
      },
    ]);
    const facts = new Map(
      library.finishes
        .flatMap(textureFiles)
        .map((f) => [f.path, { bytes: 10, sha256: 'a'.repeat(64) }]),
    );
    expect(deviceTotals(library.finishes, 'phone', facts)).toEqual({
      files: 2,
      download: 20,
      memory: 2 * textureMemoryBytes(512),
    });
    const listing = createFinishListing(library, {
      'wood.test': { description: 'A test wood.', source },
      'wood.other': { description: 'The same wood, narrower.', source },
    });
    const manifest = assetManifest(listing, facts);
    expect(manifest).toContain('In the repository: 4 files, 0.00 MB.');
    expect(manifest).toContain(
      'Test paint. Draws the files of `wood.test` ([Poly Haven · x](https://polyhaven.com/a/x), licence CC0-1.0), and no file of its own. One repeat covers 1 m across and 0.5 m up.',
    );
    expect(manifest.match(/wood-test\/color-512\.webp/g)).toHaveLength(1);
    expect(repeatText(textured)).toBe('1 m');
  });

  it('rejects a broken definition at import', () => {
    const broken =
      (finish: Partial<Finish>, base = plain) =>
      () =>
        createFinishLibrary([{ ...base, ...finish }]);
    expect(broken({ id: 'Paint' })).toThrow('must look like "material.name"');
    expect(() => createFinishLibrary([plain, plain])).toThrow('duplicate id');
    expect(broken({ tint: '#FFFFFF' })).toThrow('not a lower-case #rrggbb colour');
    expect(broken({ roughness: 2 })).toThrow('from 0 to 1');
    expect(broken({ surfaces: ['wall', 'wall'] })).toThrow('distinct kinds of surface');
    expect(broken({ surfaces: ['window' as FinishSurface] })).toThrow('distinct kinds');
    expect(broken({ tileSize: 1 })).toThrow('a plain finish has no tile size');
    const untiled = { ...textured };
    delete untiled.tileSize;
    expect(() => createFinishLibrary([untiled])).toThrow('needs a tile size');
    expect(broken({ texture: { id: 'wood-test', maps: ['color'] } }, textured)).toThrow(
      'has a normal map',
    );
    expect(() => createFinishLibrary([textured, { ...textured, id: 'wood.other' }])).toThrow(
      'belongs to another finish',
    );
    expect(createFinishLibrary([plain, textured]).finishes).toHaveLength(2);
  });

  it('rejects a finish that is not described, or a texture without a CC0 source', () => {
    const library = createFinishLibrary([plain, textured]);
    const said = {
      'paint.test': { description: 'A test finish.' },
      'wood.test': { description: 'A test wood.', source },
    };
    const listing = createFinishListing(library, said);
    expect(listing.map((f) => f.id)).toEqual(['paint.test', 'wood.test']);
    expect(listing[1]).toMatchObject({ name: 'Test paint', tileSize: 1, source });
    const broken = (about: Parameters<typeof createFinishListing>[1]) => () =>
      createFinishListing(library, { ...said, ...about });
    expect(() => createFinishListing(library, { 'wood.test': said['wood.test'] })).toThrow(
      'Invalid finish "paint.test": a finish needs a description',
    );
    expect(broken({ 'paint.test': { description: ' ' } })).toThrow('needs a description');
    expect(broken({ 'paint.test': { description: 'x', source } })).toThrow(
      'a plain finish has no source',
    );
    expect(broken({ 'wood.test': { description: 'x' } })).toThrow('needs a source');
    expect(
      broken({
        'wood.test': { description: 'x', source: { ...source, licence: 'CC-BY-4.0' as 'CC0-1.0' } },
      }),
    ).toThrow('the licence must be CC0-1.0');
    expect(
      broken({
        'wood.test': {
          description: 'x',
          source: { ...source, provider: 'A photo' as 'Poly Haven' },
        },
      }),
    ).toThrow('must be a CC0 library');
    expect(broken({ 'wood.test': { description: 'x', source: { ...source, crop: 2 } } })).toThrow(
      'the crop is a share',
    );
    for (const tone of [
      { brightness: 1.6, saturation: 1 },
      { brightness: 1, saturation: 0.4 },
      { brightness: Number.NaN, saturation: 1 },
    ])
      expect(broken({ 'wood.test': { description: 'x', source: { ...source, tone } } })).toThrow(
        'factors from 0.5 to 1.5',
      );
    expect(broken({ 'tile.gone': { description: 'x' } })).toThrow('described, but not defined');
    expect(
      joinAbout([{ 'paint.test': said['paint.test'] }, { 'wood.test': said['wood.test'] }]),
    ).toEqual(said);
    expect(() =>
      joinAbout([
        { 'paint.test': said['paint.test'] },
        { 'paint.test': { description: 'Another.' } },
      ]),
    ).toThrow('Invalid finish "paint.test": described twice');
  });
});

describe('texture files per device', () => {
  const paths = (id: string, device: 'phone' | 'desktop') =>
    deviceTextureFiles(finishes.get(id)!, device).map((f) => f.path);

  it('gives a phone the 512 px colour and normal maps and nothing else', () => {
    expect(paths('tile.oak-look', 'phone')).toEqual([
      'tile-oak-look/color-512.webp',
      'tile-oak-look/normal-512.webp',
    ]);
  });

  it('gives a desktop the 1024 px maps with the roughness map', () => {
    expect(paths('tile.oak-look', 'desktop')).toEqual([
      'tile-oak-look/color-1024.webp',
      'tile-oak-look/normal-1024.webp',
      'tile-oak-look/roughness-1024.webp',
    ]);
  });

  it('has no colour map for a relief-only set and no file for a plain finish', () => {
    expect(paths('plaster.fine', 'phone')).toEqual(['plaster-fine/normal-512.webp']);
    expect(paths('render.facade', 'desktop')).toEqual(['render-facade/normal-1024.webp']);
    expect(textureFiles(finishes.get('paint.plain')!)).toEqual([]);
  });

  it('never gives a device two sizes of a set', () => {
    for (const finish of finishes.finishes) {
      for (const device of ['phone', 'desktop'] as const) {
        const sizes = new Set(deviceTextureFiles(finish, device).map((f) => f.size));
        expect(sizes.size, `${finish.id} on a ${device}`).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('the measured roughness of a set', () => {
  const ownSets = finishes.finishes.flatMap((f) =>
    f.texture && !f.texture.sharedWith ? [f.texture] : [],
  );
  const finish = (id: string) => {
    const found = finishes.get(id);
    if (!found) throw new Error(`the library has ${id}`);
    return found;
  };

  it('is known for exactly the sets with a roughness map', () => {
    const withMap = ownSets.filter((t) => t.maps.includes('roughness')).map((t) => t.id);
    expect(Object.keys(measuredRoughness).sort()).toEqual(withMap.sort());
  });

  it('is a mean from 0 to 1 that its fit gives for a luminance from 0 to 1', () => {
    for (const [set, { mean, base, perLuminance }] of Object.entries(measuredRoughness)) {
      const ends = [base, base + perLuminance];
      expect(mean, set).toBeGreaterThan(0);
      expect(mean, set).toBeLessThanOrEqual(1);
      expect(mean, set).toBeGreaterThanOrEqual(Math.min(...ends));
      expect(mean, set).toBeLessThanOrEqual(Math.max(...ends));
    }
  });

  it('is the set’s own for a finish that draws another finish’s files, and none for a set without the map', () => {
    expect(measuredRoughnessOf(finish('tile.light-20x50'))).toBe(
      measuredRoughness['tile-light-60'],
    );
    for (const id of ['brick.red', 'plaster.fine', 'paint.plain'])
      expect(measuredRoughnessOf(finish(id)), id).toBeUndefined();
  });
});

describe('default finishes', () => {
  const expectFits = (resolved: ResolvedFinish, surface: FinishSurface, what: string) => {
    const finish = finishes.get(resolved.finish);
    expect(finish, what).toBeDefined();
    expect(finish!.surfaces, `${what}: ${resolved.finish}`).toContain(surface);
    expect(resolved.tint, what).toMatch(/^#[0-9a-f]{6}$/);
  };

  it('resolves for every surface of the real home when it names no finish', () => {
    const home = withoutFinishes(realHome());
    expect(JSON.stringify(home)).not.toContain('"finish');
    expect(interiorLevelId(home)).toBe('souterrain');
    expect(home.rooms.filter((r) => modelledInside(home, r)).map((r) => r.levelId)).toContain(
      'ground-floor',
    );
    for (const room of home.rooms) {
      const f = roomFinishes(home, room);
      if (modelledInside(home, room)) {
        expect(f.floor.finish, room.id).toBe('floor.neutral');
        expect(f.walls.finish, room.id).toBe('paint.plain');
        expect(f.ceiling.finish, room.id).toBe('paint.plain');
      } else {
        expect(f, room.id).toBe(SHELL_FINISHES);
      }
      expectFits(f.floor, 'floor', room.id);
      expectFits(f.walls, 'wall', room.id);
      expectFits(f.ceiling, 'ceiling', room.id);
    }
    const building = buildingFinishes(home.building);
    expect(building.facade.finish).toBe('render.facade');
    expect(building.roof.finish).toBe('roof.clay-tile');
    expectFits(building.facade, 'facade', 'facade');
    expectFits(building.roof, 'roof', 'roof');
    for (const area of home.outdoorAreas) expectFits(outdoorAreaFinish(area), 'ground', area.id);
    for (const b of home.outbuildings ?? []) {
      expectFits(outbuildingFinishes(b).walls, 'facade', b.id);
      expectFits(outbuildingFinishes(b).roof, 'facade', `${b.id} roof`);
    }
    for (const stair of home.stairs ?? []) {
      const { treads, risers, railing, balusters } = stairFinishes(stair);
      expectFits(treads, 'floor', stair.id);
      expectFits(risers, 'wall', `${stair.id} risers`);
      expectFits(railing, 'part', `${stair.id} railing`);
      expectFits(balusters, 'part', `${stair.id} balusters`);
    }
  });

  it('resolves the real home’s own finishes, each for its kind of surface', () => {
    const home = realHome();
    for (const room of home.rooms) {
      const f = roomFinishes(home, room);
      if (!modelledInside(home, room)) expect(f, room.id).toBe(SHELL_FINISHES);
      expectFits(f.floor, 'floor', room.id);
      expectFits(f.walls, 'wall', room.id);
      expectFits(f.ceiling, 'ceiling', room.id);
    }
    expect(
      roomFinishes(
        home,
        home.rooms.find((r) => r.id === 'souterrain-kitchen')!,
      ),
    ).toEqual({
      floor: { finish: 'tile.oak-look', tint: '#edd5b0', rotation: 0 },
      walls: { finish: 'paint.plain', tint: '#f2efe8', rotation: 0 },
      ceiling: { finish: 'paint.plain', tint: '#f2efe8', rotation: 0 },
    });
    const building = buildingFinishes(home.building);
    expectFits(building.facade, 'facade', 'facade');
    expectFits(building.roof, 'roof', 'roof');
    for (const area of home.outdoorAreas) expectFits(outdoorAreaFinish(area), 'ground', area.id);
    const rubble = home.outdoorAreas.filter((a) => outdoorAreaFinish(a).finish === 'stone.rubble');
    expect(rubble.map((a) => a.kind)).toEqual(Array(14).fill('embankment'));
  });

  it('has a default for every kind of outdoor area and outbuilding', () => {
    expect(
      Object.fromEntries(
        OutdoorAreaKind.options.map((kind) => [kind, outdoorAreaFinish({ kind }).finish]),
      ),
    ).toEqual({
      garden: 'grass.lawn',
      driveway: 'paving.concrete-slab',
      patio: 'paving.concrete-slab',
      path: 'paving.concrete-slab',
      road: 'asphalt.plain',
      gravel: 'gravel.fine',
      embankment: 'concrete.screed',
    });
    for (const kind of OutbuildingKind.options) {
      expectFits(outbuildingFinishes({ kind }).walls, 'facade', kind);
    }
    expect(outbuildingFinishes({ kind: 'shed' }).walls).toEqual({
      finish: 'paint.plain',
      tint: '#9a7b56',
      rotation: 0,
    });
  });

  it('draws the ground with soil and cut faces dark', () => {
    expect(TERRAIN_FINISH.finish).toBe('soil.plain');
    expect(CUT_FINISH).toEqual({ finish: 'cut.dark', tint: '#35322f', rotation: 0 });
    expect(finishes.get(DEFAULT_FINISHES.cut)?.surfaces).toEqual([]);
  });

  it('takes the finish, tint and turn of a use, and the finish’s own colour without a tint', () => {
    expect(
      resolveFinish(
        { finish: 'tile.oak-look', tint: '#d9c2a0', rotation: 90, source: 'measured' },
        { finish: 'floor.neutral' },
      ),
    ).toEqual({ finish: 'tile.oak-look', tint: '#d9c2a0', rotation: 90 });
    expect(
      resolveFinish({ finish: 'tile.light-60', source: 'mock' }, { finish: 'floor.neutral' }),
    ).toEqual({ finish: 'tile.light-60', tint: '#ffffff', rotation: 0 });
  });

  it('carries the texture of the image store a use names, and none for half of one', () => {
    const textureImageId = GeneratedImageId.parse('ai-11111111-1111-4111-8111-111111111111');
    expect(
      resolveFinish(
        { finish: 'tile.oak-look', textureImageId, textureMetres: 0.6, source: 'measured' },
        { finish: 'floor.neutral' },
      ),
    ).toEqual({
      finish: 'tile.oak-look',
      tint: finishes.get('tile.oak-look')!.tint,
      rotation: 0,
      texture: { imageId: textureImageId, metres: 0.6 },
    });
    expect(
      resolveFinish(
        { finish: 'tile.oak-look', textureImageId, source: 'measured' },
        { finish: 'floor.neutral' },
      ).texture,
    ).toBeUndefined();
    expect(
      resolveFinish(
        { finish: 'wood.gone', textureImageId, textureMetres: 0.6, source: 'measured' },
        { finish: 'floor.neutral' },
      ).texture,
    ).toBeUndefined();
  });

  it('falls back to the default for a finish the library does not have', () => {
    expect(
      resolveFinish({ finish: 'wood.gone', source: 'mock' }, { finish: 'floor.neutral' }).finish,
    ).toBe('floor.neutral');
  });

  it('uses a room’s finishes on the lowest level and the neutral shell above', () => {
    const home = mockHome();
    const room = home.rooms.find((r) => r.levelId === 'souterrain')!;
    const withFloor = {
      ...room,
      finishes: { floor: { finish: 'tile.light-60', source: 'mock' as const } },
    };
    expect(roomFinishes(home, withFloor).floor.finish).toBe('tile.light-60');
    expect(roomFinishes(home, withFloor).walls.finish).toBe('paint.plain');
    expect(roomFinishes(home, { ...withFloor, levelId: LevelId.parse('ground-floor') })).toBe(
      SHELL_FINISHES,
    );
  });
});
