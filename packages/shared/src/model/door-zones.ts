import { overlapInHeight, type PlacedFootprint } from './collision';
import { doorSwing, DOOR_OPEN_DEGREES, leafDirection, type SwingOverride } from './door-swing';
import { wallLength, type HomeModel } from './home-model';
import { add, convexOverlap, scale, segmentRectangle, sub, type Vec2 } from './plan-maths';

const SWING_STEPS = 6;

export interface DoorZone {
  id: string;
  hole: Vec2[];
  swing: Vec2[] | undefined;
  bottom: number;
  top: number;
}

export function doorZones(
  model: HomeModel,
  levelId: string,
  overrides: readonly SwingOverride[],
): DoorZone[] {
  return model.openings.flatMap((o) => {
    const wall = model.walls.find((w) => w.id === o.wallId);
    const length = wall ? wallLength(wall) : 0;
    if (!wall || wall.levelId !== levelId || o.type !== 'door' || length < 1e-9) return [];
    const start: Vec2 = [wall.start.x.value, wall.start.z.value];
    const along = scale(sub([wall.end.x.value, wall.end.z.value], start), 1 / length);
    const from = add(start, scale(along, o.offset.value));
    const to = add(from, scale(along, o.width.value));
    const zone: DoorZone = {
      id: o.id,
      hole: segmentRectangle(from, to, wall.thickness.value),
      swing: undefined,
      bottom: o.sill.value,
      top: o.sill.value + o.height.value,
    };
    const door = doorSwing(model, o, overrides);
    if (!door) return [zone];
    const arc = Array.from({ length: SWING_STEPS + 1 }, (_, i) =>
      add(
        door.pivot,
        scale(leafDirection(door, (i / SWING_STEPS) * DOOR_OPEN_DEGREES), door.width),
      ),
    );
    return [{ ...zone, swing: [door.pivot, ...arc] }];
  });
}

const reaches = (parts: Vec2[][], area: Vec2[]) => parts.some((part) => convexOverlap(part, area));

export interface BlockedZone {
  zone: DoorZone;
  hole: boolean;
}

export function zonesBlocked(piece: PlacedFootprint, zones: readonly DoorZone[]): BlockedZone[] {
  const parts = piece.parts ?? [piece.polygon];
  return zones.flatMap((zone): BlockedZone[] => {
    if (!overlapInHeight(piece, { ...zone, polygon: zone.hole })) return [];
    if (reaches(parts, zone.hole)) return [{ zone, hole: true }];
    return zone.swing && reaches(parts, zone.swing) ? [{ zone, hole: false }] : [];
  });
}
