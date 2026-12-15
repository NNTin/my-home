export interface ImagePoint {
  readonly x: number;
  readonly y: number;
}

export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(q * sorted.length)));
  return sorted[rank - 1]!;
}

export const median = (values: readonly number[]) => quantile(values, 0.5);
export const p95 = (values: readonly number[]) => quantile(values, 0.95);
export const timing = (values: readonly number[]) => ({ median: median(values), p95: p95(values) });

export function jitterPx(frames: readonly (readonly ImagePoint[])[]): number | null {
  if (frames.length < 2) return null;
  const count = Math.min(...frames.map((points) => points.length));
  if (count === 0) return null;
  let total = 0;
  for (let index = 0; index < count; index++) {
    let x = 0;
    let y = 0;
    for (const points of frames) {
      x += points[index]!.x;
      y += points[index]!.y;
    }
    x /= frames.length;
    y /= frames.length;
    let squared = 0;
    for (const points of frames)
      squared += (points[index]!.x - x) ** 2 + (points[index]!.y - y) ** 2;
    total += Math.sqrt(squared / frames.length);
  }
  return total / count;
}
