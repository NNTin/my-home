import type { HomeModel, SpotActivity } from '@my-home/shared';
import type { ActivitySpot } from '@my-home/shared/activity-spots';
import type { AgentPath } from '../agents/nav';

export const ACTIVITY_ICONS: Record<SpotActivity, string> = {
  code: '💻',
  type: '⌨️',
  browse: '🔎',
  cook: '🍳',
  eat: '🍽️',
  meet: '👥',
  read: '📖',
  build: '🔧',
  idle: '☕',
  wait: '⏳',
  operate: '🎛️',
  monitor: '📊',
  arrive: '🚪',
};

export const FACING_LENGTH = 0.35;
const MARGIN = 0.5;

export interface PlanRoom {
  id: string;
  name: string;
  points: string;
  centre: { x: number; z: number };
}

export interface LevelPlan {
  levelId: string;
  name: string;
  rooms: PlanRoom[];
  viewBox: string;
}

const pointsOf = (outline: readonly { x: number; z: number }[]) =>
  outline.map(({ x, z }) => `${x.toFixed(2)},${z.toFixed(2)}`).join(' ');

export function levelPlans(
  model: Pick<HomeModel, 'levels' | 'rooms'>,
  levelIds: readonly string[],
): LevelPlan[] {
  return model.levels
    .filter((level) => levelIds.includes(level.id))
    .flatMap((level): LevelPlan[] => {
      const rooms = model.rooms
        .filter((room) => room.levelId === level.id)
        .map((room) => {
          const outline = room.outline.map((p) => ({ x: p.x.value, z: p.z.value }));
          const sum = outline.reduce((a, p) => ({ x: a.x + p.x, z: a.z + p.z }), { x: 0, z: 0 });
          const n = Math.max(outline.length, 1);
          return {
            id: room.id,
            name: room.name,
            points: pointsOf(outline),
            centre: { x: sum.x / n, z: sum.z / n },
            outline,
          };
        });
      const all = rooms.flatMap((room) => room.outline);
      if (all.length === 0) return [];
      const xs = all.map((p) => p.x);
      const zs = all.map((p) => p.z);
      const [left, top] = [Math.min(...xs) - MARGIN, Math.min(...zs) - MARGIN];
      const [width, height] = [Math.max(...xs) - left + MARGIN, Math.max(...zs) - top + MARGIN];
      return [
        {
          levelId: level.id,
          name: level.name,
          rooms: rooms.map(({ outline: _, ...room }) => room),
          viewBox: [left, top, width, height].map((v) => v.toFixed(2)).join(' '),
        },
      ];
    });
}

export function facingEnd(spot: Pick<ActivitySpot, 'at' | 'yaw'>, length = FACING_LENGTH) {
  return {
    x: spot.at.x - Math.sin(spot.yaw) * length,
    z: spot.at.z - Math.cos(spot.yaw) * length,
  };
}

export function pathOnLevel(path: AgentPath | undefined, levelId: string): string {
  if (!path) return '';
  return pointsOf(path.points.filter((p) => p.levelId === levelId));
}
