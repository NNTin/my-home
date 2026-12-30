import type {
  FinishUse,
  HomeModel,
  LevelId,
  Outbuilding,
  OutbuildingKind,
  OutdoorArea,
  OutdoorAreaKind,
  Room,
  Stair,
} from './home-model';
import { customTextureOf, type CustomTexture } from '../finishes/custom-texture';
import { finishes } from '../finishes/library';

export interface ResolvedFinish {
  finish: string;
  tint: string;
  rotation: 0 | 90;
  texture?: CustomTexture;
}

interface Fallback {
  finish: string;
  tint?: string;
}

export const DEFAULT_FINISHES = {
  floor: 'floor.neutral',
  walls: 'paint.plain',
  ceiling: 'paint.plain',
  facade: 'render.facade',
  roof: 'roof.clay-tile',
  stair: 'tile.oak-look',
  stairRisers: 'paint.plain',
  stairRailing: 'wood.veneer',
  stairBalusters: 'metal.brushed',
  terrain: 'soil.plain',
  cut: 'cut.dark',
  shell: 'shell.neutral',
} as const;

export const OUTDOOR_AREA_FINISHES: Record<OutdoorAreaKind, string> = {
  garden: 'grass.lawn',
  patio: 'paving.concrete-slab',
  path: 'paving.concrete-slab',
  driveway: 'paving.concrete-slab',
  road: 'asphalt.plain',
  gravel: 'gravel.fine',
  embankment: 'concrete.screed',
};

const OUTBUILDING_FINISHES: Record<OutbuildingKind, Fallback> = {
  garage: { finish: 'render.facade', tint: '#e4e0d6' },
  carport: { finish: 'render.facade', tint: '#e4e0d6' },
  porch: { finish: 'render.facade', tint: '#e4e0d6' },
  shed: { finish: 'paint.plain', tint: '#9a7b56' },
  compost: { finish: 'paint.plain', tint: '#3c4038' },
};

const OUTBUILDING_ROOF: Fallback = { finish: 'paint.plain', tint: '#a6a29b' };

const tintOf = (finish: string) => finishes.get(finish)?.tint ?? '#ffffff';

export function resolveFinish(use: FinishUse | undefined, fallback: Fallback): ResolvedFinish {
  if (use && finishes.get(use.finish)) {
    const texture = customTextureOf(use);
    return {
      finish: use.finish,
      tint: use.tint ?? tintOf(use.finish),
      rotation: use.rotation ?? 0,
      ...(texture && { texture }),
    };
  }
  return {
    finish: fallback.finish,
    tint: fallback.tint ?? tintOf(fallback.finish),
    rotation: 0,
  };
}

const plain = (finish: string): ResolvedFinish => resolveFinish(undefined, { finish });

export function interiorLevelId(model: Pick<HomeModel, 'levels'>): LevelId | undefined {
  return model.levels.reduce<HomeModel['levels'][number] | undefined>(
    (lowest, l) => (!lowest || l.elevation.value < lowest.elevation.value ? l : lowest),
    undefined,
  )?.id;
}

export function modelledInside(
  model: Pick<HomeModel, 'levels' | 'apartments'>,
  room: Pick<Room, 'levelId' | 'apartmentId' | 'finishes'>,
): boolean {
  if (room.levelId === interiorLevelId(model)) return true;
  if (room.apartmentId === undefined && room.finishes !== undefined) return true;
  return model.apartments.some((a) => a.id === room.apartmentId && a.kind === 'digital');
}

export interface RoomFinishes {
  floor: ResolvedFinish;
  walls: ResolvedFinish;
  ceiling: ResolvedFinish;
}

export const SHELL_FINISHES: RoomFinishes = {
  floor: plain(DEFAULT_FINISHES.shell),
  walls: plain(DEFAULT_FINISHES.shell),
  ceiling: plain(DEFAULT_FINISHES.shell),
};

export function roomFinishes(
  model: Pick<HomeModel, 'levels' | 'apartments'>,
  room: Pick<Room, 'levelId' | 'apartmentId' | 'finishes'>,
): RoomFinishes {
  if (!modelledInside(model, room)) return SHELL_FINISHES;
  return {
    floor: resolveFinish(room.finishes?.floor, { finish: DEFAULT_FINISHES.floor }),
    walls: resolveFinish(room.finishes?.walls, { finish: DEFAULT_FINISHES.walls }),
    ceiling: resolveFinish(room.finishes?.ceiling, { finish: DEFAULT_FINISHES.ceiling }),
  };
}

export interface ResolvedWallFace {
  wallId: string;
  from: number;
  to: number;
  finish: ResolvedFinish;
  above?: { height: number; finish: ResolvedFinish };
}

export function roomWallFaces(
  model: Pick<HomeModel, 'levels' | 'apartments'>,
  room: Pick<Room, 'levelId' | 'apartmentId' | 'finishes'>,
): ResolvedWallFace[] {
  if (!modelledInside(model, room)) return [];
  const walls = { finish: DEFAULT_FINISHES.walls };
  return (room.finishes?.faces ?? []).map((face) => ({
    wallId: face.wallId,
    from: face.from?.value ?? 0,
    to: face.to?.value ?? Infinity,
    finish: resolveFinish(face.finish, walls),
    ...(face.upTo && {
      above: {
        height: face.upTo.value,
        finish: resolveFinish(face.above ?? room.finishes?.walls, walls),
      },
    }),
  }));
}

export function roomFinishUses(room: Pick<Room, 'finishes'>): FinishUse[] {
  const { floor, walls, ceiling, faces = [] } = room.finishes ?? {};
  return [floor, walls, ceiling, ...faces.flatMap((f) => [f.finish, f.above])].filter(
    (use) => use !== undefined,
  );
}

export function buildingFinishes(building: Pick<HomeModel['building'], 'finishes'>) {
  return {
    facade: resolveFinish(building.finishes?.facade, { finish: DEFAULT_FINISHES.facade }),
    roof: resolveFinish(building.finishes?.roof, { finish: DEFAULT_FINISHES.roof }),
  };
}

export const outdoorAreaFinish = (area: Pick<OutdoorArea, 'kind' | 'finish'>): ResolvedFinish =>
  resolveFinish(area.finish, { finish: OUTDOOR_AREA_FINISHES[area.kind] });

export const outbuildingFinishes = (b: Pick<Outbuilding, 'kind' | 'finish'>) => ({
  walls: resolveFinish(b.finish, OUTBUILDING_FINISHES[b.kind]),
  roof: resolveFinish(undefined, OUTBUILDING_ROOF),
});

export interface StairFinishes {
  treads: ResolvedFinish;
  risers: ResolvedFinish;
  railing: ResolvedFinish;
  balusters: ResolvedFinish;
}

export const stairFinishes = (
  stair: Pick<Stair, 'finish' | 'risers' | 'railing'>,
): StairFinishes => ({
  treads: resolveFinish(stair.finish, { finish: DEFAULT_FINISHES.stair }),
  risers: resolveFinish(stair.risers, { finish: DEFAULT_FINISHES.stairRisers }),
  railing: resolveFinish(stair.railing, { finish: DEFAULT_FINISHES.stairRailing }),
  balusters: plain(DEFAULT_FINISHES.stairBalusters),
});

export const TERRAIN_FINISH = plain(DEFAULT_FINISHES.terrain);
export const CUT_FINISH = plain(DEFAULT_FINISHES.cut);

export function withoutFinishes(model: HomeModel): HomeModel {
  const bare = structuredClone(model);
  delete bare.building.finishes;
  if (bare.building.roof?.type === 'gable') {
    for (const chimney of bare.building.roof.chimneys ?? []) delete chimney.finish;
  }
  for (const room of bare.rooms) delete room.finishes;
  for (const area of bare.outdoorAreas) delete area.finish;
  for (const outbuilding of bare.outbuildings ?? []) delete outbuilding.finish;
  for (const stair of bare.stairs ?? []) {
    delete stair.finish;
    delete stair.risers;
    delete stair.railing;
  }
  for (const pillar of bare.pillars ?? []) delete pillar.finish;
  return bare;
}
