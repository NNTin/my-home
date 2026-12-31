import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog, HomeSeed, LevelId, RoomId, WallId } from '@my-home/shared';
import { VIEWER_CONTRACT, ViewerScene } from '@my-home/shared/viewer';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { HttpProblem } from '../src/core/errors';
import { runRelease } from '../src/db/release';
import { homes } from '../src/db/schema';
import { history, notes, placements } from '../src/db/userdata-schema';
import { homesFolder } from '../src/paths';
import { readHome, type HomeReader } from '../src/read/home-reader';
import {
  CatalogTypeDetail,
  CatalogTypeList,
  FurnitureList,
  HomeOverview,
  OpeningList,
  RoomDetail,
  RoomList,
  SearchResults,
} from '../src/read/shapes';
import { createTestApp, injector } from './helpers';
import { HomeId } from '@my-home/shared';

const seed = HomeSeed.parse(
  JSON.parse(await readFile(join(homesFolder, 'home.seed.json'), 'utf8')),
);
const KITCHEN = 'souterrain-kitchen';
const BED_ROOM = 'souterrain-bed-room';
const FRIDGE = 'souterrain-fridge-freezer-1';
const SIDE_BY_SIDE = 'souterrain-fridge-freezer-2';
const HQ_FRIDGE = 'ground-floor-fridge-freezer-1';
const FORBIDDEN = [
  'lat',
  'lon',
  'latitude',
  'longitude',
  'address',
  'declination',
  'bearing',
  'sensors',
  'url',
  'thumbnail',
];
const NEVER_IN_THE_VIEWER = [
  'photos',
  'northBearing',
  'terrain',
  'outdoorAreas',
  'outbuildings',
  'fences',
  'source',
  'note',
  'homeId',
  'version',
  'createdAt',
  'updatedAt',
  'textureImageId',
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

describe('the read model of a home (HomeReader) on the real home and its seed', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  const answers: unknown[] = [];

  const read = <R>(run: (reader: HomeReader) => Promise<R>) =>
    readHome(ctx.database.db, { retentionDays: 30 }, run);
  const valid = <S extends z.ZodType>(schema: S, answer: unknown): z.output<S> => {
    answers.push(answer);
    const parsed = schema.parse(answer);
    expect(parsed).toEqual(answer);
    return parsed;
  };
  const problem = async (run: (reader: HomeReader) => Promise<unknown>) => {
    const error = await read(run).then(
      () => undefined,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(HttpProblem);
    return (error as HttpProblem).body;
  };

  const ownPlacement = async () => {
    const [row] = await ctx.database.db
      .select()
      .from(placements)
      .where(and(eq(placements.homeId, HomeId.parse('home')), isNull(placements.removedAt)))
      .orderBy(asc(placements.id))
      .limit(1);
    return row;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
    await runRelease(
      ctx.database,
      {
        resetPublic: false,
        allowDatabaseReset: false,
        homeFiles: undefined,
        purgeHomes: [],
        userdataTrashRetentionDays: 30,
      },
      { info: () => {}, warn: () => {} },
    );
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('gives the overview: levels, apartments, numbers and floor areas', async () => {
    const home = valid(HomeOverview, await read((r) => r.overview(undefined)));
    expect(home.id).toBe('home');
    expect(home.levels.map((l) => l.id)).toEqual(['souterrain', 'ground-floor', 'first-floor']);
    expect(home.counts).toEqual({
      rooms: 24,
      openings: 42,
      furniture: seed.placements.length,
    });
    const apartment = home.apartments.find((a) => a.id === 'apt-souterrain')!;
    expect(apartment).toMatchObject({
      levelIds: ['souterrain'],
      rooms: 8,
      floorArea: 115.54,
      digital: false,
    });
    expect(home.apartments.find((a) => a.id === 'apt-ground-floor')).toMatchObject({
      name: 'Agent Headquarters (designed)',
      rooms: 7,
      digital: true,
    });
    expect(home.levels[0]).toMatchObject({ elevation: -2.6, height: 2.35, floorArea: 115.54 });
    expect(await read((r) => r.overview('home'))).toEqual(home);
  });

  it('lists the rooms with their sizes, ceilings and finishes', async () => {
    const rooms = valid(RoomList, await read((r) => r.rooms(undefined, {})));
    expect(rooms.total).toBe(24);
    expect(rooms.nextCursor).toBeNull();
    const inApartment = valid(
      RoomList,
      await read((r) => r.rooms(undefined, { apartmentId: 'apt-souterrain' })),
    );
    expect(inApartment.total).toBe(8);
    const largest = [...inApartment.items].sort((a, b) => b.floorArea - a.floorArea)[0]!;
    expect(largest).toMatchObject({ name: 'Living room', floorArea: 29.54 });
    const kitchen = rooms.items.find((r) => r.id === KITCHEN)!;
    expect(kitchen).toMatchObject({
      levelId: LevelId.parse('souterrain'),
      apartmentId: 'apt-souterrain',
      floorArea: 11.22,
      bounds: { width: 3.5, depth: 3.21 },
      ceilingHeight: { lowest: 2.03, highest: 2.15 },
      finishes: {
        floor: 'Oak-look tile, 22.5 × 90 cm',
        walls: 'Plain paint',
        ceiling: 'Plain paint',
      },
    });
    const corridor = rooms.items.find((r) => r.id === 'souterrain-corridor')!;
    expect(corridor.ceilingHeight).toEqual({ lowest: 2, highest: 2.15 });
    const upstairs = await read((r) =>
      r.rooms(undefined, { levelId: LevelId.parse('ground-floor') }),
    );
    expect(upstairs.items.map((r) => r.id)).toEqual([
      'ground-floor-stairwell',
      'ground-floor-reception',
      'ground-floor-office',
      'ground-floor-library',
      'ground-floor-meeting-room',
      'ground-floor-kitchen',
      'ground-floor-workshop',
      'ground-floor-lounge',
    ]);
  });

  it('gives a room with its walls, openings, furniture and notes', async () => {
    const kitchen = valid(RoomDetail, await read((r) => r.room(undefined, KITCHEN)));
    expect(kitchen.walls.map((w) => [w.id, w.length, w.fullLength])).toEqual([
      ['souterrain-wall-east', 3.21, 10.95],
      ['souterrain-wall-north', 3.5, 12.46],
      ['souterrain-wall-bath-room-kitchen', 3.21, 3.21],
    ]);
    expect(Math.max(...kitchen.walls.map((w) => w.length))).toBe(3.5);
    expect(kitchen.walls[0]!.otherSide).toEqual({ outside: true, roomIds: [] });
    expect(kitchen.walls[2]!.otherSide).toEqual({
      outside: false,
      roomIds: ['souterrain-bath-room'],
    });
    expect(kitchen.furniture.map((f) => f.id)).toContain(FRIDGE);
    expect(kitchen.furniture).toHaveLength(
      seed.placements.filter((p) => p.name.startsWith('Kitchen ·')).length,
    );

    const bedRoom = valid(RoomDetail, await read((r) => r.room(undefined, BED_ROOM)));
    expect(bedRoom.walls).toHaveLength(4);
    const door = bedRoom.openings.find((o) => o.kind === 'door')!;
    expect(door).toMatchObject({
      id: 'door-souterrain-corridor-bed-room',
      width: 0.82,
      height: 2,
      sill: 0,
      otherSide: { outside: false, roomIds: ['souterrain-corridor'] },
    });
    expect(bedRoom.openings.find((o) => o.kind === 'window')!.otherSide).toEqual({
      outside: true,
      roomIds: [],
    });
  });

  it('lists the openings with their effective parameters, by room, level and kind', async () => {
    const all = valid(OpeningList, await read((r) => r.openings(undefined, {})));
    expect(all.total).toBe(42);
    const doors = valid(OpeningList, await read((r) => r.openings(undefined, { kind: 'door' })));
    expect(doors.total).toBe(25);
    expect(new Set(doors.items.map((o) => o.openingType))).toEqual(
      new Set(['door', 'french-door']),
    );
    const ofBedRoom = await read((r) => r.openings(undefined, { roomId: BED_ROOM }));
    expect(ofBedRoom.items.map((o) => o.id).sort()).toEqual([
      'door-souterrain-corridor-bed-room',
      'window-souterrain-bed-room-east',
    ]);
    const door = ofBedRoom.items.find((o) => o.kind === 'door')!;
    const override = seed.openingOverrides.find((o) => o.useId === door.id)!;
    expect(door).toMatchObject({
      type: { id: 'door.interior', name: catalog.get('door.interior')!.name },
      wallId: WallId.parse('souterrain-wall-corridor-bed-room'),
      levelId: LevelId.parse('souterrain'),
      roomIds: ['souterrain-corridor', BED_ROOM],
      outside: false,
      status: 'ok',
    });
    expect(door.parameters).toMatchObject(override.params);
    const upstairs = await read((r) =>
      r.openings(undefined, { levelId: LevelId.parse('ground-floor'), kind: 'door' }),
    );
    expect(upstairs.total).toBe(10);
  });

  it('pages a list with a cursor, and refuses a cursor it did not answer', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await read((r) => r.openings(undefined, { limit: 10, cursor }));
      expect(page.total).toBe(42);
      seen.push(...page.items.map((o) => o.id));
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor !== undefined);
    expect(pages).toBe(5);
    expect(new Set(seen).size).toBe(42);
    expect(await problem((r) => r.openings(undefined, { cursor: 'nonsense' }))).toMatchObject({
      kind: 'refused',
      reason: 'invalid',
    });
    const few = await read((r) => r.furniture(undefined, {}));
    expect(few.items).toHaveLength(50);
    expect(few.total).toBe(seed.placements.length);
  });

  it('lists the furniture with size, position and rotation in degrees', async () => {
    const found = valid(
      FurnitureList,
      await read((r) => r.furniture(undefined, { query: 'fridge' })),
    );
    expect(found.items).toEqual([
      {
        id: HQ_FRIDGE,
        name: 'HQ kitchen · fridge',
        type: { id: 'appliance.fridge-freezer', name: 'Fridge-freezer' },
        roomId: 'ground-floor-kitchen',
        levelId: LevelId.parse('ground-floor'),
        size: { width: 0.6, depth: 0.65, height: 1.85 },
        position: { x: 9.54, z: -1.94 },
        rotation: 180,
        mounting: 'floor',
        elevation: 0,
        status: 'ok',
        problems: [],
      },
      {
        id: FRIDGE,
        name: 'Kitchen · fridge-freezer',
        type: { id: 'appliance.fridge-freezer', name: 'Fridge-freezer' },
        roomId: KITCHEN,
        levelId: LevelId.parse('souterrain'),
        size: { width: 0.6, depth: 0.65, height: 1.85 },
        position: { x: 12.57, z: -9.2 },
        rotation: -90,
        mounting: 'floor',
        elevation: 0,
        status: 'ok',
        problems: [],
      },
      {
        id: SIDE_BY_SIDE,
        name: 'Kitchen · side-by-side fridge',
        type: { id: 'appliance.fridge-freezer', name: 'Fridge-freezer' },
        roomId: KITCHEN,
        levelId: LevelId.parse('souterrain'),
        size: { width: 0.93, depth: 0.65, height: 1.79 },
        position: { x: 12.37, z: -8.43 },
        rotation: -90,
        mounting: 'floor',
        elevation: 0,
        status: 'ok',
        problems: [],
      },
    ]);
    const lights = await read((r) =>
      r.furniture(undefined, { typeId: 'fixture.downlight', limit: 200 }),
    );
    expect(lights.total).toBe(
      seed.placements.filter((p) => p.typeId === 'fixture.downlight').length,
    );
    const inKitchen = await read((r) => r.furniture(undefined, { roomId: KITCHEN }));
    expect(inKitchen.items.every((f) => f.roomId === KITCHEN)).toBe(true);
    expect(inKitchen.items.map((f) => f.id)).toContain(FRIDGE);
  });

  it('lists the catalogue types with their uses in the home, and one with its parameters', async () => {
    const all = valid(
      CatalogTypeList,
      await read((r) => r.catalogTypes(undefined, { limit: 200 })),
    );
    expect(all.total).toBe(catalog.types.length);
    expect(all.items.find((t) => t.id === 'fixture.downlight')!.uses).toBe(
      seed.placements.filter((p) => p.typeId === 'fixture.downlight').length,
    );
    const wardrobes = await read((r) => r.catalogTypes(undefined, { query: 'wardrobe' }));
    expect(wardrobes.items).toEqual([
      {
        id: 'furniture.wardrobe',
        kind: 'furniture',
        name: 'Wardrobe',
        defaultSize: { width: 1.2, depth: 0.6, height: 2 },
        uses: 2,
      },
    ]);
    const onlyOpenings = await read((r) => r.catalogTypes(undefined, { kind: 'openings' }));
    expect(onlyOpenings.items.every((t) => t.kind === 'openings')).toBe(true);

    const wardrobe = valid(
      CatalogTypeDetail,
      await read((r) => r.catalogType(undefined, 'furniture.wardrobe')),
    );
    expect(wardrobe.mounting).toBe('floor');
    expect(wardrobe.parameters.find((p) => p.key === 'width')).toEqual({
      key: 'width',
      label: 'Width',
      type: 'length',
      default: 1.2,
      min: 0.5,
      max: 3.5,
      step: 0.001,
      options: null,
    });
    expect(wardrobe.uses).toEqual([
      {
        id: 'souterrain-wardrobe-1',
        name: 'Stair hall · tall cabinet',
        roomIds: ['souterrain-stair-hall'],
      },
      {
        id: 'souterrain-wardrobe-2',
        name: 'Bed room · wardrobe wall',
        roomIds: ['souterrain-bed-room'],
      },
    ]);
    const door = await read((r) => r.catalogType(undefined, 'door.interior'));
    expect(door.mounting).toBeNull();
    expect(door.parameters.some((p) => p.type === 'choice' && p.options !== null)).toBe(true);
  });

  it('searches rooms, openings, furniture, catalogue types and notes', async () => {
    const fridge = valid(
      SearchResults,
      await read((r) => r.search(undefined, { query: 'Fridge' })),
    );
    expect(fridge.items).toEqual([
      {
        kind: 'furniture',
        id: HQ_FRIDGE,
        name: 'HQ kitchen · fridge',
        roomId: 'ground-floor-kitchen',
        matched: { field: 'name', text: 'HQ kitchen · fridge' },
      },
      {
        kind: 'furniture',
        id: FRIDGE,
        name: 'Kitchen · fridge-freezer',
        roomId: KITCHEN,
        matched: { field: 'name', text: 'Kitchen · fridge-freezer' },
      },
      {
        kind: 'furniture',
        id: SIDE_BY_SIDE,
        name: 'Kitchen · side-by-side fridge',
        roomId: KITCHEN,
        matched: { field: 'name', text: 'Kitchen · side-by-side fridge' },
      },
      {
        kind: 'catalog-type',
        id: 'appliance.fridge-freezer',
        name: 'Fridge-freezer',
        roomId: null,
        matched: { field: 'name', text: 'Fridge-freezer' },
      },
    ]);
    const types = await read((r) =>
      r.search(undefined, { query: 'fridge', kinds: ['catalog-type'] }),
    );
    expect(types.items.map((m) => m.kind)).toEqual(['catalog-type']);
    const both = await read((r) => r.search(undefined, { query: 'bed room door' }));
    expect(both.items.map((m) => m.id)).toContain('door-souterrain-corridor-bed-room');
    const rooms = await read((r) => r.search(undefined, { query: 'kitchen', kinds: ['room'] }));
    expect(rooms.items).toEqual([
      {
        kind: 'room',
        id: KITCHEN,
        name: 'Kitchen',
        roomId: KITCHEN,
        matched: { field: 'name', text: 'Kitchen' },
      },
      {
        kind: 'room',
        id: 'ground-floor-kitchen',
        name: 'HQ kitchen',
        roomId: 'ground-floor-kitchen',
        matched: { field: 'name', text: 'HQ kitchen' },
      },
    ]);
    expect((await read((r) => r.search(undefined, { query: 'zzz-nothing' }))).total).toBe(0);
  });

  it('shows a note on a use in its room, a note on a type with the type, and both in search', async () => {
    const agent = { 'x-my-home-actor': 'agent' };
    const onUse = await inject(
      'POST',
      '/api/notes',
      { subject: { kind: 'use', id: FRIDGE }, homeId: 'home', body: 'Hums at night (marker-use)' },
      agent,
    );
    const onType = await inject(
      'POST',
      '/api/notes',
      {
        subject: { kind: 'type', id: 'furniture.wardrobe' },
        body: 'Check the depth (marker-type)',
      },
      agent,
    );
    expect([onUse.statusCode, onType.statusCode]).toEqual([201, 201]);
    try {
      const kitchen = valid(RoomDetail, await read((r) => r.room(undefined, KITCHEN)));
      expect(kitchen.notes).toEqual([
        {
          id: onUse.json().id,
          subject: { kind: 'use', id: FRIDGE },
          body: 'Hums at night (marker-use)',
          updatedAt: onUse.json().updatedAt,
        },
      ]);
      const wardrobe = valid(
        CatalogTypeDetail,
        await read((r) => r.catalogType(undefined, 'furniture.wardrobe')),
      );
      expect(wardrobe.notes.map((n) => n.body)).toEqual(['Check the depth (marker-type)']);
      const found = valid(
        SearchResults,
        await read((r) => r.search(undefined, { query: 'marker' })),
      );
      expect(found.items).toEqual([
        {
          kind: 'note',
          id: onUse.json().id,
          name: 'Hums at night (marker-use)',
          roomId: KITCHEN,
          matched: { field: 'body', text: 'Hums at night (marker-use)' },
        },
        {
          kind: 'note',
          id: onType.json().id,
          name: 'Check the depth (marker-type)',
          roomId: null,
          matched: { field: 'body', text: 'Check the depth (marker-type)' },
        },
      ]);
    } finally {
      await ctx.database.db.delete(notes);
    }
  });

  it('searches by a type id, and shows a long note as an excerpt around the word', async () => {
    const byType = await read((r) =>
      r.search(undefined, { query: 'appliance.fridge-freezer', kinds: ['furniture'] }),
    );
    expect(byType.items).toMatchObject([
      {
        id: HQ_FRIDGE,
        matched: { field: 'type', text: 'Fridge-freezer (appliance.fridge-freezer)' },
      },
      { id: FRIDGE, matched: { field: 'type', text: 'Fridge-freezer (appliance.fridge-freezer)' } },
      {
        id: SIDE_BY_SIDE,
        matched: { field: 'type', text: 'Fridge-freezer (appliance.fridge-freezer)' },
      },
    ]);
    const body = `${'Lorem ipsum dolor sit amet. '.repeat(20)}The needle is here. ${'Consectetur. '.repeat(20)}`;
    const created = await inject(
      'POST',
      '/api/notes',
      { subject: { kind: 'use', id: FRIDGE }, homeId: 'home', body },
      { 'x-my-home-actor': 'agent' },
    );
    expect(created.statusCode).toBe(201);
    try {
      const found = valid(
        SearchResults,
        await read((r) => r.search(undefined, { query: 'needle' })),
      );
      expect(found.items).toHaveLength(1);
      const [match] = found.items;
      expect(match!.name).toHaveLength(80);
      expect(match!.name.endsWith('…')).toBe(true);
      expect(match!.matched.text.length).toBeLessThanOrEqual(160);
      expect(match!.matched.text).toContain('needle');
      expect(match!.matched.text.startsWith('…')).toBe(true);
    } finally {
      await ctx.database.db.delete(notes);
    }
  });

  it('leaves out of search a note whose use is in the trash', async () => {
    const row = await ownPlacement();
    const created = await inject(
      'POST',
      '/api/notes',
      { subject: { kind: 'use', id: row!.id }, homeId: 'home', body: 'Trashed marker' },
      { 'x-my-home-actor': 'agent' },
    );
    expect(created.statusCode).toBe(201);
    try {
      expect((await read((r) => r.search(undefined, { query: 'trashed marker' }))).total).toBe(1);
      const removed = await inject(
        'DELETE',
        `/api/homes/home/placements/${row!.id}?version=${row!.version}`,
      );
      expect(removed.statusCode).toBeLessThan(300);
      expect((await read((r) => r.search(undefined, { query: 'trashed marker' }))).total).toBe(0);
    } finally {
      await inject('POST', `/api/homes/home/placements/${row!.id}/restore`, undefined);
      await ctx.database.db.delete(notes);
    }
  });

  it('answers an unknown id as gone, and an unknown filter id too', async () => {
    for (const run of [
      (r: HomeReader) => r.overview('no-such-home'),
      (r: HomeReader) => r.room(undefined, 'no-such-room'),
      (r: HomeReader) => r.rooms(undefined, { levelId: LevelId.parse('no-such-level') }),
      (r: HomeReader) => r.rooms(undefined, { apartmentId: 'no-such-apartment' }),
      (r: HomeReader) => r.openings(undefined, { roomId: RoomId.parse('no-such-room') }),
      (r: HomeReader) => r.furniture(undefined, { levelId: LevelId.parse('no-such-level') }),
      (r: HomeReader) => r.catalogType(undefined, 'furniture.no-such-type'),
    ]) {
      const body = await problem(run);
      expect(body.kind).toBe('gone');
      expect(body.message).toMatch(/no-such-.* not found$/);
    }
  });

  it("gives the viewer's scene: the level modelled inside, its furniture and its openings' parameters", async () => {
    const scene = valid(ViewerScene, await read((r) => r.viewerScene(undefined)));
    expect(scene.contract).toBe(VIEWER_CONTRACT);
    expect(scene.home.level).toMatchObject({ id: 'souterrain', elevation: -2.6, height: 2.35 });
    expect(scene.home.rooms.map((r) => r.id)).toContain(KITCHEN);
    expect(scene.home.rooms).toHaveLength(8);
    expect(scene.home.stairs).toHaveLength(1);
    expect(scene.home.stairLevels).toEqual([{ id: 'ground-floor', elevation: 0 }]);

    const fridge = scene.placements.find((p) => p.id === FRIDGE)!;
    expect(fridge).toMatchObject({ typeId: 'appliance.fridge-freezer', roomId: KITCHEN });
    expect(scene.placements.length).toBeGreaterThan(20);
    expect(scene.placements.length).toBeLessThan(seed.placements.length);
    expect(scene.placements.filter((p) => catalog.get(p.typeId)?.kind === 'outdoor')).toEqual([]);
    expect(scene.placements.filter((p) => p.id.startsWith('ground-floor'))).toEqual([]);

    const openings = new Set<string>(scene.home.openings.map((o) => o.id));
    const overridden = seed.openingOverrides.filter((o) => openings.has(o.useId));
    expect(overridden.length).toBeGreaterThan(0);
    expect(scene.openingOverrides.map((o) => o.useId).sort()).toEqual(
      overridden.map((o) => o.useId).sort(),
    );
    const door = overridden.find((o) => o.useId === 'door-souterrain-corridor-bath-room')!;
    const effective = scene.openingOverrides.find((o) => o.useId === door.useId)!.params;
    expect(effective).toMatchObject(door.params);
    expect(Object.keys(effective).length).toBeGreaterThan(Object.keys(door.params).length);

    const keys = keysOf(scene);
    expect(NEVER_IN_THE_VIEWER.filter((key) => keys.has(key))).toEqual([]);
    expect(JSON.stringify(scene)).not.toMatch(/https?:\/\//);
    expect(await read((r) => r.viewerScene('home'))).toEqual(scene);
    expect(await problem((r) => r.viewerScene('no-such-home'))).toMatchObject({ kind: 'gone' });
  });

  it('leaves out a removed placement', async () => {
    const before = await read((r) => r.overview(undefined));
    const row = await ownPlacement();
    const removed = await inject(
      'DELETE',
      `/api/homes/home/placements/${row!.id}?version=${row!.version}`,
    );
    expect(removed.statusCode).toBeLessThan(300);
    try {
      const after = await read(async (r) => ({
        overview: await r.overview(undefined),
        found: await r.furniture(undefined, { limit: 200 }),
        search: await r.search(undefined, { query: row!.id, kinds: ['furniture'] }),
      }));
      expect(after.overview.counts.furniture).toBe(before.counts.furniture - 1);
      expect(after.found.items.map((f) => f.id)).not.toContain(row!.id);
      expect(after.search.total).toBe(0);
    } finally {
      const restored = await inject(
        'POST',
        `/api/homes/home/placements/${row!.id}/restore`,
        undefined,
      );
      expect(restored.statusCode).toBeLessThan(300);
    }
  });

  it('changes no row, whatever is read', async () => {
    const count = async () => [
      (await ctx.database.db.select().from(homes)).length,
      (await ctx.database.db.select().from(placements)).length,
      (await ctx.database.db.select().from(history)).length,
      (await ctx.database.db.select().from(notes)).length,
    ];
    const before = await count();
    const calls: ((r: HomeReader) => Promise<unknown>)[] = [
      (r: HomeReader) => r.overview(undefined),
      (r: HomeReader) => r.rooms(undefined, {}),
      (r: HomeReader) => r.room(undefined, KITCHEN),
      (r: HomeReader) => r.openings(undefined, {}),
      (r: HomeReader) => r.furniture(undefined, {}),
      (r: HomeReader) => r.catalogTypes(undefined, {}),
      (r: HomeReader) => r.catalogType(undefined, 'furniture.bed'),
      (r: HomeReader) => r.search(undefined, { query: 'door' }),
      (r: HomeReader) => r.viewerScene(undefined),
    ];
    for (const run of calls) await read(run);
    expect(await count()).toEqual(before);
  });

  it('never answers a key that tells where the house is or links to an image', () => {
    expect(answers.length).toBeGreaterThan(10);
    const keys = keysOf(answers);
    expect(FORBIDDEN.filter((key) => keys.has(key))).toEqual([]);
    expect([...keys].filter((key) => /bearing|declination|sensor/i.test(key))).toEqual([]);
  });

  it('says so when the environment has no home', async () => {
    await ctx.database.db.delete(homes);
    expect(await problem((r) => r.overview(undefined))).toMatchObject({
      kind: 'gone',
      message: 'This environment has no home',
    });
  });
});
