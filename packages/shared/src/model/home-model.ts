import { z } from 'zod';
import { catalog } from '../catalog/catalog';
import { TypeId } from '../catalog/ids';
import { OpeningType } from '../catalog/opening-type';
import type { CatalogType } from '../catalog/types';
import { GeneratedImageId, TEXTURE_PAIR_MESSAGE, TextureMetres } from '../finishes/custom-texture';
import { finishes } from '../finishes/library';
import { FinishId, type FinishSurface } from '../finishes/types';

export const HOME_SCHEMA_VERSION = 1;

export const DimensionSource = z
  .enum(['mock', 'estimated-from-photo', 'measured', 'geodata'])
  .meta({ id: 'DimensionSource', description: 'Where a dimension value comes from.' });
export type DimensionSource = z.infer<typeof DimensionSource>;

const dimension = (value: z.ZodNumber, id: string, description: string) =>
  z
    .strictObject({
      value,
      source: DimensionSource,
      note: z.string().max(500).optional(),
    })
    .meta({ id, description });

export const Dimension = dimension(z.number(), 'Dimension', 'A value in metres with provenance.');
export type Dimension = z.infer<typeof Dimension>;

export const PositiveDimension = dimension(
  z.number().positive(),
  'PositiveDimension',
  'A strictly positive value in metres with provenance.',
);
export const NonNegativeDimension = dimension(
  z.number().nonnegative(),
  'NonNegativeDimension',
  'A non-negative value in metres with provenance.',
);

export const Id = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Ids use letters, digits, "-" and "_"')
  .max(64)
  .meta({ id: 'Id' });
export type Id = z.infer<typeof Id>;

export const HomeId = Id.brand<'HomeId'>();
export type HomeId = z.infer<typeof HomeId>;

export const Point = z
  .strictObject({ x: Dimension, z: Dimension })
  .meta({ id: 'Point', description: 'A plan point (x east, z south) in metres.' });
export type Point = z.infer<typeof Point>;

export const Polygon = z
  .array(Point)
  .min(3)
  .meta({ id: 'Polygon', description: 'A simple polygon on the plan, at least 3 points.' });
export type Polygon = z.infer<typeof Polygon>;

export const Bearing = z
  .strictObject({
    value: z.number().min(-360).max(360),
    source: DimensionSource,
    note: z.string().max(500).optional(),
  })
  .meta({ id: 'Bearing', description: 'An angle in degrees with provenance.' });
export type Bearing = z.infer<typeof Bearing>;

export const Pitch = z
  .strictObject({
    value: z.number().gt(0).lt(80),
    source: DimensionSource,
    note: z.string().max(500).optional(),
  })
  .meta({ id: 'Pitch', description: 'A roof pitch in degrees (0 to 80) with provenance.' });
export type Pitch = z.infer<typeof Pitch>;

export const Name = z.string().min(1).max(200);

export const FinishUse = z
  .strictObject({
    finish: FinishId,
    tint: z
      .string()
      .regex(/^#[0-9a-f]{6}$/, 'Colours are written as #rrggbb, lower case')
      .optional(),
    rotation: z.union([z.literal(0), z.literal(90)]).optional(),
    textureImageId: GeneratedImageId.optional(),
    textureMetres: TextureMetres.optional(),
    source: DimensionSource,
    photos: z.array(Id).max(50).optional(),
    note: z.string().max(500).optional(),
  })
  .meta({
    id: 'FinishUse',
    description:
      'A finish of the library chosen for a surface. "textureImageId" names an approved generated texture of the image store that the viewer loads over it, "textureMetres" the metres one tile covers.',
  });
export type FinishUse = z.infer<typeof FinishUse>;

export const FlatRoof = z.strictObject({ type: z.literal('flat') }).meta({ id: 'FlatRoof' });

export const RoofWindow = z
  .strictObject({
    id: Id,
    name: Name,
    typeId: TypeId,
    side: z.enum(['min', 'max']),
    offset: NonNegativeDimension,
    fromEave: NonNegativeDimension,
    width: PositiveDimension,
    length: PositiveDimension,
  })
  .meta({ id: 'RoofWindow' });
export type RoofWindow = z.infer<typeof RoofWindow>;

export const ChimneyFlue = z
  .strictObject({
    x: Dimension,
    z: Dimension,
    diameter: PositiveDimension,
    top: Dimension,
  })
  .meta({ id: 'ChimneyFlue' });
export type ChimneyFlue = z.infer<typeof ChimneyFlue>;

export const Chimney = z
  .strictObject({
    id: Id,
    name: Name,
    x: Dimension,
    z: Dimension,
    width: PositiveDimension,
    depth: PositiveDimension,
    top: Dimension,
    finish: FinishUse.optional(),
    flues: z.array(ChimneyFlue).optional(),
  })
  .meta({ id: 'Chimney' });
export type Chimney = z.infer<typeof Chimney>;

export const GableRoof = z
  .strictObject({
    type: z.literal('gable'),
    ridgeAxis: z.enum(['x', 'z']),
    pitch: Pitch,
    kneeWallHeight: NonNegativeDimension,
    overhang: NonNegativeDimension,
    windows: z.array(RoofWindow).optional(),
    chimneys: z.array(Chimney).optional(),
  })
  .meta({ id: 'GableRoof' });
export type GableRoof = z.infer<typeof GableRoof>;

export const Roof = z.discriminatedUnion('type', [FlatRoof, GableRoof]).meta({ id: 'Roof' });
export type Roof = z.infer<typeof Roof>;

export const Building = z.strictObject({
  id: Id,
  name: Name,
  footprint: Polygon,
  roofThickness: PositiveDimension,
  roof: Roof.optional(),
  northBearing: Bearing.optional(),
  magneticDeclination: Bearing.optional(),
  finishes: z.strictObject({ facade: FinishUse.optional(), roof: FinishUse.optional() }).optional(),
});
export type Building = z.infer<typeof Building>;

export const roofOf = (building: Pick<Building, 'roof'>): Roof => building.roof ?? { type: 'flat' };

export const northBearingOf = (building: Pick<Building, 'northBearing'>): number =>
  building.northBearing?.value ?? 0;

export const magneticDeclinationOf = (building: Pick<Building, 'magneticDeclination'>): number =>
  building.magneticDeclination?.value ?? 0;

export const Slope = z
  .strictObject({
    towards: z.enum(['+x', '-x', '+z', '-z']),
    lowElevation: Dimension,
  })
  .meta({ id: 'Slope', description: 'A surface falling linearly across its bounding box.' });
export type Slope = z.infer<typeof Slope>;

export const TerrainPatch = z.strictObject({
  id: Id,
  name: Name,
  outline: Polygon,
  holes: z.array(Polygon).optional(),
  elevation: Dimension,
  slope: Slope.optional(),
});
export type TerrainPatch = z.infer<typeof TerrainPatch>;

export const Terrain = z.strictObject({
  groundElevation: Dimension,
  bottomElevation: Dimension,
  patches: z.array(TerrainPatch).min(1),
});
export type Terrain = z.infer<typeof Terrain>;

export const Level = z.strictObject({
  id: Id,
  name: Name,
  elevation: Dimension,
  height: PositiveDimension,
  slabThickness: PositiveDimension,
});
export type Level = z.infer<typeof Level>;

export const Entrance = z
  .strictObject({
    id: Id,
    name: Name,
    roomId: Id,
    viaId: Id,
    description: z.string().max(2000).optional(),
  })
  .meta({ id: 'Entrance' });
export type Entrance = z.infer<typeof Entrance>;

export const Apartment = z.strictObject({
  id: Id,
  name: Name,
  levelIds: z.array(Id).min(1),
  description: z.string().max(2000).optional(),
  entrances: z.array(Entrance).optional(),
});
export type Apartment = z.infer<typeof Apartment>;

export const Room = z.strictObject({
  id: Id,
  name: Name,
  levelId: Id,
  apartmentId: Id.optional(),
  outline: Polygon,
  finishes: z
    .strictObject({
      floor: FinishUse.optional(),
      walls: FinishUse.optional(),
      ceiling: FinishUse.optional(),
    })
    .optional(),
});
export type Room = z.infer<typeof Room>;

export const WallKind = z.enum(['exterior', 'interior']);
export type WallKind = z.infer<typeof WallKind>;

export const Wall = z.strictObject({
  id: Id,
  levelId: Id,
  apartmentId: Id.optional(),
  kind: WallKind,
  start: Point,
  end: Point,
  thickness: PositiveDimension,
  height: PositiveDimension,
});
export type Wall = z.infer<typeof Wall>;

export const Opening = z.strictObject({
  id: Id,
  name: Name,
  typeId: TypeId,
  wallId: Id,
  type: OpeningType,
  offset: NonNegativeDimension,
  width: PositiveDimension,
  height: PositiveDimension,
  sill: NonNegativeDimension,
});
export type Opening = z.infer<typeof Opening>;

export const OutdoorAreaKind = z.enum([
  'garden',
  'driveway',
  'patio',
  'path',
  'road',
  'gravel',
  'embankment',
]);
export type OutdoorAreaKind = z.infer<typeof OutdoorAreaKind>;

export const OutdoorArea = z.strictObject({
  id: Id,
  name: Name,
  kind: OutdoorAreaKind,
  ownerApartmentId: Id.optional(),
  outline: Polygon,
  elevation: Dimension,
  slope: Slope.optional(),
  finish: FinishUse.optional(),
});
export type OutdoorArea = z.infer<typeof OutdoorArea>;

export const OutbuildingKind = z.enum(['garage', 'carport', 'shed', 'porch', 'compost']);
export type OutbuildingKind = z.infer<typeof OutbuildingKind>;

export const OutbuildingOpening = z
  .strictObject({
    id: Id,
    name: Name,
    typeId: TypeId,
    type: OpeningType,
    edge: z.number().int().nonnegative(),
    offset: NonNegativeDimension,
    width: PositiveDimension,
    height: PositiveDimension,
    sill: NonNegativeDimension,
  })
  .meta({ id: 'OutbuildingOpening' });
export type OutbuildingOpening = z.infer<typeof OutbuildingOpening>;

export const Outbuilding = z
  .strictObject({
    id: Id,
    name: Name,
    kind: OutbuildingKind,
    footprint: Polygon,
    floorElevation: Dimension,
    height: PositiveDimension,
    wallThickness: PositiveDimension,
    roofThickness: PositiveDimension,
    openEdges: z.array(z.number().int().nonnegative()).optional(),
    openings: z.array(OutbuildingOpening).optional(),
    finish: FinishUse.optional(),
  })
  .meta({ id: 'Outbuilding' });
export type Outbuilding = z.infer<typeof Outbuilding>;

export const Stair = z
  .strictObject({
    id: Id,
    name: Name,
    levelId: Id,
    toLevelId: Id,
    apartmentId: Id.optional(),
    path: z.array(Point).min(2),
    width: PositiveDimension,
    finish: FinishUse.optional(),
    risers: FinishUse.optional(),
    railing: FinishUse.optional(),
  })
  .meta({ id: 'Stair' });
export type Stair = z.infer<typeof Stair>;

export const Ceiling = z
  .strictObject({
    id: Id,
    name: Name,
    levelId: Id,
    apartmentId: Id.optional(),
    outline: Polygon,
    height: PositiveDimension,
  })
  .meta({ id: 'Ceiling' });
export type Ceiling = z.infer<typeof Ceiling>;

export const FenceKind = z.enum(['chain-link', 'privacy', 'trellis', 'gate']);
export type FenceKind = z.infer<typeof FenceKind>;

export const Fence = z
  .strictObject({
    id: Id,
    name: Name,
    kind: FenceKind,
    typeId: TypeId.optional(),
    path: z.array(Point).min(2),
    elevation: Dimension,
    endElevation: Dimension.optional(),
    height: PositiveDimension,
  })
  .meta({ id: 'Fence' });
export type Fence = z.infer<typeof Fence>;

const HomeModelShape = z.strictObject({
  $schema: z.string().optional(),
  schemaVersion: z.literal(HOME_SCHEMA_VERSION),
  id: HomeId,
  name: Name,
  description: z.string().max(2000).optional(),
  building: Building,
  terrain: Terrain,
  levels: z.array(Level).min(1),
  apartments: z.array(Apartment),
  rooms: z.array(Room),
  walls: z.array(Wall),
  openings: z.array(Opening),
  outdoorAreas: z.array(OutdoorArea),
  outbuildings: z.array(Outbuilding).optional(),
  stairs: z.array(Stair).optional(),
  fences: z.array(Fence).optional(),
  ceilings: z.array(Ceiling).optional(),
});

const LENGTH_TOLERANCE_M = 1e-3;
const MIN_SHARE_ALONG_ROOM = 0.25;

export const wallLength = (wall: Pick<Wall, 'start' | 'end'>) =>
  Math.hypot(wall.end.x.value - wall.start.x.value, wall.end.z.value - wall.start.z.value);

export function distanceToOutline(x: number, z: number, outline: Polygon): number {
  return Math.min(
    ...outline.map((a, i) => {
      const b = outline[(i + 1) % outline.length]!;
      const [ax, az, dx, dz] = [a.x.value, a.z.value, b.x.value - a.x.value, b.z.value - a.z.value];
      const length2 = dx * dx + dz * dz;
      const t = length2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / length2)) : 0;
      return Math.hypot(x - ax - t * dx, z - az - t * dz);
    }),
  );
}

export function insideOutline(x: number, z: number, outline: Polygon): boolean {
  let inside = false;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    const [ax, az, bx, bz] = [a.x.value, a.z.value, b.x.value, b.z.value];
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
  });
  return inside;
}

export function outdoorAreaAt(
  model: Pick<HomeModel, 'outdoorAreas'>,
  x: number,
  z: number,
): OutdoorArea | undefined {
  return model.outdoorAreas.find((a) => insideOutline(x, z, a.outline));
}

export function ceilingHeightAt(
  model: Pick<HomeModel, 'levels' | 'ceilings'>,
  levelId: string,
  x: number,
  z: number,
): number | undefined {
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) return undefined;
  return Math.min(
    level.height.value,
    ...(model.ceilings ?? [])
      .filter((c) => c.levelId === levelId && insideOutline(x, z, c.outline))
      .map((c) => c.height.value),
  );
}

const OPENING_SAMPLES = 40;

function openingAlongRoom(
  opening: Pick<Opening, 'offset' | 'width'>,
  wall: Wall,
  room: Room,
): number {
  if (wall.levelId !== room.levelId) return 0;
  const length = wallLength(wall);
  const reach = wall.thickness.value / 2 + LENGTH_TOLERANCE_M;
  let along = 0;
  for (let i = 0; i < OPENING_SAMPLES; i++) {
    const at = opening.offset.value + (opening.width.value * (i + 0.5)) / OPENING_SAMPLES;
    const t = length ? at / length : 0;
    const x = wall.start.x.value + (wall.end.x.value - wall.start.x.value) * t;
    const z = wall.start.z.value + (wall.end.z.value - wall.start.z.value) * t;
    if (distanceToOutline(x, z, room.outline) <= reach) along++;
  }
  return along / OPENING_SAMPLES;
}

export function openingTouchesRoom(
  opening: Pick<Opening, 'offset' | 'width'>,
  wall: Wall,
  room: Room,
): boolean {
  return openingAlongRoom(opening, wall, room) >= MIN_SHARE_ALONG_ROOM;
}

const fmt = (n: number) => `${Math.round(n * 1000) / 1000} m`;

function checkSemantics(model: z.infer<typeof HomeModelShape>, ctx: z.RefinementCtx) {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: 'custom', path, message });

  const seen = new Map<string, string>();
  const claim = (id: string, path: (string | number)[]) => {
    const where = formatPath(path.slice(0, -1));
    const previous = seen.get(id);
    if (previous) issue(path, `Duplicate id "${id}" (already used by ${previous})`);
    else seen.set(id, where || 'the home');
  };
  claim(model.id, ['id']);
  claim(model.building.id, ['building', 'id']);
  model.terrain.patches.forEach((p, i) => claim(p.id, ['terrain', 'patches', i, 'id']));
  const collections = [
    'levels',
    'apartments',
    'rooms',
    'walls',
    'openings',
    'outdoorAreas',
  ] as const;
  for (const key of collections) model[key].forEach((e, i) => claim(e.id, [key, i, 'id']));
  model.apartments.forEach((a, i) =>
    a.entrances?.forEach((e, j) => claim(e.id, ['apartments', i, 'entrances', j, 'id'])),
  );
  model.outbuildings?.forEach((b, i) => {
    claim(b.id, ['outbuildings', i, 'id']);
    b.openings?.forEach((o, j) => claim(o.id, ['outbuildings', i, 'openings', j, 'id']));
  });
  model.stairs?.forEach((s, i) => claim(s.id, ['stairs', i, 'id']));
  model.fences?.forEach((f, i) => claim(f.id, ['fences', i, 'id']));
  model.ceilings?.forEach((c, i) => claim(c.id, ['ceilings', i, 'id']));
  const roof = model.building.roof;
  if (roof?.type === 'gable') {
    roof.windows?.forEach((w, i) => claim(w.id, ['building', 'roof', 'windows', i, 'id']));
    roof.chimneys?.forEach((c, i) => claim(c.id, ['building', 'roof', 'chimneys', i, 'id']));
  }

  const levels = new Set(model.levels.map((l) => l.id));
  const apartments = new Map(model.apartments.map((a) => [a.id, a]));
  const walls = new Map(model.walls.map((w) => [w.id, w]));
  const missing = (kind: string, id: string) => `Unknown ${kind} "${id}"`;

  const checkSlope = (slope: Slope | undefined, elevation: number, path: (string | number)[]) => {
    if (slope && slope.lowElevation.value >= elevation) {
      issue([...path, 'slope', 'lowElevation'], 'A slope must fall: lowElevation below elevation');
    }
  };
  model.terrain.patches.forEach((p, i) => {
    const path = ['terrain', 'patches', i];
    const lowest = Math.min(p.elevation.value, p.slope?.lowElevation.value ?? Infinity);
    if (lowest <= model.terrain.bottomElevation.value) {
      issue([...path, 'elevation'], 'Patch must be above terrain.bottomElevation');
    }
    checkSlope(p.slope, p.elevation.value, path);
  });
  model.outdoorAreas.forEach((a, i) => checkSlope(a.slope, a.elevation.value, ['outdoorAreas', i]));

  model.apartments.forEach((a, i) =>
    a.levelIds.forEach((id, j) => {
      if (!levels.has(id)) issue(['apartments', i, 'levelIds', j], missing('level', id));
    }),
  );

  const rooms = new Map(model.rooms.map((r) => [r.id, r]));
  const openings = new Map(model.openings.map((o) => [o.id, o]));
  const stairs = new Map((model.stairs ?? []).map((s) => [s.id, s]));
  const doorTouches = (door: Opening, room: Room) => {
    const wall = walls.get(door.wallId);
    return wall !== undefined && openingTouchesRoom(door, wall, room);
  };
  const stairTouches = (stair: Stair, room: Room) => {
    const end =
      stair.levelId === room.levelId
        ? stair.path[0]
        : stair.toLevelId === room.levelId
          ? stair.path.at(-1)
          : undefined;
    return end !== undefined && insideOutline(end.x.value, end.z.value, room.outline);
  };
  model.apartments.forEach((a, i) =>
    a.entrances?.forEach((e, j) => {
      const path = ['apartments', i, 'entrances', j];
      const room = rooms.get(e.roomId);
      if (!room) issue([...path, 'roomId'], missing('room', e.roomId));
      else if (room.apartmentId !== a.id) {
        issue([...path, 'roomId'], `Room "${room.id}" is not in apartment "${a.id}"`);
      }
      const door = openings.get(e.viaId);
      const stair = stairs.get(e.viaId);
      if (!door && !stair) issue([...path, 'viaId'], missing('opening or stair', e.viaId));
      else if (door?.type === 'window') {
        issue([...path, 'viaId'], `Entrance "${e.id}" leads through "${door.id}", a window`);
      } else if (room && door && !doorTouches(door, room)) {
        issue([...path, 'viaId'], `Door "${door.id}" is not on a wall of room "${room.id}"`);
      } else if (room && stair && !stairTouches(stair, room)) {
        issue([...path, 'viaId'], `Stair "${stair.id}" does not start or end in room "${room.id}"`);
      }
    }),
  );

  model.rooms.forEach((r, i) => {
    if (!levels.has(r.levelId)) issue(['rooms', i, 'levelId'], missing('level', r.levelId));
    if (r.apartmentId === undefined) return;
    const apartment = apartments.get(r.apartmentId);
    if (!apartment) issue(['rooms', i, 'apartmentId'], missing('apartment', r.apartmentId));
    else if (levels.has(r.levelId) && !apartment.levelIds.includes(r.levelId)) {
      issue(
        ['rooms', i, 'levelId'],
        `Room is on level "${r.levelId}" but apartment "${apartment.id}" is not`,
      );
    }
  });

  model.walls.forEach((w, i) => {
    if (!levels.has(w.levelId)) issue(['walls', i, 'levelId'], missing('level', w.levelId));
    if (w.apartmentId !== undefined && !apartments.has(w.apartmentId)) {
      issue(['walls', i, 'apartmentId'], missing('apartment', w.apartmentId));
    }
    if (wallLength(w) < LENGTH_TOLERANCE_M)
      issue(['walls', i, 'end'], 'Wall start and end are the same point');
  });

  const byWall = new Map<string, { index: number; from: number; to: number }[]>();
  model.openings.forEach((o, i) => {
    const wall = walls.get(o.wallId);
    if (!wall) {
      issue(['openings', i, 'wallId'], missing('wall', o.wallId));
      return;
    }
    const length = wallLength(wall);
    const from = o.offset.value;
    const to = from + o.width.value;
    if (to > length + LENGTH_TOLERANCE_M) {
      issue(
        ['openings', i, 'width'],
        `Opening "${o.id}" spans ${fmt(from)} to ${fmt(to)} but wall "${wall.id}" is only ${fmt(length)} long`,
      );
    }
    const top = o.sill.value + o.height.value;
    if (top > wall.height.value + LENGTH_TOLERANCE_M) {
      issue(
        ['openings', i, 'height'],
        `Opening "${o.id}" reaches ${fmt(top)} but wall "${wall.id}" is only ${fmt(wall.height.value)} high`,
      );
    }
    const list = byWall.get(wall.id) ?? [];
    for (const other of list) {
      if (from < other.to - LENGTH_TOLERANCE_M && other.from < to - LENGTH_TOLERANCE_M) {
        issue(
          ['openings', i, 'offset'],
          `Opening "${o.id}" overlaps opening "${model.openings[other.index]?.id}" on wall "${wall.id}"`,
        );
      }
    }
    list.push({ index: i, from, to });
    byWall.set(wall.id, list);
  });

  model.outdoorAreas.forEach((a, i) => {
    if (a.ownerApartmentId !== undefined && !apartments.has(a.ownerApartmentId)) {
      issue(['outdoorAreas', i, 'ownerApartmentId'], missing('apartment', a.ownerApartmentId));
    }
  });

  model.outbuildings?.forEach((b, i) => {
    b.openEdges?.forEach((edge, j) => {
      if (edge >= b.footprint.length) {
        issue(['outbuildings', i, 'openEdges', j], `Outbuilding "${b.id}" has no edge ${edge}`);
      }
    });
    const byEdge = new Map<number, { from: number; to: number; id: string }[]>();
    b.openings?.forEach((o, j) => {
      const path = ['outbuildings', i, 'openings', j];
      const start = b.footprint[o.edge];
      const end = b.footprint[(o.edge + 1) % b.footprint.length];
      if (!start || !end) {
        issue([...path, 'edge'], `Outbuilding "${b.id}" has no edge ${o.edge}`);
        return;
      }
      if (b.openEdges?.includes(o.edge)) {
        issue([...path, 'edge'], `Opening "${o.id}" is on open edge ${o.edge} of "${b.id}"`);
        return;
      }
      const length = wallLength({ start, end });
      const from = o.offset.value;
      const to = from + o.width.value;
      if (to > length + LENGTH_TOLERANCE_M) {
        issue(
          [...path, 'width'],
          `Opening "${o.id}" spans ${fmt(from)} to ${fmt(to)} but edge ${o.edge} is only ${fmt(length)} long`,
        );
      }
      if (
        o.sill.value + o.height.value >
        b.height.value - b.roofThickness.value + LENGTH_TOLERANCE_M
      ) {
        issue([...path, 'height'], `Opening "${o.id}" reaches into the roof of "${b.id}"`);
      }
      const list = byEdge.get(o.edge) ?? [];
      for (const other of list) {
        if (from < other.to - LENGTH_TOLERANCE_M && other.from < to - LENGTH_TOLERANCE_M) {
          issue([...path, 'offset'], `Opening "${o.id}" overlaps opening "${other.id}"`);
        }
      }
      list.push({ from, to, id: o.id });
      byEdge.set(o.edge, list);
    });
  });

  const elevations = new Map(model.levels.map((l) => [l.id, l.elevation.value]));
  model.stairs?.forEach((s, i) => {
    const path = ['stairs', i];
    const from = elevations.get(s.levelId);
    const to = elevations.get(s.toLevelId);
    if (from === undefined) issue([...path, 'levelId'], missing('level', s.levelId));
    if (to === undefined) issue([...path, 'toLevelId'], missing('level', s.toLevelId));
    else if (from !== undefined && to <= from) {
      issue([...path, 'toLevelId'], `Stair "${s.id}" must lead up to a higher level`);
    }
    if (s.apartmentId !== undefined && !apartments.has(s.apartmentId)) {
      issue([...path, 'apartmentId'], missing('apartment', s.apartmentId));
    }
    const last = s.path.length - 2;
    for (let j = 0; j <= last; j++) {
      const [a, b, c] = [s.path[j]!, s.path[j + 1]!, s.path[j + 2]];
      const landings = (j > 0 ? 1 : 0) + (j < last ? 1 : 0);
      if (wallLength({ start: a, end: b }) < (landings * s.width.value) / 2 + LENGTH_TOLERANCE_M) {
        issue([...path, 'path', j + 1], `Stair "${s.id}" has a flight too short for its landings`);
      }
      if (!c) continue;
      const dot =
        (b.x.value - a.x.value) * (c.x.value - b.x.value) +
        (b.z.value - a.z.value) * (c.z.value - b.z.value);
      if (Math.abs(dot) > LENGTH_TOLERANCE_M) {
        issue([...path, 'path', j + 1], `Stair "${s.id}" must turn at right angles`);
      }
    }
  });

  model.ceilings?.forEach((c, i) => {
    const path = ['ceilings', i];
    const level = model.levels.find((l) => l.id === c.levelId);
    if (!level) issue([...path, 'levelId'], missing('level', c.levelId));
    else if (c.height.value >= level.height.value - LENGTH_TOLERANCE_M) {
      issue(
        [...path, 'height'],
        `Ceiling "${c.id}" at ${fmt(c.height.value)} is not below level "${level.id}" (${fmt(level.height.value)})`,
      );
    }
    if (c.apartmentId !== undefined && !apartments.has(c.apartmentId)) {
      issue([...path, 'apartmentId'], missing('apartment', c.apartmentId));
    }
  });

  model.fences?.forEach((f, i) => {
    for (let j = 0; j + 1 < f.path.length; j++) {
      if (wallLength({ start: f.path[j]!, end: f.path[j + 1]! }) < LENGTH_TOLERANCE_M) {
        issue(['fences', i, 'path', j + 1], `Fence "${f.id}" repeats a point`);
      }
    }
  });

  checkTypesAndNames(model, issue);
  checkFinishes(model, issue);

  if (roof?.type === 'gable' && roof.windows?.length) {
    const xs = model.building.footprint.map((p) => p.x.value);
    const zs = model.building.footprint.map((p) => p.z.value);
    const span = (v: number[]) => Math.max(...v) - Math.min(...v);
    const [along, across] = roof.ridgeAxis === 'x' ? [span(xs), span(zs)] : [span(zs), span(xs)];
    const slopeLength = across / 2 / Math.cos((roof.pitch.value * Math.PI) / 180);
    roof.windows.forEach((w, i) => {
      const path = ['building', 'roof', 'windows', i];
      if (w.offset.value + w.width.value > along + LENGTH_TOLERANCE_M) {
        issue([...path, 'width'], `Roof window "${w.id}" reaches past the end of the roof`);
      }
      if (w.fromEave.value + w.length.value > slopeLength + LENGTH_TOLERANCE_M) {
        issue([...path, 'length'], `Roof window "${w.id}" reaches past the ridge`);
      }
    });
  }
  if (roof?.type === 'gable') checkChimneys(model, roof, issue);
}

function checkChimneys(
  model: z.infer<typeof HomeModelShape>,
  roof: GableRoof,
  issue: (path: (string | number)[], message: string) => void,
) {
  const top = [...model.levels].sort((a, b) => b.elevation.value - a.elevation.value)[0];
  if (!top) return;
  const xs = model.building.footprint.map((p) => p.x.value);
  const zs = model.building.footprint.map((p) => p.z.value);
  const slope = Math.tan((roof.pitch.value * Math.PI) / 180);
  const [across, ridge] = roof.ridgeAxis === 'x' ? [zs, 'z' as const] : [xs, 'x' as const];
  const [lo, hi] = [Math.min(...across), Math.max(...across)];
  const thickness = model.building.roofThickness.value * Math.hypot(1, slope);
  roof.chimneys?.forEach((c, i) => {
    const path = ['building', 'roof', 'chimneys', i];
    const [x, z] = [c.x.value, c.z.value];
    if (x < Math.min(...xs) || x > Math.max(...xs) || z < Math.min(...zs) || z > Math.max(...zs)) {
      issue([...path, 'x'], `Chimney "${c.id}" does not stand on the roof`);
      return;
    }
    const u = ridge === 'z' ? z : x;
    const surface =
      top.elevation.value +
      roof.kneeWallHeight.value +
      ((hi - lo) / 2 - Math.abs(u - (lo + hi) / 2)) * slope +
      thickness;
    if (c.top.value <= surface) {
      issue([...path, 'top'], `Chimney "${c.id}" ends inside the roof`);
    }
    c.flues?.forEach((f, j) => {
      if (f.top.value <= c.top.value) {
        issue([...path, 'flues', j, 'top'], `A flue of chimney "${c.id}" ends inside it`);
      }
    });
  });
}

const surfaceName: Record<FinishSurface, string> = {
  floor: 'a floor',
  wall: 'a wall',
  ceiling: 'a ceiling',
  facade: 'a facade',
  roof: 'a roof',
  ground: 'the ground',
  part: 'a catalogue part',
};

function checkFinishes(
  model: z.infer<typeof HomeModelShape>,
  issue: (path: (string | number)[], message: string) => void,
) {
  const check = (
    use: FinishUse | undefined,
    surface: FinishSurface,
    path: (string | number)[],
    turns = false,
  ) => {
    if (!use) return;
    const finish = finishes.get(use.finish);
    if (!finish) {
      issue([...path, 'finish'], `Unknown finish "${use.finish}"`);
      return;
    }
    if (!finish.surfaces.includes(surface)) {
      const allowed = finish.surfaces.map((s) => surfaceName[s]).join(', ');
      issue(
        [...path, 'finish'],
        `Finish "${finish.id}" is not for ${surfaceName[surface]}` +
          (allowed ? ` (it is for ${allowed})` : ' (only the viewer draws it)'),
      );
    }
    if (use.tint !== undefined && !finish.tintable) {
      issue([...path, 'tint'], `Finish "${finish.id}" cannot be tinted`);
    }
    if ((use.textureImageId === undefined) !== (use.textureMetres === undefined)) {
      issue(
        [...path, use.textureImageId === undefined ? 'textureImageId' : 'textureMetres'],
        TEXTURE_PAIR_MESSAGE,
      );
    }
    if (use.rotation !== undefined && !turns) {
      issue([...path, 'rotation'], 'Only the finish of a room floor can be turned');
    }
  };

  const lowest = [...model.levels].sort((a, b) => a.elevation.value - b.elevation.value)[0];
  model.rooms.forEach((r, i) => {
    if (!r.finishes) return;
    const path = ['rooms', i, 'finishes'];
    if (lowest && r.levelId !== lowest.id) {
      issue(
        path,
        `Room "${r.id}" is on level "${r.levelId}", which is not modelled inside: ` +
          `only rooms of the lowest level ("${lowest.id}") take finishes`,
      );
      return;
    }
    check(r.finishes.floor, 'floor', [...path, 'floor'], true);
    check(r.finishes.walls, 'wall', [...path, 'walls']);
    check(r.finishes.ceiling, 'ceiling', [...path, 'ceiling']);
  });
  check(model.building.finishes?.facade, 'facade', ['building', 'finishes', 'facade']);
  check(model.building.finishes?.roof, 'roof', ['building', 'finishes', 'roof']);
  const roof = model.building.roof;
  if (roof?.type === 'gable') {
    roof.chimneys?.forEach((c, i) =>
      check(c.finish, 'facade', ['building', 'roof', 'chimneys', i, 'finish']),
    );
  }
  model.outdoorAreas.forEach((a, i) => check(a.finish, 'ground', ['outdoorAreas', i, 'finish']));
  model.outbuildings?.forEach((b, i) => check(b.finish, 'facade', ['outbuildings', i, 'finish']));
  model.stairs?.forEach((s, i) => {
    check(s.finish, 'floor', ['stairs', i, 'finish']);
    check(s.risers, 'wall', ['stairs', i, 'risers']);
    check(s.railing, 'part', ['stairs', i, 'railing']);
  });
}

const openingTypePlural: Record<OpeningType, string> = {
  door: 'doors',
  window: 'windows',
  'french-door': 'French doors',
  'garage-door': 'garage doors',
};
const article = (word: string) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);

function checkTypesAndNames(
  model: z.infer<typeof HomeModelShape>,
  issue: (path: (string | number)[], message: string) => void,
) {
  const placementName = { wall: 'a wall', roof: 'a roof', fence: 'a fence line', floor: 'a floor' };
  const typeAt = (
    typeId: string,
    placement: CatalogType['placement'],
    path: (string | number)[],
  ): CatalogType | undefined => {
    const type = catalog.get(typeId);
    if (!type) issue([...path, 'typeId'], `Unknown piece type "${typeId}"`);
    else if (type.placement !== placement) {
      issue(
        [...path, 'typeId'],
        `Type "${typeId}" goes in ${placementName[type.placement]}, not in ${placementName[placement]}`,
      );
    } else return type;
    return undefined;
  };
  const checkOpeningType = (
    o: { id: string; type: OpeningType; typeId: string },
    path: (string | number)[],
  ) => {
    const type = typeAt(o.typeId, 'wall', path);
    if (type?.openingTypes && !type.openingTypes.includes(o.type)) {
      const allowed = type.openingTypes.map((t) => openingTypePlural[t]).join(' and ');
      issue(
        [...path, 'typeId'],
        `Opening "${o.id}" is ${article(o.type.replace('-', ' '))} but type "${o.typeId}" is for ${allowed}`,
      );
    }
  };

  const names = new Map<string, string>();
  const claimName = (name: string, path: (string | number)[]) => {
    const key = name.trim().toLowerCase();
    const previous = names.get(key);
    if (previous)
      issue([...path, 'name'], `Duplicate name "${name}" (already used by ${previous})`);
    else names.set(key, formatPath(path));
  };

  model.openings.forEach((o, i) => {
    checkOpeningType(o, ['openings', i]);
    claimName(o.name, ['openings', i]);
  });
  model.outbuildings?.forEach((b, i) =>
    b.openings?.forEach((o, j) => {
      checkOpeningType(o, ['outbuildings', i, 'openings', j]);
      claimName(o.name, ['outbuildings', i, 'openings', j]);
    }),
  );
  const roof = model.building.roof;
  if (roof?.type === 'gable') {
    roof.windows?.forEach((w, i) => {
      const path = ['building', 'roof', 'windows', i];
      typeAt(w.typeId, 'roof', path);
      claimName(w.name, path);
    });
  }
  model.fences?.forEach((f, i) => {
    const path = ['fences', i];
    if (f.kind !== 'gate') {
      if (f.typeId !== undefined) {
        issue([...path, 'typeId'], `Fence "${f.id}" is a ${f.kind} fence and takes no typeId`);
      }
      return;
    }
    if (f.typeId === undefined) issue([...path, 'typeId'], `Gate "${f.id}" needs a typeId`);
    else typeAt(f.typeId, 'fence', path);
    claimName(f.name, path);
  });
}

export const HomeModel = HomeModelShape.superRefine(checkSemantics).meta({
  id: 'HomeModel',
  title: 'my-home home model',
  description:
    'A building with levels, apartments, rooms, walls, openings, terrain and outdoor areas. ' +
    'Units are metres; Y-up; ground level is y = 0.',
});
export type HomeModel = z.infer<typeof HomeModel>;

export function homeModelJsonSchema() {
  return z.toJSONSchema(HomeModel, { target: 'draft-2020-12', io: 'input' });
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export function formatPath(path: readonly PropertyKey[]): string {
  return path
    .map((part, i) =>
      typeof part === 'number' ? `[${part}]` : `${i === 0 ? '' : '.'}${String(part)}`,
    )
    .join('');
}

export function formatIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({ path: formatPath(issue.path), message: issue.message }));
}

export function describeIssues(issues: ValidationIssue[]): string {
  return issues.map((i) => `- ${i.path || '(root)'}: ${i.message}`).join('\n');
}
