import {
  add,
  allowedArea,
  ceilingHeightAt,
  CEILING_HANG,
  createGeometryCheck,
  defaultElevation,
  formatCm,
  geometryErrors,
  heightFitIssues,
  isInside,
  length,
  MAX_ELEVATION,
  mountingIssue,
  mountingOf,
  mountingsFor,
  normalizeAngle,
  planRoomAt,
  rectangle,
  rotate,
  sub,
  transform,
  wallBehind,
  WALL_MOUNT_REACH,
  type CheckedPiece,
  type Collision,
  type FloorPlan,
  type GeometryCheck,
  type GeometryIssue,
  type HomeModel,
  type ParamSpec,
  type PlacementMounting,
  type Vec2,
} from '@my-home/shared';
import { elevationOfItem, mountingOfItem, withMounting, type EditorItem } from './item';
import { UNKNOWN_SIZE, type FurnitureRegistry, type ResolvedFurniture } from '../catalog/furniture';
import { constrainMove, placementPosition } from './placement';
import {
  snapAngle,
  snapToGrid,
  snapToWalls,
  DEFAULT_GRID_STEP,
  WALL_SNAP_ANGLE,
  WALL_SNAP_DISTANCE,
  type SnapResult,
} from './snapping';

export interface EditorSettings {
  grid: boolean;
  gridStep: number;
  wallSnap: boolean;
  rotationStep: number;
}

export const defaultSettings: EditorSettings = {
  grid: true,
  gridStep: DEFAULT_GRID_STEP,
  wallSnap: true,
  rotationStep: Math.PI / 2,
};

export interface EditorContext {
  furniture: FurnitureRegistry;
  plans: Map<string, FloorPlan>;
  settings: EditorSettings;
  model: Pick<HomeModel, 'levels' | 'ceilings' | 'walls' | 'rooms'>;
  check: GeometryCheck;
}

export type Operation = { ok: true; item: EditorItem } | { ok: false; reason: string };

const done = (item: EditorItem): Operation => ({ ok: true, item });
const refused = (reason: string): Operation => ({ ok: false, reason });

export function createContext(
  model: HomeModel,
  furniture: FurnitureRegistry,
  settings: EditorSettings = defaultSettings,
): EditorContext {
  const check = createGeometryCheck(model);
  const plans = new Map<string, FloorPlan>();
  for (const level of model.levels) plans.set(level.id, check.plan(level.id)!);
  return { furniture, plans, settings, model, check };
}

export { UNKNOWN_SIZE };

export const typeOf = (ctx: EditorContext, item: EditorItem): ResolvedFurniture | undefined =>
  ctx.furniture.resolve(item.typeId, item.params);

export const localFootprint = (ctx: EditorContext, item: EditorItem): Vec2[] =>
  typeOf(ctx, item)?.footprint ?? rectangle(UNKNOWN_SIZE.width, UNKNOWN_SIZE.depth);

export const positionOf = (item: EditorItem): Vec2 => [item.position.x, item.position.z];

export const worldFootprint = (ctx: EditorContext, item: EditorItem, at = positionOf(item)) =>
  transform(localFootprint(ctx, item), at, item.rotationY);

export const worldFootprints = (ctx: EditorContext, item: EditorItem): Vec2[][] =>
  (typeOf(ctx, item)?.footprints ?? [rectangle(UNKNOWN_SIZE.width, UNKNOWN_SIZE.depth)]).map(
    (part) => transform(part, positionOf(item), item.rotationY),
  );

const DEGREES = 180 / Math.PI;

export interface LoosePose {
  center: Vec2;
  rotationY: number;
}

export function loosePose(ctx: EditorContext, item: EditorItem): LoosePose | undefined {
  const type = typeOf(ctx, item);
  const spec = type?.loose;
  if (!type || !spec) return undefined;
  const local: Vec2 = [Number(type.values[spec.x]), Number(type.values[spec.z])];
  return {
    center: add(positionOf(item), rotate(local, item.rotationY)),
    rotationY: normalizeAngle(item.rotationY + Number(type.values[spec.turn]) / DEGREES),
  };
}

const withinSpec = (spec: ParamSpec | undefined, value: number) =>
  spec && 'min' in spec ? Math.min(spec.max, Math.max(spec.min, value)) : value;

const ceilingAt = (ctx: EditorContext, item: EditorItem, [x, z] = positionOf(item)) =>
  ceilingHeightAt(ctx.model, item.levelId, x, z);

export function heightRange(
  ctx: EditorContext,
  item: EditorItem,
  at = positionOf(item),
): { bottom: number; top: number } {
  if (mountingOfItem(item) === 'ceiling') {
    const ceiling = ceilingAt(ctx, item, at) ?? 0;
    return { bottom: ceiling - CEILING_HANG, top: ceiling };
  }
  const bottom = elevationOfItem(item);
  return { bottom, top: bottom + (typeOf(ctx, item)?.size ?? UNKNOWN_SIZE).height };
}

export const mountHeightOf = (ctx: EditorContext, item: EditorItem): number =>
  mountingOfItem(item) === 'ceiling' ? (ceilingAt(ctx, item) ?? 0) : elevationOfItem(item);

const others = (items: EditorItem[], id: string) => items.filter((i) => i.id !== id);

const toPiece = (item: EditorItem): CheckedPiece => ({
  id: item.id,
  typeId: item.typeId,
  levelId: item.levelId,
  position: item.position,
  rotationY: item.rotationY,
  mounting: item.mounting,
  elevation: item.elevation,
  params: item.params,
});

const errorsAmong = (ctx: EditorContext, pieces: CheckedPiece[]): GeometryIssue[] =>
  geometryErrors(ctx.check.issues(pieces));

export const errorsIn = (ctx: EditorContext, items: EditorItem[]): GeometryIssue[] =>
  errorsAmong(ctx, items.map(toPiece));

export const errorKeys = (issue: GeometryIssue) =>
  (issue.hits.length > 0 ? issue.hits : ['']).map((hit) => `${issue.pieceId}:${issue.rule}:${hit}`);

type Judge = (next: EditorItem) => Operation;

function judge(ctx: EditorContext, items: EditorItem[], id: string, before?: EditorItem): Judge {
  const rest = others(items, id).map(toPiece);
  let had: Set<string> | undefined;
  return (next) => {
    const errors = errorsAmong(ctx, [...rest, toPiece(next)]);
    if (errors.length === 0) return done(next);
    had ??= new Set(
      errorsAmong(ctx, before ? [...rest, toPiece(before)] : rest).flatMap(errorKeys),
    );
    const known = had;
    const added = errors.filter((issue) => errorKeys(issue).some((key) => !known.has(key)));
    const first = added.find((issue) => issue.pieceId === next.id) ?? added[0];
    return first ? refused(first.message) : done(next);
  };
}

const settle = (ctx: EditorContext, items: EditorItem[], next: EditorItem, before?: EditorItem) =>
  judge(ctx, items, next.id, before)(next);

function rested(ctx: EditorContext, items: EditorItem[], item: EditorItem): EditorItem {
  const type = typeOf(ctx, item);
  if (!type || mountingOfItem(item) !== 'floor') return item;
  if (elevationOfItem(item) === 0 && (type.type.elevation ?? 0) === 0) return item;
  const ceiling = ceilingAt(ctx, item) ?? Infinity;
  const tops = ctx.check
    .restingHeights(others(items, item.id).map(toPiece), toPiece(item))
    .filter((top) => top + type.size.height <= ceiling + 1e-6);
  return withMounting(item, 'floor', tops.length > 0 ? Math.max(...tops) : 0);
}

function tooHigh(ctx: EditorContext, item: EditorItem, [x, z] = positionOf(item)): boolean {
  const type = typeOf(ctx, item);
  if (!type) return false;
  const at = { levelId: item.levelId, x, z };
  const mounting = mountingOfItem(item);
  return (
    heightFitIssues(ctx.model, type.type, type.values, at, mounting, elevationOfItem(item)).length >
    0
  );
}

function hangOnWall(
  ctx: EditorContext,
  plan: FloorPlan,
  item: EditorItem,
  p: Vec2,
  rotationY = item.rotationY,
): { position: Vec2; rotationY: number } | undefined {
  const snap = (angle: number) =>
    snapToWalls({
      position: p,
      rotationY,
      footprint: localFootprint(ctx, item),
      rule: 'back',
      walls: plan.walls,
      distance: WALL_MOUNT_REACH,
      cornerDistance: WALL_SNAP_DISTANCE,
      angle,
    });
  const any = snap(Math.PI);
  if (any.wallIds.length === 0) return undefined;
  const keep = snap(WALL_SNAP_ANGLE);
  const moved = (s: SnapResult) => length(sub(s.position, p));
  return keep.wallIds.length > 0 && moved(keep) <= moved(any) + WALL_KEEP_MARGIN ? keep : any;
}

const WALL_KEEP_MARGIN = 0.15;

const withPosition = (
  ctx: EditorContext,
  item: EditorItem,
  [x, z]: Vec2,
  rotationY = item.rotationY,
): EditorItem => {
  const plan = ctx.plans.get(item.levelId);
  const room = plan && planRoomAt(plan, [x, z]);
  const rest = { ...item };
  delete rest.roomId;
  return {
    ...rest,
    ...(room && { roomId: room.id }),
    position: { x, z },
    rotationY: normalizeAngle(rotationY),
  };
};

export interface ItemIssues {
  unknownType: boolean;
  missingLevel: boolean;
  missingRoom: boolean;
  offWall: boolean;
  aboveCeiling: boolean;
}

export function issuesOf(ctx: EditorContext, item: EditorItem): ItemIssues {
  const plan = ctx.plans.get(item.levelId);
  return {
    unknownType: !typeOf(ctx, item),
    missingLevel: !plan,
    missingRoom:
      item.roomId !== undefined && (!plan || !plan.rooms.some((r) => r.id === item.roomId)),
    offWall: !!plan && isOffWall(ctx, item),
    aboveCeiling: !!plan && tooHigh(ctx, item),
  };
}

function isOffWall(ctx: EditorContext, item: EditorItem): boolean {
  const type = typeOf(ctx, item);
  if (!type || mountingOfItem(item) !== 'wall') return false;
  const at = { levelId: item.levelId, ...item.position, rotationY: item.rotationY };
  return !wallBehind(ctx.model, at, type.size.depth);
}

export const hasIssues = (i: ItemIssues) =>
  i.unknownType || i.missingLevel || i.missingRoom || i.offWall || i.aboveCeiling;

export function collisions(ctx: EditorContext, items: EditorItem[]): Map<string, Collision> {
  const result = new Map<string, Collision>();
  for (const issue of ctx.check.issues(items.map(toPiece))) {
    if (issue.rule !== 'overlap' && issue.rule !== 'wall') continue;
    const entry = result.get(issue.pieceId) ?? { itemIds: [], wallIds: [] };
    (issue.rule === 'wall' ? entry.wallIds : entry.itemIds).push(...issue.hits);
    result.set(issue.pieceId, entry);
  }
  return result;
}

const isOutdoor = (ctx: EditorContext, item: EditorItem) => typeOf(ctx, item)?.outdoor ?? false;

function settled(
  ctx: EditorContext,
  plan: FloorPlan,
  item: EditorItem,
  p: Vec2,
  items: EditorItem[],
  fits: Judge,
  rotationY = item.rotationY,
): EditorItem | undefined {
  if (
    !isInside(
      allowedArea(plan, p, isOutdoor(ctx, item)),
      transform(localFootprint(ctx, item), p, rotationY),
    )
  ) {
    return undefined;
  }
  const moved = rested(ctx, items, withPosition(ctx, item, p, rotationY));
  return fits(moved).ok ? moved : undefined;
}

const nameOfType = (ctx: EditorContext, item: EditorItem) =>
  typeOf(ctx, item)?.name.toLowerCase() ?? 'piece';

const noLevel = (levelId: string) => refused(`Level "${levelId}" is not in the home`);

function freeSpot(
  ctx: EditorContext,
  plan: FloorPlan,
  item: EditorItem,
  roomId: string | undefined,
  items: EditorItem[],
  before?: EditorItem,
): Operation {
  const room = plan.rooms.find((r) => r.id === roomId)?.name ?? plan.levelName;
  const onWall = mountingOfItem(item) === 'wall';
  const fits = judge(ctx, items, item.id, before);
  const at = (p: Vec2): EditorItem | undefined => {
    if (!onWall) return settled(ctx, plan, item, p, items, fits);
    const hung = hangOnWall(ctx, plan, item, p, 0);
    return hung && settled(ctx, plan, item, hung.position, items, fits, hung.rotationY);
  };
  const snap = (p: Vec2) =>
    !onWall && ctx.settings.grid ? snapToGrid(p, ctx.settings.gridStep) : p;
  let found: EditorItem | undefined;
  placementPosition(plan, roomId, (p) => (found = at(snap(p))) !== undefined);
  return found
    ? done(found)
    : refused(
        onWall
          ? `No free place on a wall of ${room} for a ${nameOfType(ctx, item)}`
          : `No free place in ${room} for a ${nameOfType(ctx, item)}`,
      );
}

export function createItem(
  ctx: EditorContext,
  items: EditorItem[],
  {
    id,
    typeId,
    levelId,
    roomId,
    params = {},
  }: {
    id: string;
    typeId: string;
    levelId: string;
    roomId?: string;
    params?: EditorItem['params'];
  },
): Operation {
  const plan = ctx.plans.get(levelId);
  const type = ctx.furniture.get(typeId)?.type;
  if (!type) return refused(`Type "${typeId}" is not a piece of furniture in the catalogue`);
  if (!plan) return noLevel(levelId);
  const mounting = mountingsFor(type)[0]!;
  const draft = withMounting(
    { id, typeId, levelId, position: { x: 0, z: 0 }, rotationY: 0, params, name: '' },
    mounting,
    defaultElevation(type, mounting),
  );
  return freeSpot(ctx, plan, draft, roomId, items);
}

export function moveItem(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  target: Vec2,
): Operation {
  const direct = moveTo(ctx, items, item, target);
  if (direct.ok || mountingOfItem(item) === 'wall') return direct;
  const [x, z] = positionOf(item);
  const slides: Vec2[] = [
    [target[0], z],
    [x, target[1]],
  ];
  for (const slide of slides) {
    const slid = moveTo(ctx, items, item, slide);
    if (slid.ok && (slid.item.position.x !== x || slid.item.position.z !== z)) return slid;
  }
  return direct;
}

function moveTo(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  target: Vec2,
): Operation {
  const plan = ctx.plans.get(item.levelId);
  if (!plan) return noLevel(item.levelId);
  const { settings } = ctx;
  let p = settings.grid ? snapToGrid(target, settings.gridStep) : target;
  let rotationY = item.rotationY;
  const type = typeOf(ctx, item);
  const onWall = mountingOfItem(item) === 'wall';
  const offWall = () =>
    refused(
      `A ${nameOfType(ctx, item)} on a wall stays on one: no wall within ${formatCm(WALL_MOUNT_REACH)} of there`,
    );
  if (onWall) {
    const hung = hangOnWall(ctx, plan, item, p, rotationY);
    if (!hung) return offWall();
    p = hung.position;
    rotationY = hung.rotationY;
  } else if (settings.wallSnap && type) {
    const snapped = snapToWalls({
      position: p,
      rotationY,
      footprint: localFootprint(ctx, item),
      rule: type.snapping,
      walls: plan.walls,
    });
    p = snapped.position;
    rotationY = snapped.rotationY;
  }
  const local = localFootprint(ctx, item);
  const constrained = constrainMove(
    plan,
    positionOf(item),
    p,
    (q) => transform(local, q, rotationY),
    isOutdoor(ctx, item),
  );
  if (onWall && (constrained[0] !== p[0] || constrained[1] !== p[1])) return offWall();
  const moved = rested(ctx, items, withPosition(ctx, item, constrained, rotationY));
  return settle(ctx, items, moved, item);
}

const noLoosePiece = (ctx: EditorContext, item: EditorItem) =>
  refused(`A ${nameOfType(ctx, item)} has no piece that moves on its own`);

export function movePiece(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  target: Vec2,
): Operation {
  const type = typeOf(ctx, item);
  const spec = type?.loose;
  if (!type || !spec) return noLoosePiece(ctx, item);
  const toParams = (p: Vec2): EditorItem => {
    const [x, z] = rotate(sub(p, positionOf(item)), -item.rotationY);
    const cm = (key: string, value: number) =>
      withinSpec(type.type.params[key], Math.round(value * 100) / 100);
    return {
      ...item,
      params: { ...item.params, [spec.x]: cm(spec.x, x), [spec.z]: cm(spec.z, z) },
    };
  };
  const direct = settle(ctx, items, toParams(target), item);
  if (direct.ok) return direct;
  const from = loosePose(ctx, item)!.center;
  for (const slide of [
    [target[0], from[1]],
    [from[0], target[1]],
  ] as Vec2[]) {
    const slid = settle(ctx, items, toParams(slide), item);
    if (slid.ok && length(sub(loosePose(ctx, slid.item)!.center, from)) > 1e-6) return slid;
  }
  return direct;
}

export function turnPiece(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  rotationY: number,
): Operation {
  const type = typeOf(ctx, item);
  const spec = type?.loose;
  if (!type || !spec) return noLoosePiece(ctx, item);
  const degrees = Math.round(normalizeAngle(rotationY - item.rotationY) * DEGREES);
  const turn = withinSpec(type.type.params[spec.turn], degrees === -180 ? 180 : degrees);
  return settle(ctx, items, { ...item, params: { ...item.params, [spec.turn]: turn } }, item);
}

export function setElevation(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  elevation: number,
): Operation {
  const mounting = mountingOfItem(item);
  if (mounting === 'ceiling') return refused('A piece under the ceiling hangs at the ceiling');
  if (!Number.isFinite(elevation)) return refused('The height is a number of centimetres');
  const ceiling = ceilingAt(ctx, item);
  const height = (typeOf(ctx, item)?.size ?? UNKNOWN_SIZE).height;
  const highest =
    ceiling === undefined
      ? MAX_ELEVATION
      : Math.max(0, Math.floor((ceiling - height) * 100 + 1e-6) / 100);
  const top = Math.min(MAX_ELEVATION, highest);
  const cm = Math.round(Math.min(top, Math.max(0, elevation)) * 100) / 100;
  return settle(ctx, items, withMounting(item, mounting, cm), item);
}

export function setMounting(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  mounting: PlacementMounting,
): Operation {
  const type = typeOf(ctx, item)?.type;
  if (!type) return refused(`Type "${item.typeId}" is not in the catalogue`);
  if (mounting === mountingOfItem(item)) return done(item);
  const own = mountingOf(type);
  const elevation =
    mounting === 'floor' ? (own === 'floor' ? (type.elevation ?? 0) : 0) : elevationOfItem(item);
  const unfit = mountingIssue(type, mounting, mounting === 'ceiling' ? 0 : elevation);
  if (unfit) return refused(unfit);
  const next = withMounting(item, mounting, elevation);
  const plan = ctx.plans.get(item.levelId);
  if (!plan) return noLevel(item.levelId);
  if (mounting !== 'wall') return settle(ctx, items, rested(ctx, items, next), item);
  const hung = hangOnWall(ctx, plan, next, positionOf(next));
  if (hung) {
    return settle(ctx, items, withPosition(ctx, next, hung.position, hung.rotationY), item);
  }
  return freeSpot(ctx, plan, next, item.roomId, items, item);
}

export function rotateItem(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  steps: number,
): Operation {
  const step = ctx.settings.rotationStep > 0 ? ctx.settings.rotationStep : Math.PI / 2;
  return setRotation(ctx, items, item, snapAngle(item.rotationY, step) + steps * step);
}

export function setRotation(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  rotationY: number,
): Operation {
  return settle(ctx, items, withPosition(ctx, item, positionOf(item), rotationY), item);
}

export function duplicateItem(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  id: string,
): Operation {
  const copy: EditorItem = structuredClone({ ...item, id, name: '' });
  const plan = ctx.plans.get(item.levelId);
  if (!plan) return noLevel(item.levelId);
  const [x, z] = positionOf(item);
  const none = () => refused(`No free place next to it for another ${nameOfType(ctx, item)}`);
  const fits = judge(ctx, items, id);
  if (mountingOfItem(item) === 'wall') {
    const step = (typeOf(ctx, item)?.size ?? UNKNOWN_SIZE).width + 0.02;
    const along = [1, -1, 2, -2].map((k): Vec2 => {
      const [dx, dz] = rotate([k * step, 0], item.rotationY);
      return [x + dx, z + dz];
    });
    for (const p of along) {
      const hung = hangOnWall(ctx, plan, copy, p);
      const at = hung && settled(ctx, plan, copy, hung.position, items, fits, hung.rotationY);
      if (at) return done(at);
    }
    return none();
  }
  const candidates: Vec2[] = [0.3, 0.6, 1, 1.5].flatMap((d) => [
    [x + d, z + d],
    [x - d, z + d],
    [x + d, z - d],
    [x - d, z - d],
  ]);
  for (const p of candidates) {
    const at = settled(ctx, plan, copy, p, items, fits);
    if (at) return done(at);
  }
  const elsewhere = freeSpot(ctx, plan, copy, planRoomAt(plan, [x, z])?.id, items);
  return elsewhere.ok ? elsewhere : none();
}

export function relocateItem(
  ctx: EditorContext,
  items: EditorItem[],
  item: EditorItem,
  levelId: string,
  roomId?: string,
): Operation {
  const plan = ctx.plans.get(levelId);
  if (!plan) return noLevel(levelId);
  return freeSpot(ctx, plan, { ...item, levelId }, roomId ?? plan.rooms[0]?.id, items, item);
}
