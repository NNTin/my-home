import type { ImagePoint } from '../hands/stats';

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export const HAND_JOINTS = 21;
const NEAREST_M = 0.15;
const FARTHEST_M = 1.2;
const USUAL_M = 0.45;

const ndc = ({ x, y }: ImagePoint) => ({ x: 2 * x - 1, y: 1 - 2 * y });

export function wristDepth(
  image: readonly ImagePoint[],
  metric: readonly Point3[],
  projection: ArrayLike<number>,
): number {
  const fx = projection[0] ?? 1;
  const fy = projection[5] ?? 1;
  const wrist = image[0];
  const origin = metric[0];
  if (!wrist || !origin) return USUAL_M;
  const from = ndc(wrist);
  let seen = 0;
  let sized = 0;
  for (let i = 1; i < Math.min(image.length, metric.length); i++) {
    const at = image[i];
    const real = metric[i];
    if (!at || !real) continue;
    const to = ndc(at);
    const bx = fx * (real.x - origin.x);
    const by = fy * -(real.y - origin.y);
    seen += (to.x - from.x) * bx + (to.y - from.y) * by;
    sized += bx * bx + by * by;
  }
  if (seen <= 0 || sized <= 0) return USUAL_M;
  return Math.min(FARTHEST_M, Math.max(NEAREST_M, sized / seen));
}

export function handJoints(
  image: readonly ImagePoint[],
  metric: readonly Point3[] | null,
  projection: ArrayLike<number>,
  view: ArrayLike<number>,
): Point3[] {
  const fx = projection[0] ?? 1;
  const fy = projection[5] ?? 1;
  const cx = projection[8] ?? 0;
  const cy = projection[9] ?? 0;
  const depth = metric ? wristDepth(image, metric, projection) : USUAL_M;
  const origin = metric?.[0];
  const m = (index: number) => view[index] ?? 0;
  return image.map((point, i) => {
    const real = metric?.[i];
    const away = Math.max(NEAREST_M / 2, depth + (real && origin ? real.z - origin.z : 0));
    const at = ndc(point);
    const x = (away * (at.x + cx)) / fx;
    const y = (away * (at.y + cy)) / fy;
    const z = -away;
    return {
      x: m(0) * x + m(4) * y + m(8) * z + m(12),
      y: m(1) * x + m(5) * y + m(9) * z + m(13),
      z: m(2) * x + m(6) * y + m(10) * z + m(14),
    };
  });
}
