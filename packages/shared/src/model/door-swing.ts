import { catalog } from '../catalog/catalog';
import { effectiveParams } from '../catalog/effective';
import type { ParamValues } from '../catalog/params';
import { wallLength, type HomeModel, type Opening } from './home-model';
import { add, pointInPolygon, scale, sub, type Vec2 } from './plan-maths';

export const DOOR_OPEN_DEGREES = 90;

export interface DoorSwing {
  openingId: string;
  levelId: string;
  pivot: Vec2;
  closed: Vec2;
  opened: Vec2;
  width: number;
  thickness: number;
  bottom: number;
  top: number;
}

export interface SwingOverride {
  useId: string;
  params: ParamValues;
}

export function doorSwing(
  model: HomeModel,
  opening: Opening,
  overrides: readonly SwingOverride[],
): DoorSwing | undefined {
  const wall = model.walls.find((w) => w.id === opening.wallId);
  const length = wall ? wallLength(wall) : 0;
  if (!wall || opening.type !== 'door' || length < 1e-9) return undefined;
  const type = catalog.get(opening.typeId);
  if (!type?.allowance?.swing || !('hingeSide' in type.params)) return undefined;
  const { values } = effectiveParams(type, overrides.find((x) => x.useId === opening.id)?.params);
  if ('leaf' in values && values.leaf === 'none') return undefined;
  const start: Vec2 = [wall.start.x.value, wall.start.z.value];
  const along = scale(sub([wall.end.x.value, wall.end.z.value], start), 1 / length);
  const across: Vec2 = [-along[1], along[0]];
  const width = opening.width.value;
  const from = add(start, scale(along, opening.offset.value));
  const middle = add(from, scale(along, width / 2));
  const footprint = model.building.footprint.map((p): Vec2 => [p.x.value, p.z.value]);
  const inward = pointInPolygon(
    add(middle, scale(across, wall.thickness.value / 2 + 0.1)),
    footprint,
  );
  const side = 'swingSide' in values ? (values.swingSide === 'right' ? 1 : -1) : inward ? 1 : -1;
  const hinge = values.hingeSide === 'right' ? side : -side;
  const thickness = wall.thickness.value;
  const niche = values.frameAt === 'inside' ? (thickness - Number(values.frameDepth)) / 2 : 0;
  return {
    openingId: opening.id,
    levelId: wall.levelId,
    pivot: add(middle, add(scale(along, (hinge * width) / 2), scale(across, side * niche))),
    closed: scale(along, -hinge),
    opened: scale(across, side),
    width,
    thickness,
    bottom: opening.sill.value,
    top: opening.sill.value + opening.height.value,
  };
}

export const doorSwings = (model: HomeModel, overrides: readonly SwingOverride[]): DoorSwing[] =>
  model.openings.flatMap((o) => doorSwing(model, o, overrides) ?? []);

export function leafDirection(
  { closed, opened }: Pick<DoorSwing, 'closed' | 'opened'>,
  degrees: number,
): Vec2 {
  const turn = (degrees * Math.PI) / 180;
  return add(scale(closed, Math.cos(turn)), scale(opened, Math.sin(turn)));
}
