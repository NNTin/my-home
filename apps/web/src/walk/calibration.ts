import { wallLength, type HomeModel } from '@my-home/shared';
import type { Vec2 } from '../geom/types';
import { distanceToSegment } from '../geom/geometry';

export interface CalibrationTarget {
  id: string;
  label: string;
  x: number;
  z: number;
  distance: number;
}

const KIND: Record<string, string> = {
  door: 'Door',
  window: 'Window',
  'french-door': 'French door',
  'garage-door': 'Garage door',
};

function labelOf(type: string, id: string, apartments: string[]): string {
  let rest = id;
  for (const prefix of [`${type}-`, 'door-', 'window-']) {
    if (rest.startsWith(prefix)) {
      rest = rest.slice(prefix.length);
      break;
    }
  }
  for (const apartment of apartments) {
    if (rest.startsWith(`${apartment}-`)) rest = rest.slice(apartment.length + 1);
  }
  return `${KIND[type] ?? type}: ${rest.replaceAll('-', ' ')}`;
}

const MIN_DISTANCE = 0.8;
const OPEN_RANGE = 8;

export function calibrationTargets(
  model: Pick<HomeModel, 'walls' | 'openings' | 'apartments'>,
  levelId: string | undefined,
  position: Vec2,
  roomOutline?: Vec2[],
): CalibrationTarget[] {
  const apartments = model.apartments.map((a) => a.id.replace(/^apt-/, ''));
  const walls = new Map(model.walls.map((w) => [w.id, w]));
  const targets: CalibrationTarget[] = [];
  for (const opening of model.openings) {
    const wall = walls.get(opening.wallId);
    if (!wall || wall.levelId !== levelId) continue;
    const length = wallLength(wall);
    const along = (opening.offset.value + opening.width.value / 2) / length;
    const x = wall.start.x.value + (wall.end.x.value - wall.start.x.value) * along;
    const z = wall.start.z.value + (wall.end.z.value - wall.start.z.value) * along;
    const distance = Math.hypot(x - position[0], z - position[1]);
    if (distance < MIN_DISTANCE) continue;
    const inRoom = roomOutline
      ? roomOutline.some(
          (a, i) =>
            distanceToSegment([x, z], a, roomOutline[(i + 1) % roomOutline.length]!) <=
            wall.thickness.value / 2 + 0.1,
        )
      : distance <= OPEN_RANGE;
    if (inRoom) {
      targets.push({
        id: opening.id,
        label: labelOf(opening.type, opening.id, apartments),
        x,
        z,
        distance,
      });
    }
  }
  return targets.sort((a, b) => a.distance - b.distance);
}
