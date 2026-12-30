import { z } from 'zod';
import { TypeId } from '../catalog/ids';
import { OpeningType } from '../catalog/opening-type';
import { ParamValues } from '../catalog/params';
import { TEXTURE_IMAGE_ID_KEY, TEXTURE_METRES_KEY } from '../finishes/custom-texture';
import { interiorLevelId } from '../model/finish-defaults';
import {
  type Dimension,
  HOME_SCHEMA_VERSION,
  HomeId,
  type HomeModel,
  Id,
  LevelId,
  OpeningId,
  type Point,
  RoomId,
  WallId,
  WallKind,
} from '../model/home-model';
import { pointInPolygon } from '../model/plan-maths';
import { PlacementMounting, type Placement } from '../model/userdata';
import { faceOf, faceUse, finishOf, finishUse, ViewerFinish, ViewerWallFace } from './finish';
import { modelPillars, ViewerPillar, viewerPillars } from './pillars';

export * from './finish';

export const VIEWER_CONTRACT = 1;

export const ViewerContract = z.looseObject({ contract: z.number().int() });

const Name = z.string().min(1).max(200);
const Metres = z.number();
const ViewerPoint = z.strictObject({ x: Metres, z: Metres });
const Outline = z.array(ViewerPoint).min(3);

export const ViewerHome = z.strictObject({
  id: HomeId,
  name: Name,
  building: z.strictObject({
    id: Id,
    name: Name,
    footprint: Outline,
    facade: ViewerFinish.optional(),
  }),
  level: z.strictObject({
    id: LevelId,
    name: Name,
    elevation: Metres,
    height: Metres.positive(),
    slabThickness: Metres.positive(),
  }),
  stairLevels: z.array(z.strictObject({ id: LevelId, elevation: Metres })),
  apartments: z.array(z.strictObject({ id: Id, name: Name })),
  rooms: z.array(
    z.strictObject({
      id: RoomId,
      name: Name,
      apartmentId: Id.optional(),
      outline: Outline,
      finishes: z
        .strictObject({
          floor: ViewerFinish.optional(),
          walls: ViewerFinish.optional(),
          ceiling: ViewerFinish.optional(),
          faces: z.array(ViewerWallFace).optional(),
        })
        .optional(),
    }),
  ),
  walls: z.array(
    z.strictObject({
      id: WallId,
      apartmentId: Id.optional(),
      kind: WallKind,
      start: ViewerPoint,
      end: ViewerPoint,
      thickness: Metres.positive(),
      height: Metres.positive(),
    }),
  ),
  openings: z.array(
    z.strictObject({
      id: OpeningId,
      name: Name,
      typeId: TypeId,
      wallId: WallId,
      type: OpeningType,
      offset: Metres.nonnegative(),
      width: Metres.positive(),
      height: Metres.positive(),
      sill: Metres.nonnegative(),
    }),
  ),
  ceilings: z.array(
    z.strictObject({
      id: Id,
      name: Name,
      apartmentId: Id.optional(),
      outline: Outline,
      height: Metres.positive(),
    }),
  ),
  pillars: z.array(ViewerPillar),
  stairs: z.array(
    z.strictObject({
      id: Id,
      name: Name,
      toLevelId: LevelId,
      apartmentId: Id.optional(),
      path: z.array(ViewerPoint).min(2),
      width: Metres.positive(),
      riserCount: z.number().int().positive().optional(),
      finish: ViewerFinish.optional(),
      risers: ViewerFinish.optional(),
      railing: ViewerFinish.optional(),
    }),
  ),
});
export type ViewerHome = z.infer<typeof ViewerHome>;

export const ViewerPlacement = z.strictObject({
  id: Id,
  typeId: TypeId,
  name: z.string(),
  roomId: RoomId.nullable(),
  position: ViewerPoint,
  rotationY: z.number(),
  mounting: PlacementMounting,
  elevation: Metres.nonnegative(),
  params: ParamValues,
});
export type ViewerPlacement = z.infer<typeof ViewerPlacement>;

export const ViewerOpeningOverride = z.strictObject({ useId: Id, params: ParamValues });
export type ViewerOpeningOverride = z.infer<typeof ViewerOpeningOverride>;

export const ViewerScene = z.strictObject({
  contract: z.literal(VIEWER_CONTRACT),
  home: ViewerHome,
  placements: z.array(ViewerPlacement),
  openingOverrides: z.array(ViewerOpeningOverride),
});
export type ViewerScene = z.infer<typeof ViewerScene>;

const some = <K extends string, V>(key: K, value: V | undefined) =>
  (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };

const pointOf = (p: Point) => ({ x: p.x.value, z: p.z.value });

function paramsOf(params: ParamValues): ParamValues {
  const kept: ParamValues = {};
  for (const [key, value] of Object.entries(params)) {
    if (key !== TEXTURE_IMAGE_ID_KEY && key !== TEXTURE_METRES_KEY) kept[key] = value;
  }
  return kept;
}

export function viewerHome(model: HomeModel): ViewerHome {
  const levelId = interiorLevelId(model);
  const level = model.levels.find((l) => l.id === levelId);
  if (!level) throw new Error('The home has no level');
  const walls = model.walls.filter((w) => w.levelId === level.id);
  const wallIds = new Set(walls.map((w) => w.id));
  const stairs = (model.stairs ?? []).filter((s) => s.levelId === level.id);
  const stairLevelIds = new Set(stairs.map((s) => s.toLevelId));
  return {
    id: model.id,
    name: model.name,
    building: {
      id: model.building.id,
      name: model.building.name,
      footprint: model.building.footprint.map(pointOf),
      ...some('facade', finishOf(model.building.finishes?.facade)),
    },
    level: {
      id: level.id,
      name: level.name,
      elevation: level.elevation.value,
      height: level.height.value,
      slabThickness: level.slabThickness.value,
    },
    stairLevels: model.levels
      .filter((l) => stairLevelIds.has(l.id))
      .map((l) => ({ id: l.id, elevation: l.elevation.value })),
    apartments: model.apartments
      .filter((a) => a.levelIds.includes(level.id))
      .map((a) => ({ id: a.id, name: a.name })),
    rooms: model.rooms
      .filter((r) => r.levelId === level.id)
      .map((r) => {
        const finishes = {
          ...some('floor', finishOf(r.finishes?.floor)),
          ...some('walls', finishOf(r.finishes?.walls)),
          ...some('ceiling', finishOf(r.finishes?.ceiling)),
          ...some('faces', r.finishes?.faces?.map(faceOf)),
        };
        return {
          id: r.id,
          name: r.name,
          ...some('apartmentId', r.apartmentId),
          outline: r.outline.map(pointOf),
          ...(Object.keys(finishes).length > 0 && { finishes }),
        };
      }),
    walls: walls.map((w) => ({
      id: w.id,
      ...some('apartmentId', w.apartmentId),
      kind: w.kind,
      start: pointOf(w.start),
      end: pointOf(w.end),
      thickness: w.thickness.value,
      height: w.height.value,
    })),
    openings: model.openings
      .filter((o) => wallIds.has(o.wallId))
      .map((o) => ({
        id: o.id,
        name: o.name,
        typeId: o.typeId,
        wallId: o.wallId,
        type: o.type,
        offset: o.offset.value,
        width: o.width.value,
        height: o.height.value,
        sill: o.sill.value,
      })),
    ceilings: (model.ceilings ?? [])
      .filter((c) => c.levelId === level.id)
      .map((c) => ({
        id: c.id,
        name: c.name,
        ...some('apartmentId', c.apartmentId),
        outline: c.outline.map(pointOf),
        height: c.height.value,
      })),
    pillars: viewerPillars(model.pillars, level.id),
    stairs: stairs.map((s) => ({
      id: s.id,
      name: s.name,
      toLevelId: s.toLevelId,
      ...some('apartmentId', s.apartmentId),
      path: s.path.map(pointOf),
      width: s.width.value,
      ...some('riserCount', s.riserCount?.value),
      ...some('finish', finishOf(s.finish)),
      ...some('risers', finishOf(s.risers)),
      ...some('railing', finishOf(s.railing)),
    })),
  };
}

export interface ViewerSources {
  model: HomeModel;
  placements: readonly Pick<
    Placement,
    | 'id'
    | 'typeId'
    | 'name'
    | 'levelId'
    | 'roomId'
    | 'position'
    | 'rotationY'
    | 'mounting'
    | 'elevation'
    | 'params'
  >[];
  openingParams: ReadonlyMap<string, ParamValues>;
}

export function viewerScene({ model, placements, openingParams }: ViewerSources): ViewerScene {
  const home = viewerHome(model);
  const footprint = home.building.footprint.map((p): [number, number] => [p.x, p.z]);
  return {
    contract: VIEWER_CONTRACT,
    home,
    placements: placements
      .filter(
        (p) =>
          p.levelId === home.level.id && pointInPolygon([p.position.x, p.position.z], footprint),
      )
      .map((p) => ({
        id: p.id,
        typeId: p.typeId,
        name: p.name,
        roomId: p.roomId,
        position: { x: p.position.x, z: p.position.z },
        rotationY: p.rotationY,
        mounting: p.mounting,
        elevation: p.elevation,
        params: paramsOf(p.params),
      })),
    openingOverrides: home.openings.flatMap((o) => {
      const params = openingParams.get(o.id);
      return params ? [{ useId: o.id, params: paramsOf(params) }] : [];
    }),
  };
}

const TRANSPORTED = 'mock';

const dimension = (value: number): Dimension => ({ value, source: TRANSPORTED });
const modelPoint = (p: { x: number; z: number }): Point => ({
  x: dimension(p.x),
  z: dimension(p.z),
});

export function viewerModel(home: ViewerHome): HomeModel {
  const { level } = home;
  const height = dimension(level.height);
  const slabThickness = dimension(level.slabThickness);
  const facade = finishUse(TRANSPORTED, home.building.facade);
  return {
    schemaVersion: HOME_SCHEMA_VERSION,
    id: home.id,
    name: home.name,
    building: {
      id: home.building.id,
      name: home.building.name,
      footprint: home.building.footprint.map(modelPoint),
      roofThickness: slabThickness,
      ...(facade && { finishes: { facade } }),
    },
    terrain: {
      groundElevation: dimension(level.elevation),
      bottomElevation: dimension(level.elevation - level.slabThickness),
      patches: [],
    },
    levels: [
      {
        id: level.id,
        name: level.name,
        elevation: dimension(level.elevation),
        height,
        slabThickness,
      },
      ...home.stairLevels.map((l) => ({
        id: l.id,
        name: l.id,
        elevation: dimension(l.elevation),
        height,
        slabThickness,
      })),
    ],
    apartments: home.apartments.map((a) => ({ id: a.id, name: a.name, levelIds: [level.id] })),
    rooms: home.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      levelId: level.id,
      ...some('apartmentId', r.apartmentId),
      outline: r.outline.map(modelPoint),
      ...(r.finishes && {
        finishes: {
          ...some('floor', finishUse(TRANSPORTED, r.finishes.floor)),
          ...some('walls', finishUse(TRANSPORTED, r.finishes.walls)),
          ...some('ceiling', finishUse(TRANSPORTED, r.finishes.ceiling)),
          ...some(
            'faces',
            r.finishes.faces?.map((f) => faceUse(TRANSPORTED, f)),
          ),
        },
      }),
    })),
    walls: home.walls.map((w) => ({
      id: w.id,
      levelId: level.id,
      ...some('apartmentId', w.apartmentId),
      kind: w.kind,
      start: modelPoint(w.start),
      end: modelPoint(w.end),
      thickness: dimension(w.thickness),
      height: dimension(w.height),
    })),
    openings: home.openings.map((o) => ({
      id: o.id,
      name: o.name,
      typeId: o.typeId,
      wallId: o.wallId,
      type: o.type,
      offset: dimension(o.offset),
      width: dimension(o.width),
      height: dimension(o.height),
      sill: dimension(o.sill),
    })),
    outdoorAreas: [],
    ceilings: home.ceilings.map((c) => ({
      id: c.id,
      name: c.name,
      levelId: level.id,
      ...some('apartmentId', c.apartmentId),
      outline: c.outline.map(modelPoint),
      height: dimension(c.height),
    })),
    pillars: modelPillars(home.pillars, level.id, TRANSPORTED),
    stairs: home.stairs.map((s) => ({
      id: s.id,
      name: s.name,
      levelId: level.id,
      toLevelId: s.toLevelId,
      ...some('apartmentId', s.apartmentId),
      path: s.path.map(modelPoint),
      width: dimension(s.width),
      ...some('riserCount', s.riserCount === undefined ? undefined : dimension(s.riserCount)),
      ...some('finish', finishUse(TRANSPORTED, s.finish)),
      ...some('risers', finishUse(TRANSPORTED, s.risers)),
      ...some('railing', finishUse(TRANSPORTED, s.railing)),
    })),
  };
}
