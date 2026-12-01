import type { Polygon } from './home-model';

export function outlineArea(outline: Polygon): number {
  let twice = 0;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    twice += a.x.value * b.z.value - b.x.value * a.z.value;
  });
  return Math.abs(twice) / 2;
}

export function outlinePerimeter(outline: Polygon): number {
  let length = 0;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    length += Math.hypot(b.x.value - a.x.value, b.z.value - a.z.value);
  });
  return length;
}

export interface OutlineBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  depth: number;
}

export function outlineBounds(outline: Polygon): OutlineBounds {
  const xs = outline.map((p) => p.x.value);
  const zs = outline.map((p) => p.z.value);
  const [minX, maxX, minZ, maxZ] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...zs),
    Math.max(...zs),
  ];
  return { minX, maxX, minZ, maxZ, width: maxX - minX, depth: maxZ - minZ };
}
