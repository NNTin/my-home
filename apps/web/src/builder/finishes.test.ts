import { finishes, HomeModel, pointInPolygon, withoutFinishes } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import mockHomeJson from '../../../../packages/shared/test-fixtures/mock-home.json';
import { buildHome, type HomeScene, type WallFace } from './buildHome';
import { PLAN_COLORS, shellItems } from './drawList';
import { toOutline } from '../geom/plan';
import { joinedWalls } from './wallJoins';

const realModel = () => withoutFinishes(HomeModel.parse(structuredClone(realHomeJson)));
const mockModel = () => HomeModel.parse(structuredClone(mockHomeJson));
const home = buildHome(realModel());
const mock = buildHome(mockModel());

const chosen = (finish: string, rest: Record<string, unknown> = {}) => ({
  finish,
  source: 'estimated-from-photo' as const,
  ...rest,
});

const longFaces = (scene: HomeScene) =>
  scene.wallFaces.filter((f) => f.part === 'front' || f.part === 'back');

function inFront(face: WallFace): [number, number] {
  const [x, , z] = face.center;
  const along = face.outline.reduce((sum, p) => sum + p[0], 0) / face.outline.length;
  const across = face.outline[0]![2] + Math.sign(face.outline[0]![2]) * 0.05;
  const [c, sn] = [Math.cos(face.rotationY), Math.sin(face.rotationY)];
  return [x + along * c + across * sn, z - along * sn + across * c];
}

describe('default finishes of a home that names none', () => {
  it.each([
    ['home', home],
    ['mock-home', mock],
  ])('every shell item of %s names a finish of the library', (_name, scene) => {
    for (const item of shellItems(scene)) {
      expect(finishes.get(item.finish), `${item.id}: ${item.finish}`).toBeDefined();
      expect(item.tint, item.id).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('draws the souterrain and the designed floors above plain', () => {
    const floors = Object.fromEntries(home.roomFloors.map((r) => [r.roomId, r.finish.finish]));
    expect(floors['souterrain-kitchen']).toBe('floor.neutral');
    expect(floors['ground-floor-office']).toBe('floor.neutral');
    expect(floors['first-floor-server-room']).toBe('floor.neutral');
    for (const c of home.roomCeilings) {
      const shell = c.levelId === 'first-floor' || c.roomId === 'ground-floor-stairwell';
      expect(c.finish.finish, c.roomId).toBe(shell ? 'shell.neutral' : 'paint.plain');
    }
    for (const c of home.ceilings) expect(c.finish.finish).toBe('paint.plain');
    for (const s of home.slabs) expect(s.finish.finish).toBe('shell.neutral');
  });

  it('draws the outside by kind: facade, roof, ground, outbuildings, stairs', () => {
    expect(new Set(home.roofPlanes.map((r) => r.finish.finish))).toEqual(
      new Set(['roof.clay-tile']),
    );
    const areas = Object.fromEntries(home.outdoorAreas.map((a) => [a.kind, a.finish.finish]));
    expect(areas).toEqual({
      driveway: 'paving.concrete-slab',
      garden: 'grass.lawn',
      patio: 'paving.concrete-slab',
      embankment: 'concrete.screed',
      path: 'paving.concrete-slab',
      gravel: 'gravel.fine',
      road: 'asphalt.plain',
    });
    const garage = home.outbuildings.find((b) => b.kind === 'garage')!;
    expect(garage.finishes.walls).toEqual({
      finish: 'render.facade',
      tint: '#e4e0d6',
      rotation: 0,
    });
    expect(home.stairs[0]!.finishes).toMatchObject({
      treads: { finish: 'tile.oak-look' },
      risers: { finish: 'paint.plain' },
      railing: { finish: 'wood.veneer' },
      balusters: { finish: 'metal.brushed' },
    });
    const terrain = shellItems(home).filter((i) => i.group.kind === 'terrain');
    expect(new Set(terrain.map((i) => i.finish))).toEqual(new Set(['soil.plain']));
  });
});

describe('wall faces', () => {
  it('every wall has faces on both sides', () => {
    for (const [scene, model] of [
      [home, realModel()],
      [mock, mockModel()],
    ] as const) {
      for (const wall of model.walls) {
        const faces = longFaces(scene).filter((f) => f.wallId === wall.id);
        expect(
          faces.some((f) => f.part === 'front'),
          wall.id,
        ).toBe(true);
        expect(
          faces.some((f) => f.part === 'back'),
          wall.id,
        ).toBe(true);
      }
    }
  });

  it('a face takes the wall finish of the room in front of it', () => {
    const model = realModel();
    const rooms = model.rooms.map((r) => ({ ...r, plan: toOutline(r.outline) }));
    let bordering = 0;
    for (const face of longFaces(home)) {
      const room = rooms.find(
        (r) => r.levelId === face.levelId && pointInPolygon(inFront(face), r.plan),
      );
      expect(face.roomId, face.id).toBe(room?.id);
      if (room) bordering += 1;
    }
    expect(bordering).toBeGreaterThan(30);
  });

  it('a face that borders no room outside the footprint is an outer face: the facade', () => {
    const footprint = toOutline(realModel().building.footprint);
    const exterior = new Set<string>(
      realModel()
        .walls.filter((w) => w.kind === 'exterior')
        .map((w) => w.id),
    );
    const outer = longFaces(home).filter(
      (f) => exterior.has(f.wallId) && !f.roomId && !pointInPolygon(inFront(f), footprint),
    );
    expect(outer.length).toBeGreaterThanOrEqual(exterior.size);
    for (const face of outer) expect(face.finish.finish).toBe('render.facade');
    for (const face of home.wallFaces.filter((f) => f.roomId)) {
      expect(face.finish.finish).not.toBe('render.facade');
    }
  });

  it('the two faces of a wall between two rooms take each room’s own finish', () => {
    const model = realModel();
    const room = (id: string) => model.rooms.find((r) => r.id === id)!;
    room('souterrain-kitchen').finishes = { walls: chosen('tile.light-60') };
    room('souterrain-bath-room').finishes = { walls: chosen('plaster.fine', { tint: '#dde6ee' }) };
    const scene = buildHome(model);
    const faces = scene.wallFaces;
    const of = (id: string) => faces.filter((f) => f.roomId === id);
    expect(of('souterrain-kitchen').length).toBeGreaterThan(3);
    for (const f of of('souterrain-kitchen')) expect(f.finish.finish).toBe('tile.light-60');
    for (const f of of('souterrain-bath-room')) {
      expect(f.finish).toEqual({ finish: 'plaster.fine', tint: '#dde6ee', rotation: 0 });
    }
    for (const f of of('souterrain-corridor')) expect(f.finish.finish).toBe('paint.plain');
    expect(
      realModel().walls.some((w) => {
        const own = longFaces(scene).filter((f) => f.wallId === w.id);
        return (
          own.some((f) => f.roomId === 'souterrain-kitchen') &&
          own.some((f) => f.roomId !== undefined && f.roomId !== 'souterrain-kitchen')
        );
      }),
    ).toBe(true);
  });

  it('the reveal of a window is the room’s wall indoors and the facade outdoors', () => {
    const reveals = home.wallFaces.filter((f) => f.openingId === 'window-souterrain-kitchen-north');
    expect(reveals).toHaveLength(8);
    expect(new Set(reveals.filter((f) => f.roomId).map((f) => f.finish.finish))).toEqual(
      new Set(['paint.plain']),
    );
    expect(new Set(reveals.filter((f) => !f.roomId).map((f) => f.finish.finish))).toEqual(
      new Set(['render.facade']),
    );
  });

  it('textures run along the wall from its start and up from its floor', () => {
    const model = realModel();
    const walls = joinedWalls(model).walls;
    for (const wall of home.wallFaces) {
      const source = walls.find((w) => w.id === wall.wallId);
      if (!source) continue;
      const level = model.levels.find((l) => l.id === wall.levelId)!;
      expect(wall.uv.origin).toEqual([
        source.start.x.value,
        level.elevation.value,
        source.start.z.value,
      ]);
      expect(wall.uv.v).toEqual([0, 1, 0]);
      expect(Math.hypot(...wall.uv.u)).toBeCloseTo(1, 9);
      expect(wall.uv.u[1]).toBe(0);
    }
  });
});

describe('room ceilings', () => {
  it('lie just under the slab above, one per room, and none under the pitched roof', () => {
    const model = realModel();
    expect(home.roomCeilings.map((c) => c.roomId)).toEqual(
      model.rooms.filter((r) => r.levelId !== 'first-floor').map((r) => r.id),
    );
    for (const c of home.roomCeilings) {
      const level = model.levels.find((l) => l.id === c.levelId)!;
      expect(c.y).toBeCloseTo(level.elevation.value + level.height.value - 0.005, 9);
      expect(c.y).toBeLessThan(level.elevation.value + level.height.value);
    }
  });

  it('are open where a stair leaves the level', () => {
    const hall = home.roomCeilings.find((c) => c.roomId === 'souterrain-stair-hall')!;
    expect(hall.holes).toEqual([home.stairs[0]!.well]);
  });

  it('are shown and hidden like lowered ceilings: with the level above', () => {
    const items = shellItems(home).filter((i) => i.id.endsWith(':ceiling'));
    expect(items.length).toBe(home.roomCeilings.length);
    for (const item of items) expect(item.group.kind).toBe('ceiling');
  });
});

describe('finishes of the home model', () => {
  const finished = (): HomeScene => {
    const model = realModel();
    model.rooms.find((r) => r.id === 'souterrain-living-room')!.finishes = {
      floor: chosen('tile.oak-look', { tint: '#d9c2a0', rotation: 90 }),
      ceiling: chosen('plaster.fine'),
    };
    model.building.finishes = { facade: chosen('render.facade', { tint: '#e8e0d0' }) };
    model.outdoorAreas.find((a) => a.id === 'driveway')!.finish = chosen('gravel.fine');
    model.stairs![0]!.finish = chosen('tile.light-60');
    model.stairs![0]!.risers = chosen('plaster.fine', { tint: '#e2d5c2' });
    model.stairs![0]!.railing = chosen('plastic.matt', { tint: '#303030' });
    model.outbuildings!.find((b) => b.kind === 'shed')!.finish = chosen('paint.plain', {
      tint: '#ffffff',
    });
    return buildHome(HomeModel.parse(model));
  };

  it('reach the draw list with their tint', () => {
    const items = shellItems(finished());
    const item = (id: string) => items.find((i) => i.id === id)!;
    expect(item('souterrain-living-room:floor')).toMatchObject({
      finish: 'tile.oak-look',
      tint: '#d9c2a0',
    });
    expect(item('souterrain-living-room:ceiling').finish).toBe('plaster.fine');
    expect(item('souterrain-kitchen:floor').finish).toBe('floor.neutral');
    expect(item('driveway').finish).toBe('gravel.fine');
    const facade = items.filter((i) => i.finish === 'render.facade' && i.tint === '#e8e0d0');
    expect(facade.filter((i) => i.group.kind === 'level').length).toBe(
      shellItems(home).filter((i) => i.finish === 'render.facade' && i.group.kind === 'level')
        .length,
    );
    expect(facade.filter((i) => i.group.kind === 'roof').map((i) => i.id)).toEqual([
      'roof-chimney',
    ]);
    expect(
      items.filter((i) => i.id.includes(':tread') || i.id.includes(':landing'))[0]!.finish,
    ).toBe('tile.light-60');
    const stair = (part: string) => items.find((i) => i.id.includes(`:${part}:`))!;
    expect(stair('flight')).toMatchObject({ finish: 'plaster.fine', tint: '#e2d5c2' });
    expect(items.find((i) => i.id.endsWith(':slab'))!.finish).toBe('plaster.fine');
    for (const part of ['post', 'stringer', 'handrail']) {
      expect(stair(part)).toMatchObject({ finish: 'plastic.matt', tint: '#303030' });
    }
    expect(stair('baluster').finish).toBe('metal.brushed');
  });

  it('a floor turned by a quarter runs its texture along plan z', () => {
    const items = shellItems(finished());
    expect(items.find((i) => i.id === 'souterrain-living-room:floor')!.uv).toEqual({
      origin: [0, 0, 0],
      u: [0, 0, 1],
      v: [-1, 0, 0],
    });
    expect(items.find((i) => i.id === 'souterrain-kitchen:floor')!.uv).toBeUndefined();
  });
});

function bathRoom(model: HomeModel) {
  const room = model.rooms.find((r) => r.id === 'souterrain-bath-room');
  if (!room) throw new Error('the home has no bath room');
  return room;
}

describe('a wall face with its own finish', () => {
  const tile = chosen('tile.light-20x50', { tint: '#e8dfcc' });
  const d = (value: number) => ({ value, source: 'mock' as const });
  const EAST = 'souterrain-wall-bath-room-kitchen';
  const SOUTH = 'souterrain-wall-bath-room-corridor';
  const NORTH = 'souterrain-wall-north';
  const bathFaces = (faces: unknown[], walls = chosen('plaster.fine')) => {
    const model = realModel();
    bathRoom(model).finishes = { walls, faces: faces as never };
    return longFaces(buildHome(HomeModel.parse(model)));
  };
  const span = (f: WallFace, axis: 0 | 1) => {
    const values = f.outline.map((p) => p[axis]);
    return [Math.min(...values), Math.max(...values)].map((v) => Math.round(v * 1000) / 1000);
  };

  it('draws that face in it, and the room’s other faces and the far side of the wall as before', () => {
    const faces = bathFaces([{ wallId: EAST, finish: tile }]);
    const east = faces.filter((f) => f.wallId === EAST);
    expect(east.filter((f) => f.roomId === 'souterrain-bath-room').map((f) => f.finish)).toEqual([
      { finish: 'tile.light-20x50', tint: '#e8dfcc', rotation: 0 },
    ]);
    expect(
      east.filter((f) => f.roomId === 'souterrain-kitchen').map((f) => f.finish.finish),
    ).toEqual(['paint.plain']);
    const others = faces.filter((f) => f.roomId === 'souterrain-bath-room' && f.wallId !== EAST);
    expect(others.length).toBeGreaterThan(2);
    expect(new Set(others.map((f) => f.finish.finish))).toEqual(new Set(['plaster.fine']));
  });

  it('draws a stretch of a face in it: the face is cut there, top to bottom', () => {
    const south = bathFaces([{ wallId: SOUTH, from: d(1.76), finish: tile }]).filter(
      (f) => f.wallId === SOUTH && f.roomId === 'souterrain-bath-room',
    );
    expect(south.map((f) => [f.finish.finish, ...span(f, 0)])).toEqual([
      ['plaster.fine', 0, 1.76],
      ['tile.light-20x50', 1.76, 2.99],
    ]);
    const all = bathFaces([{ wallId: SOUTH, to: d(3.11), finish: tile }]).filter(
      (f) => f.wallId === SOUTH && f.part === south[0]?.part,
    );
    expect(all.map((f) => [f.roomId, f.finish.finish, ...span(f, 0)])).toEqual([
      ['souterrain-bath-room', 'tile.light-20x50', 0, 2.99],
      ['souterrain-kitchen', 'paint.plain', 2.99, 3.11],
    ]);
  });

  it('draws a band up to its height and the room’s walls above, on the room’s part of a long wall only', () => {
    const band = { wallId: NORTH, finish: chosen('tile.light-60'), upTo: d(1.18) };
    const north = bathFaces([band]).filter((f) => f.wallId === NORTH && f.part === 'back');
    const bath = north.filter((f) => f.roomId === 'souterrain-bath-room');
    expect(bath.map((f) => [f.finish.finish, ...span(f, 0), ...span(f, 1)])).toEqual([
      ['tile.light-60', 3.5, 6.49, 0, 1.18],
      ['plaster.fine', 3.5, 6.49, 1.18, 2.6],
    ]);
    const beside = north.filter((f) => f.roomId !== 'souterrain-bath-room');
    expect(beside.length).toBeGreaterThan(1);
    for (const f of beside) expect(span(f, 1), f.id).toEqual([0, 2.6]);
    const above = bathFaces([{ ...band, above: tile }]).filter(
      (f) => f.wallId === NORTH && f.roomId === 'souterrain-bath-room',
    );
    expect(above.map((f) => f.finish.finish)).toEqual(['tile.light-60', 'tile.light-20x50']);
  });

  it('a band that a section cuts off below its height is the one finish', () => {
    const model = realModel();
    bathRoom(model).finishes = {
      faces: [{ wallId: EAST as never, finish: chosen('tile.light-60'), upTo: d(1.18) }],
    };
    const cut = buildHome(HomeModel.parse(model), undefined, {
      tops: new Map([[EAST, 1]]),
      finish: tile as never,
    });
    const east = longFaces(cut).filter(
      (f) => f.wallId === EAST && f.roomId === 'souterrain-bath-room',
    );
    expect(east.map((f) => [f.finish.finish, ...span(f, 1)])).toEqual([['tile.light-60', 0, 1]]);
  });

  it('keeps the skirting of the room in one piece along a face of two finishes', () => {
    const count = (scene: HomeScene) =>
      scene.skirting.filter((s) => s.roomId === 'souterrain-bath-room').length;
    const model = realModel();
    const plain = count(buildHome(HomeModel.parse(model)));
    bathRoom(model).finishes = {
      faces: [{ wallId: SOUTH as never, from: d(1.76), finish: tile }],
    };
    expect(count(buildHome(HomeModel.parse(model)))).toBe(plain);
  });
});

describe('the finishes of the real home', () => {
  it('tiles the bath room face by face: light tiles east, the floor’s tile behind the shower, a dark strip over the ledges', () => {
    const real = buildHome(HomeModel.parse(structuredClone(realHomeJson)));
    const bath = longFaces(real).filter((f) => f.roomId === 'souterrain-bath-room');
    const looks = (wallId: string) =>
      bath
        .filter((f) => f.wallId === wallId)
        .map(
          (f) =>
            `${f.finish.finish} ${f.finish.tint} to ${Math.max(...f.outline.map((p) => p[1]))}`,
        );
    expect(looks('souterrain-wall-bath-room-kitchen')).toEqual([
      'tile.light-20x50 #e8dfcc to 2.35',
    ]);
    expect(looks('souterrain-wall-bath-room-corridor')).toEqual([
      'paint.plain #f2efe8 to 2.35',
      'tile.light-60 #b0a698 to 2.35',
    ]);
    for (const wallId of ['souterrain-wall-north', 'souterrain-wall-work-room-bath-room']) {
      expect(looks(wallId).map((look) => look.replace(/ to 2\.(35|6)$/, ' to the top'))).toEqual([
        'tile.light-60 #91877a to 1.18',
        'paint.plain #f2efe8 to the top',
      ]);
    }
  });

  const real = buildHome(HomeModel.parse(structuredClone(realHomeJson)));
  const items = shellItems(real);
  const item = (id: string) => items.find((i) => i.id === id)!;

  it('draws the oak floor in the rooms, tiles in the bath room and concrete in the boiler room', () => {
    for (const room of ['corridor', 'kitchen', 'living-room', 'bed-room', 'work-room']) {
      expect(item(`souterrain-${room}:floor`), room).toMatchObject({
        finish: 'tile.oak-look',
        tint: '#edd5b0',
      });
      expect(item(`souterrain-${room}:floor`).uv, room).toBeUndefined();
    }
    const faces = real.wallFaces;
    const walls = (room: string) =>
      new Set(faces.filter((f) => f.roomId === `souterrain-${room}`).map((f) => f.finish.finish));
    expect(walls('bath-room')).toEqual(
      new Set(['paint.plain', 'tile.light-20x50', 'tile.light-60']),
    );
    expect(walls('corridor')).toEqual(new Set(['plaster.fine']));
    expect(walls('kitchen')).toEqual(new Set(['paint.plain']));
    expect(item('souterrain-stair-hall:floor')).toMatchObject({
      finish: 'tile.oak-look',
      tint: '#edd5b0',
    });
    expect(walls('stair-hall')).toEqual(new Set(['plaster.fine']));
    expect(item('souterrain-boiler-room:floor').finish).toBe('concrete.screed');
    expect(item('souterrain-boiler-room:ceiling')).toMatchObject({
      finish: 'paint.plain',
      tint: '#b8b7b3',
    });
  });

  it('tiles the bath room floor in its own tint, darker than its walls', () => {
    expect(item('souterrain-bath-room:floor')).toMatchObject({
      finish: 'tile.light-60',
      tint: '#c2b7a8',
    });
  });

  it('keeps the defaults where no photo shows the surface', () => {
    expect(new Set(real.roofPlanes.map((r) => r.finish.finish))).toEqual(
      new Set(['roof.clay-tile']),
    );
  });

  it('draws the facade in its own tint and the walls of the patio entrance as rubble', () => {
    const facade = items.filter((i) => i.finish === 'render.facade' && i.group.kind === 'level');
    expect(facade.length).toBeGreaterThan(10);
    expect(new Set(facade.map((i) => i.tint))).toEqual(new Set(['#e5e3de']));
    const rubble = real.outdoorAreas.filter((a) => a.finish.finish === 'stone.rubble');
    expect(rubble).toHaveLength(14);
    expect(new Set(rubble.map((a) => a.kind))).toEqual(new Set(['embankment']));
    expect(item('patio-souterrain').finish).toBe('paving.concrete-slab');
    expect(item('garden-souterrain').finish).toBe('grass.lawn');
  });

  it('draws the designed ground floor and attic in their finishes', () => {
    expect(item('ground-floor-office:floor').finish).toBe('tile.oak-look');
    expect(item('ground-floor-office:ceiling').finish).toBe('paint.plain');
    expect(item('first-floor-server-room:floor').finish).toBe('tile.light-60');
  });
});

describe('"Plan colours"', () => {
  it('restores the room colours of the viewer before finishes, in the order of the rooms', () => {
    const coloured = shellItems(home, { planColours: true });
    const floors = coloured.filter((i) => i.id.endsWith(':floor') && i.group.kind === 'level');
    expect(floors).toHaveLength(home.roomFloors.length);
    expect(PLAN_COLORS).toEqual(['#e9d8b4', '#d7e3c8', '#cfdbe6', '#ead0cc', '#ddd3e8', '#e6e0c4']);
    floors.forEach((floor, i) => {
      expect(floor.tint).toBe(PLAN_COLORS[i % PLAN_COLORS.length]);
      expect(floor.finish).toBe('floor.neutral');
    });
    const tintOf = (id: string) => coloured.find((i) => i.id === id)?.tint;
    for (const d of home.doorReveals) {
      for (const f of d.floors) {
        const room = home.roomFloors[f.roomIndex ?? -1];
        expect(tintOf(f.id)).toBe(room && tintOf(room.id));
      }
    }
  });

  it('is off by default, and changes nothing but the room floors and their doorways', () => {
    const plain = shellItems(home);
    const coloured = shellItems(home, { planColours: true });
    expect(shellItems(home, {})).toEqual(plain);
    expect(coloured.map((i) => i.id)).toEqual(plain.map((i) => i.id));
    const changed = coloured.filter((item, i) => item.tint !== plain[i]!.tint);
    const doorways = home.doorReveals.flatMap((d) => d.floors.map((f) => f.id));
    expect(doorways).toHaveLength(12);
    expect(changed.map((i) => i.id).sort()).toEqual(
      [...home.roomFloors.map((r) => r.id), ...doorways].sort(),
    );
  });

  it('overrides a room’s own floor finish too', () => {
    const model = realModel();
    model.rooms.find((r) => r.id === 'souterrain-kitchen')!.finishes = {
      floor: chosen('tile.light-60'),
    };
    const scene = buildHome(model);
    const kitchen = (options?: { planColours: boolean }) =>
      shellItems(scene, options).find((i) => i.id === 'souterrain-kitchen:floor')!;
    expect(kitchen().finish).toBe('tile.light-60');
    expect(kitchen({ planColours: true }).finish).toBe('floor.neutral');
  });
});
