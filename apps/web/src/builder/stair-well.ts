import type { Vec2 } from '../geom/types';
import { EPS } from '../geom/plan';

const WELL_GAP = 0.3;

type Cell = readonly [number, number];

const item = <T>(list: readonly T[], i: number): T => {
  const value = list[i];
  if (value === undefined) throw new Error(`No item ${i} of ${list.length}`);
  return value;
};

const bounds = (rects: readonly Vec2[][]): Vec2[] => {
  const corners = rects.flat();
  const xs = corners.map(([x]) => x);
  const zs = corners.map(([, z]) => z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
};

const cuts = (values: number[]) =>
  [...values]
    .sort((a, b) => a - b)
    .filter((value, i, all) => i === 0 || value - item(all, i - 1) > EPS);

function boundaryLoop(
  filled: (i: number, j: number) => boolean,
  nu: number,
  nv: number,
): Cell[] | undefined {
  const next = new Map<string, Cell>();
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      if (!filled(i, j)) continue;
      const sides: [Cell, Cell, boolean][] = [
        [[i, j], [i + 1, j], filled(i, j - 1)],
        [[i + 1, j], [i + 1, j + 1], filled(i + 1, j)],
        [[i + 1, j + 1], [i, j + 1], filled(i, j + 1)],
        [[i, j + 1], [i, j], filled(i - 1, j)],
      ];
      for (const [from, to, shared] of sides) if (!shared) next.set(from.join(','), to);
    }
  }
  const [first] = next.keys();
  if (first === undefined) return undefined;
  const loop: Cell[] = [];
  for (let key = first; loop.length <= next.size;) {
    const to = next.get(key);
    if (!to) return undefined;
    loop.push(to);
    key = to.join(',');
    if (key === first) break;
  }
  return loop.length === next.size ? loop : undefined;
}

export function unionOutline(rects: Vec2[][], dir: Vec2): Vec2[] {
  const toLocal = ([x, z]: Vec2): Vec2 => [x * dir[0] + z * dir[1], z * dir[0] - x * dir[1]];
  const toPlan = ([u, v]: Vec2): Vec2 => [u * dir[0] - v * dir[1], u * dir[1] + v * dir[0]];
  const boxes = rects.map((r) => {
    const local = r.map(toLocal);
    const us = local.map(([u]) => u);
    const vs = local.map(([, v]) => v);
    return [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)] as const;
  });
  const us = cuts(boxes.flatMap(([u0, u1]) => [u0, u1]));
  const vs = cuts(boxes.flatMap(([, , v0, v1]) => [v0, v1]));
  const [nu, nv] = [us.length - 1, vs.length - 1];
  const size = (list: number[], k: number) => item(list, k + 1) - item(list, k);
  const steps = Array.from({ length: nu }, (_, i) =>
    Array.from({ length: nv }, (_, j) => {
      const [u, v] = [item(us, i) + size(us, i) / 2, item(vs, j) + size(vs, j) / 2];
      return boxes.some(([u0, u1, v0, v1]) => u0 < u && u < u1 && v0 < v && v < v1);
    }),
  );
  const step = (i: number, j: number) => steps[i]?.[j] ?? false;
  const railingGap = steps.map((column, i) =>
    column.map(
      (open, j) =>
        open ||
        (size(us, i) < WELL_GAP && step(i - 1, j) && step(i + 1, j)) ||
        (size(vs, j) < WELL_GAP && step(i, j - 1) && step(i, j + 1)),
    ),
  );
  const loop = boundaryLoop((i, j) => railingGap[i]?.[j] ?? false, nu, nv);
  if (!loop) return bounds(rects);
  const corners = loop.filter((p, k) => {
    const a = item(loop, (k + loop.length - 1) % loop.length);
    const b = item(loop, (k + 1) % loop.length);
    return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]);
  });
  const plan = corners.map(([i, j]) => toPlan([item(us, i), item(vs, j)]));
  const area = plan.reduce((sum, [x, z], k) => {
    const [nx, nz] = item(plan, (k + 1) % plan.length);
    return sum + x * nz - nx * z;
  }, 0);
  if (area < 0) plan.reverse();
  const start = plan.reduce((best, [x, z], k) => {
    const [bx, bz] = item(plan, best);
    return x < bx - EPS || (Math.abs(x - bx) <= EPS && z < bz - EPS) ? k : best;
  }, 0);
  return [...plan.slice(start), ...plan.slice(0, start)];
}
