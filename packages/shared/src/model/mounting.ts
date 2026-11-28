import { ceilingHeightAt, insideOutline, type HomeModel } from './home-model';
import { furnitureSize } from './fit';
import { formatCm } from '../catalog/format';
import type { ParamValues } from '../catalog/params';
import { isOutdoorKind, mountingOf, type CatalogType, type Mounting } from '../catalog/types';

export const MAX_ELEVATION = 10;

export const WALL_CONTACT_TOLERANCE = 0.03;

const CEILING_TOLERANCE_M = 1e-3;
const MAX_WALL_ANGLE_DEG = 12;

export function mountingsFor(type: Pick<CatalogType, 'mounting'>): Mounting[] {
  const own = mountingOf(type);
  if (own === 'ceiling') return ['ceiling'];
  return own === 'wall' ? ['wall', 'floor'] : ['floor', 'wall'];
}

export const defaultElevation = (
  type: Pick<CatalogType, 'elevation'>,
  mounting: Mounting,
): number => (mounting === 'ceiling' ? 0 : (type.elevation ?? 0));

export function mountingIssue(
  type: Pick<CatalogType, 'mounting' | 'name'>,
  mounting: Mounting,
  elevation: number,
): string | undefined {
  if (!mountingsFor(type).includes(mounting)) {
    return `A ${type.name.toLowerCase()} cannot be mounted ${mountingText[mounting]}`;
  }
  if (mounting === 'ceiling' && elevation !== 0) {
    return 'A piece under the ceiling has no elevation: it hangs at the ceiling';
  }
  return undefined;
}

const mountingText: Record<Mounting, string> = {
  floor: 'on the floor',
  wall: 'on a wall',
  ceiling: 'under the ceiling',
};

export interface PlacedAt {
  levelId: string;
  x: number;
  z: number;
  rotationY: number;
}

export function mountHeight(
  model: Pick<HomeModel, 'levels' | 'ceilings'>,
  at: Pick<PlacedAt, 'levelId' | 'x' | 'z'>,
  mounting: Mounting,
  elevation: number,
): number | undefined {
  if (mounting !== 'ceiling') return elevation;
  return ceilingHeightAt(model, at.levelId, at.x, at.z);
}

export function wallBehind(
  model: Pick<HomeModel, 'walls'>,
  at: PlacedAt,
  depth: number,
): HomeModel['walls'][number] | undefined {
  const [c, s] = [Math.cos(at.rotationY), Math.sin(at.rotationY)];
  const back = [at.x - (depth / 2) * s, at.z - (depth / 2) * c] as const;
  const across = [c, -s] as const;
  const maxSin = Math.sin((MAX_WALL_ANGLE_DEG * Math.PI) / 180);
  return model.walls.find((w) => {
    if (w.levelId !== at.levelId) return false;
    const [ax, az] = [w.start.x.value, w.start.z.value];
    const [dx, dz] = [w.end.x.value - ax, w.end.z.value - az];
    const length = Math.hypot(dx, dz);
    if (length < 1e-9) return false;
    const [ux, uz] = [dx / length, dz / length];
    const along = (back[0] - ax) * ux + (back[1] - az) * uz;
    if (along < -WALL_CONTACT_TOLERANCE || along > length + WALL_CONTACT_TOLERANCE) return false;
    const off = (x: number, z: number) => Math.abs((x - ax) * -uz + (z - az) * ux);
    const gap = off(back[0], back[1]) - w.thickness.value / 2;
    if (Math.abs(gap) > WALL_CONTACT_TOLERANCE) return false;
    if (Math.abs(across[0] * -uz + across[1] * ux) > maxSin) return false;
    return off(at.x, at.z) > off(back[0], back[1]);
  });
}

export function heightFitIssues(
  model: Pick<HomeModel, 'levels' | 'ceilings' | 'rooms'>,
  type: Pick<CatalogType, 'name' | 'kind'>,
  values: ParamValues,
  at: Pick<PlacedAt, 'levelId' | 'x' | 'z'>,
  mounting: Mounting,
  elevation: number,
): string[] {
  if (mounting === 'ceiling' || isOutdoorKind(type)) return [];
  const rooms = model.rooms.filter((r) => r.levelId === at.levelId);
  if (rooms.length > 0 && !rooms.some((r) => insideOutline(at.x, at.z, r.outline))) return [];
  const ceiling = ceilingHeightAt(model, at.levelId, at.x, at.z);
  if (ceiling === undefined) return [];
  const { height } = furnitureSize(values);
  if (elevation + height <= ceiling + CEILING_TOLERANCE_M) return [];
  return [
    `The ${type.name.toLowerCase()} (${formatCm(height)} high, ${formatCm(elevation)} above the floor) reaches above the ceiling at ${formatCm(ceiling)}`,
  ];
}

export function mountIssues(
  model: Pick<HomeModel, 'walls' | 'rooms'>,
  values: ParamValues,
  at: PlacedAt,
  mounting: Mounting,
  roomId: string | null,
): string[] {
  if (mounting === 'wall') {
    const { depth } = furnitureSize(values);
    return wallBehind(model, at, depth) ? [] : ['hangs on no wall (its wall is gone or moved)'];
  }
  if (mounting === 'ceiling') {
    const levelHasRooms = model.rooms.some((r) => r.levelId === at.levelId);
    return levelHasRooms && roomId === null ? ['no ceiling over it (outside every room)'] : [];
  }
  return [];
}

export function outdoorRoomIssue(
  model: Pick<HomeModel, 'rooms'>,
  type: Pick<CatalogType, 'name' | 'kind'>,
  levelId: string,
  at: { x: number; z: number },
): string | undefined {
  if (!isOutdoorKind(type)) return undefined;
  const room = model.rooms.find(
    (r) => r.levelId === levelId && insideOutline(at.x, at.z, r.outline),
  );
  return room
    ? `The ${type.name.toLowerCase()} is an outdoor piece: it stands outside the rooms, not in ${room.name}`
    : undefined;
}
