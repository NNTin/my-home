import type { NavBlocker, NavSurface, NavWorld, Point } from '../models/walking/nav';

export const box = (x0: number, z0: number, x1: number, z1: number): Point[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

const floor = (levelId: string, y: number, outline: Point[]): NavSurface => ({
  kind: 'floor',
  levelId,
  outline,
  holes: [],
  heightAt: () => y,
});

export const WALL: NavBlocker[] = [
  { polygon: box(3.9, 0, 4.1, 1), bottom: 0, top: 2.4 },
  { polygon: box(3.9, 1.9, 4.1, 3), bottom: 0, top: 2.4 },
];
export const DOORWAY = box(3.9, 1, 4.1, 1.9);
export const TABLE: NavBlocker = { polygon: box(1, 1, 1.6, 1.6), bottom: 0, top: 0.7 };
export const CABINET: NavBlocker = { polygon: box(2.5, 0.2, 3.1, 0.8), bottom: 0, top: 2 };
export const SHELF: NavBlocker = { polygon: box(0.2, 2.2, 0.8, 2.8), bottom: 0, top: 1.5 };
export const STOOL: NavBlocker = { polygon: box(5, 2.3, 5.2, 2.5), bottom: 0, top: 0.45 };

const STEPS = 5;
const stairs: NavSurface[] = Array.from({ length: STEPS - 1 }, (_, i) => ({
  kind: 'stair',
  levelId: i < 2 ? 'low' : 'high',
  outline: box(6 + i * 0.2, 0.2, 6.2 + i * 0.2, 1.2),
  holes: [],
  heightAt: () => (i + 1) * 0.2,
}));

export function twoRooms(extra: NavBlocker[] = []): NavWorld {
  return {
    surfaces: [
      floor('low', 0, box(0, 0, 8, 3)),
      ...stairs,
      floor('high', 1, box(6.8, 0.2, 8, 1.2)),
    ],
    blockers: [...WALL, TABLE, CABINET, SHELF, STOOL, ...extra],
  };
}
