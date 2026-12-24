import type { ResolvedFinish } from '@my-home/shared';
import type { Vec2, Vec3 } from '../geom/types';
import { EPS } from '../geom/plan';
import type { FaceBand, FaceRun, WallCut, WallFaceShape } from './faceTypes';

export const bandOf = (run: FaceRun, height: number): FaceBand | undefined =>
  run.above && run.above.height > EPS && run.above.height < height - EPS ? run.above : undefined;

export interface FaceLayer {
  run: FaceRun;
  bottom: number;
  top: number;
  finish: ResolvedFinish;
}

export function faceLayers(runs: readonly FaceRun[], height: number): FaceLayer[] {
  return runs.flatMap((run) => {
    const band = bandOf(run, height);
    if (!band) return [{ run, bottom: 0, top: height, finish: run.finish }];
    return [
      { run, bottom: 0, top: band.height, finish: run.finish },
      { run, bottom: band.height, top: height, finish: band.finish },
    ];
  });
}

export function bandStops(runs: readonly FaceRun[], height: number): Vec2[] {
  return runs.flatMap((run): Vec2[] => {
    const band = bandOf(run, height);
    if (!band) return [];
    return [
      [run.from, band.height],
      [run.to, band.height],
    ];
  });
}

export function withStops(loop: Vec2[], stops: readonly Vec2[]): Vec2[] {
  if (stops.length === 0) return loop;
  return loop.flatMap((p, i) => {
    const q = loop[(i + 1) % loop.length] ?? p;
    if (Math.abs(p[0] - q[0]) > EPS) return [p];
    const [low, high] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
    const between = stops
      .filter(([x, y]) => Math.abs(x - p[0]) < EPS && y > low + EPS && y < high - EPS)
      .sort((a, b) => (q[1] > p[1] ? a[1] - b[1] : b[1] - a[1]));
    return [p, ...between];
  });
}

const runAt = (runs: readonly FaceRun[], x: number) =>
  runs.find((r) => x >= r.from && x <= r.to) ?? runs[0];

interface RevealWall {
  length: number;
  height: number;
  half: number;
  runs: Record<1 | -1, readonly FaceRun[]>;
}

function sideReveals(c: WallCut, run: FaceRun, side: 1 | -1, wall: RevealWall): WallFaceShape[] {
  const { length, height, half } = wall;
  const [lo, hi] = side > 0 ? [0, half] : [-half, 0];
  const name = side > 0 ? 'front' : 'back';
  const band = bandOf(run, height);
  const finishAt = (y: number) => (band && y > band.height - EPS ? band.finish : run.finish);
  const reveal = (id: string, outline: Vec3[], finish: ResolvedFinish): WallFaceShape => ({
    id: `reveal:${c.id}:${id}-${name}`,
    part: 'reveal',
    ...(run.roomId !== undefined && { roomId: run.roomId }),
    openingId: c.id,
    finish,
    outline,
    holes: [],
  });
  const crossed = band && band.height > c.bottom + EPS && band.height < c.top - EPS;
  const spans: [string, number, number][] = crossed
    ? [
        ['', c.bottom, band.height],
        ['-above', band.height, c.top],
      ]
    : [['', c.bottom, c.top]];
  const jamb = (id: string, x: number, near: number, far: number) =>
    spans.map(([part, bottom, top]) =>
      reveal(
        `${id}${part}`,
        [
          [x, bottom, near],
          [x, bottom, far],
          [x, top, far],
          [x, top, near],
        ],
        finishAt((bottom + top) / 2),
      ),
    );
  const flat = (id: string, y: number, near: number, far: number, finish: ResolvedFinish) =>
    reveal(
      id,
      [
        [c.from, y, near],
        [c.to, y, near],
        [c.to, y, far],
        [c.from, y, far],
      ],
      finish,
    );
  return [
    ...(c.from > EPS ? jamb('left', c.from, hi, lo) : []),
    ...(c.to < length - EPS ? jamb('right', c.to, lo, hi) : []),
    ...(c.top < height - EPS ? [flat('head', c.top, lo, hi, finishAt(c.top))] : []),
    ...(c.bottom > EPS ? [flat('sill', c.bottom, hi, lo, finishAt(c.bottom - 2 * EPS))] : []),
  ];
}

export function revealFaces(cuts: readonly WallCut[], wall: RevealWall): WallFaceShape[] {
  return cuts.flatMap((c) =>
    ([1, -1] as const).flatMap((side) => {
      const run = runAt(wall.runs[side], (c.from + c.to) / 2);
      return run ? sideReveals(c, run, side, wall) : [];
    }),
  );
}
