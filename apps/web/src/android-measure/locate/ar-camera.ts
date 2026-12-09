import type { PlanTransform } from './frame';

export function xrToHome(plan: PlanTransform, floorXr: number, floorHome: number): number[] {
  const c = Math.cos(plan.yaw);
  const s = Math.sin(plan.yaw);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, plan.tx, floorHome - floorXr, plan.tz, 1];
}

export function placed(matrix: ArrayLike<number>, x: number, y: number, z: number) {
  const m = (index: number) => matrix[index] ?? 0;
  return {
    x: m(0) * x + m(4) * y + m(8) * z + m(12),
    y: m(1) * x + m(5) * y + m(9) * z + m(13),
    z: m(2) * x + m(6) * y + m(10) * z + m(14),
  };
}
