import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalog } from '../catalog/catalog';
import { GeneratedImageId } from '../finishes/custom-texture';
import { interiorLevelId, roomWallFaces } from '../model/finish-defaults';
import { HomeModel, LevelId, PlacementId } from '../model/home-model';
import { HomeSeed } from '../model/home-seed';
import { pointInPolygon } from '../model/plan-maths';
import {
  VIEWER_CONTRACT,
  ViewerContract,
  ViewerHome,
  ViewerScene,
  viewerHome,
  viewerModel,
  viewerScene,
  type ViewerSources,
} from './scene';

const homesFolder = new URL('../../../../data/homes/', import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(name, homesFolder), 'utf8'));
const model = HomeModel.parse(read('home.json'));
const seed = HomeSeed.parse(read('home.seed.json'));

const LEVEL = LevelId.parse('souterrain');
const NEVER = [
  'source',
  'photos',
  'note',
  'description',
  'northBearing',
  'magneticDeclination',
  'terrain',
  'outdoorAreas',
  'outbuildings',
  'fences',
  'roof',
  'entrances',
  'textureImageId',
  'textureMetres',
  'homeId',
  'version',
  'createdAt',
  'updatedAt',
  'removedAt',
  'purgeAt',
];

function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysOf(item, into);
  else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      into.add(key);
      keysOf(inner, into);
    }
  }
  return into;
}

const placements: ViewerSources['placements'] = seed.placements.map((p) => ({
  id: p.id,
  typeId: p.typeId,
  name: p.name,
  levelId: p.levelId,
  roomId: null,
  position: p.position,
  rotationY: p.rotationY,
  mounting: p.mounting ?? 'floor',
  elevation: p.elevation ?? 0,
  params: p.params,
}));
const openingParams = new Map(seed.openingOverrides.map((o) => [o.useId, o.params]));
const sources: ViewerSources = { model, placements, openingParams };

describe('the home the viewer loads (viewerHome) on the real home', () => {
  const home = viewerHome(model);

  it('is valid against its strict schema, and parsing changes nothing', () => {
    expect(ViewerHome.parse(home)).toEqual(home);
  });

  it('holds the level modelled inside and what stands on it', () => {
    expect(home.level.id).toBe(LEVEL);
    expect(home.level.id).toBe(interiorLevelId(model));
    expect(home.apartments).toEqual([{ id: 'apt-souterrain', name: 'Souterrain apartment' }]);
    const count = <T extends { levelId: string }>(list: T[] | undefined) =>
      (list ?? []).filter((item) => item.levelId === LEVEL).length;
    expect(home.rooms).toHaveLength(8);
    expect(home.rooms).toHaveLength(count(model.rooms));
    expect(home.walls).toHaveLength(count(model.walls));
    expect(home.ceilings).toHaveLength(count(model.ceilings));
    expect(home.pillars).toEqual([
      {
        id: 'souterrain-pillar-living-room-chimney',
        name: 'Living room · chimney breast',
        apartmentId: 'apt-souterrain',
        x: 5.645,
        z: -5.565,
        width: 0.55,
        depth: 0.45,
        finish: { finish: 'brick.red' },
      },
    ]);
    const walls = new Set(home.walls.map((w) => w.id));
    expect(home.openings.length).toBeGreaterThan(0);
    expect(home.openings).toHaveLength(model.openings.filter((o) => walls.has(o.wallId)).length);
    expect(home.building.footprint).toHaveLength(model.building.footprint.length);
  });

  it('keeps the stair of the stair hall, and of the level it leads to only the id and the elevation', () => {
    expect(home.stairs.map((s) => s.id)).toEqual(['stair-souterrain-stair-hall-ground-floor']);
    expect(home.stairLevels).toEqual([{ id: 'ground-floor', elevation: 0 }]);
  });

  it('removes a stair that starts on another level', () => {
    const stair = model.stairs![0]!;
    const twoStairs = {
      ...model,
      stairs: [
        stair,
        {
          ...stair,
          id: 'stair-up',
          levelId: LevelId.parse('ground-floor'),
          toLevelId: LevelId.parse('first-floor'),
        },
      ],
    };
    const reduced = viewerHome(twoStairs);
    expect(reduced.stairs.map((s) => s.id)).toEqual([stair.id]);
    expect(reduced.stairLevels.map((l) => l.id)).toEqual(['ground-floor']);
  });

  it('has no provenance, no site, no roof, no north and no other level', () => {
    const keys = keysOf(home);
    expect(NEVER.filter((key) => keys.has(key))).toEqual([]);
    expect(
      [...keys].filter((k) =>
        /bearing|declination|sensor|photo|thumbnail|url|^lat|^lon|address/i.test(k),
      ),
    ).toEqual([]);
    const text = JSON.stringify(home);
    const outside = [
      ...model.terrain.patches,
      ...model.outdoorAreas,
      ...(model.outbuildings ?? []),
      ...(model.outbuildings ?? []).flatMap((b) => b.openings ?? []),
      ...(model.fences ?? []),
      ...model.rooms.filter((r) => r.levelId !== LEVEL),
      ...model.walls.filter((w) => w.levelId !== LEVEL),
      ...model.apartments.filter((a) => !a.levelIds.includes(LEVEL)),
      ...model.levels.filter((l) => l.id !== LEVEL && l.id !== 'ground-floor'),
    ];
    expect(outside.length).toBeGreaterThan(10);
    for (const item of outside) {
      expect(text, item.id).not.toContain(`"${item.id}"`);
      if ('name' in item) expect(text, item.name).not.toContain(`"${item.name}"`);
    }
    expect(text).not.toMatch(/https?:\/\//);
  });

  it('drops the provenance and the image-store texture of a finish, and keeps its look', () => {
    const [room, ...others] = model.rooms.filter((r) => r.levelId === LEVEL);
    const withTexture = {
      ...model,
      rooms: [
        {
          ...room!,
          finishes: {
            floor: {
              finish: 'wood.oak-laminate',
              tint: '#aabbcc',
              rotation: 90 as const,
              textureImageId: GeneratedImageId.parse('ai-00000000-0000-4000-8000-000000000000'),
              textureMetres: 2,
              source: 'estimated-from-photo' as const,
              photos: ['p1'],
              note: 'from a photo',
            },
          },
        },
        ...others,
      ],
    };
    expect(viewerHome(withTexture).rooms[0]!.finishes).toEqual({
      floor: { finish: 'wood.oak-laminate', tint: '#aabbcc', rotation: 90 },
    });
  });
});

describe('the finishes of single wall faces', () => {
  const inBath = <R extends { id: string }>(rooms: R[]) =>
    rooms.filter((r) => r.id === 'souterrain-bath-room');
  const [bath] = inBath(model.rooms);
  const [sent] = inBath(viewerHome(model).rooms);
  const faces = bath?.finishes?.faces ?? [];

  it('are sent without their provenance: the wall, the stretch, the band and the looks', () => {
    expect(faces.length).toBeGreaterThan(2);
    expect(sent?.finishes?.faces).toEqual(
      faces.map((face) => ({
        wallId: face.wallId,
        ...(face.from && { from: face.from.value }),
        ...(face.to && { to: face.to.value }),
        finish: { finish: face.finish.finish, tint: face.finish.tint },
        ...(face.upTo && { upTo: face.upTo.value }),
      })),
    );
    expect(JSON.stringify(sent?.finishes)).not.toMatch(/photos|note|source/);
  });

  it('come back as the same faces, so the viewer draws what the app draws', () => {
    const returned = viewerModel(viewerHome(model));
    const [back] = inBath(returned.rooms);
    if (!bath || !back) throw new Error('the home has a bath room');
    expect(roomWallFaces(returned, back)).toEqual(roomWallFaces(model, bath));
  });
});

describe('the scene the viewer loads (viewerScene) on the real home and seed', () => {
  const scene = viewerScene(sources);
  const footprint = model.building.footprint.map((p): [number, number] => [p.x.value, p.z.value]);

  it('is valid against its strict schema and states its contract', () => {
    expect(ViewerScene.parse(scene)).toEqual(scene);
    expect(scene.contract).toBe(VIEWER_CONTRACT);
    expect(ViewerContract.parse(scene).contract).toBe(VIEWER_CONTRACT);
    expect(ViewerContract.parse({ contract: 2, anything: [] }).contract).toBe(2);
    expect(ViewerScene.safeParse({ ...scene, contract: 2 }).success).toBe(false);
  });

  it('holds the furniture of the level that stands inside the building, and nothing of the garden', () => {
    const inside = placements.filter(
      (p) => p.levelId === LEVEL && pointInPolygon([p.position.x, p.position.z], footprint),
    );
    expect(scene.placements.map((p) => p.id)).toEqual(inside.map((p) => p.id));
    expect(scene.placements.length).toBeGreaterThan(20);
    expect(scene.placements.length).toBeLessThan(placements.length);
    expect(scene.placements.map((p) => p.id)).toContain('souterrain-fridge-freezer-1');
    expect(scene.placements.filter((p) => catalog.get(p.typeId)?.kind === 'outdoor')).toEqual([]);
    expect(scene.placements.filter((p) => p.id.startsWith('ground-floor'))).toEqual([]);
  });

  it('removes a piece outside the building, a piece of another level and an image-store texture', () => {
    const fridge = placements.find((p) => p.id === 'souterrain-fridge-freezer-1')!;
    const made = viewerScene({
      ...sources,
      placements: [
        {
          ...fridge,
          params: {
            ...fridge.params,
            textureImageId: 'ai-00000000-0000-4000-8000-000000000000',
            textureMetres: 2,
          },
        },
        { ...fridge, id: PlacementId.parse('in-the-garden'), position: { x: -30, z: 40 } },
        { ...fridge, id: PlacementId.parse('upstairs'), levelId: LevelId.parse('ground-floor') },
      ],
    });
    expect(made.placements.map((p) => p.id)).toEqual([fridge.id]);
    expect(made.placements[0]!.params).toEqual(fridge.params);
  });

  it("holds the parameters of the level's windows and doors, and of no other piece", () => {
    const ids = new Set<string>(scene.home.openings.map((o) => o.id));
    const expected = seed.openingOverrides.filter((o) => ids.has(o.useId));
    expect(expected.length).toBeGreaterThan(0);
    expect(scene.openingOverrides.map((o) => o.useId).sort()).toEqual(
      expected.map((o) => o.useId).sort(),
    );
    const made = viewerScene({
      ...sources,
      openingParams: new Map([['gate-that-is-not-in-the-scene', { width: 1 }]]),
    });
    expect(made.openingOverrides).toEqual([]);
  });

  it('has none of the keys that never leave, and stays small', () => {
    const keys = keysOf(scene);
    expect(NEVER.filter((key) => keys.has(key))).toEqual([]);
    expect(JSON.stringify(scene)).not.toMatch(/https?:\/\//);
    expect(JSON.stringify(scene).length).toBeLessThan(100_000);
  });
});

describe('the home model the viewer builds from (viewerModel)', () => {
  const home = viewerHome(model);
  const built = viewerModel(home);

  it('reduces again to the same home: nothing is lost on the way', () => {
    expect(viewerHome(built)).toEqual(home);
  });

  it('keeps the level modelled inside as the lowest, with the values of the stored model', () => {
    expect(interiorLevelId(built)).toBe(LEVEL);
    expect(built.levels.map((l) => [l.id, l.elevation.value])).toEqual([
      [LEVEL, model.levels.find((l) => l.id === LEVEL)!.elevation.value],
      ['ground-floor', 0],
    ]);
    const stored = model.stairs![0]!;
    const stair = built.stairs![0]!;
    expect(stair.path.map((p) => [p.x.value, p.z.value])).toEqual(
      stored.path.map((p) => [p.x.value, p.z.value]),
    );
    expect([stair.levelId, stair.toLevelId, stair.width.value]).toEqual([
      stored.levelId,
      stored.toLevelId,
      stored.width.value,
    ]);
    const wall = model.walls.find((w) => w.levelId === LEVEL)!;
    const again = built.walls.find((w) => w.id === wall.id)!;
    expect([again.kind, again.thickness.value, again.height.value, again.levelId]).toEqual([
      wall.kind,
      wall.thickness.value,
      wall.height.value,
      LEVEL,
    ]);
  });

  it('has an empty site and no roof', () => {
    expect(built.terrain.patches).toEqual([]);
    expect(built.outdoorAreas).toEqual([]);
    expect(built.outbuildings).toBeUndefined();
    expect(built.fences).toBeUndefined();
    expect(built.building.roof).toBeUndefined();
    expect(built.building.northBearing).toBeUndefined();
  });
});
