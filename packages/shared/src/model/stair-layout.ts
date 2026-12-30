import type { Vec2 } from './plan-maths';

export const STAIR_MAX_RISER = 0.19;
export const STAIR_COUNTED_RISER = { min: 0.14, max: 0.2 } as const;
export const STAIR_MIN_GOING = 0.15;

const EPS = 1e-6;

interface Measured {
  value: number;
}

export interface StairShape {
  path: readonly { x: Measured; z: Measured }[];
  width: Measured;
  riserCount?: Measured | undefined;
}

export interface StairFlight {
  origin: Vec2;
  corner: Vec2;
  dir: Vec2;
  length: number;
  start: number;
  run: number;
  link: boolean;
  treads: number;
  going: number;
  base: number;
}

export interface StairStep {
  part: 'tread' | 'landing';
  flight: StairFlight;
  along: number;
  depth: number;
  top: number;
  corners: Vec2[];
}

export interface StairLayout {
  flights: StairFlight[];
  walked: StairFlight[];
  last: number;
  rise: number;
  steps: StairStep[];
}

export const alongFlight = (f: StairFlight, along: number, aside = 0): Vec2 => [
  f.origin[0] + f.dir[0] * along - f.dir[1] * aside,
  f.origin[1] + f.dir[1] * along + f.dir[0] * aside,
];

export function stairLayout(stair: StairShape, height: number): StairLayout {
  const width = stair.width.value;
  const points = stair.path.map((p): Vec2 => [p.x.value, p.z.value]);
  const last = points.length - 2;
  const flights = points.slice(0, -1).map(([sx, sz], i): StairFlight => {
    const [ex, ez] = points[i + 1]!;
    const length = Math.hypot(ex - sx, ez - sz);
    const start = i > 0 ? width / 2 : 0;
    const run = Math.max(length - (i < last ? width / 2 : 0) - start, 0);
    return {
      origin: [sx, sz],
      corner: [ex, ez],
      dir: [(ex - sx) / length, (ez - sz) / length],
      length,
      start,
      run,
      link: i > 0 && i < last && run < STAIR_MIN_GOING,
      treads: 0,
      going: 0,
      base: 0,
    };
  });
  const walked = flights.filter((f) => !f.link);
  const landings = flights.length - 1 - (flights.length - walked.length);
  const totalRun = walked.reduce((sum, f) => sum + f.run, 0);
  const risers = stair.riserCount?.value ?? Math.ceil(height / STAIR_MAX_RISER - EPS);
  const wanted = risers - 1 - landings;
  const shares = walked.map((f) => (wanted * f.run) / Math.max(totalRun, EPS));
  walked.forEach((f, i) => (f.treads = Math.max(1, Math.floor(shares[i]! + EPS))));
  const byRemainder = shares
    .map((share, i) => ({ i, remainder: share - Math.floor(share + EPS) }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  const treadCount = () => walked.reduce((sum, f) => sum + f.treads, 0);
  for (let k = 0; treadCount() < wanted; k++)
    walked[byRemainder[k % byRemainder.length]!.i]!.treads++;
  const rise = height / (treadCount() + landings + 1);

  const steps: StairStep[] = [];
  const step = (part: StairStep['part'], flight: StairFlight, along: number, depth: number) =>
    steps.push({
      part,
      flight,
      along,
      depth,
      top: rise * (steps.length + 1),
      corners: [-1, 1].flatMap((i) =>
        [-1, 1].map((j) => alongFlight(flight, along + (i * depth) / 2, (j * width) / 2)),
      ),
    });
  flights.forEach((f, i) => {
    f.base = steps.length;
    if (f.link) return;
    f.going = f.run / f.treads;
    for (let j = 0; j < f.treads; j++) step('tread', f, f.start + (j + 0.5) * f.going, f.going);
    if (i === last) return;
    let end = i + 1;
    while (flights[end]!.link) end++;
    if (end === i + 1) step('landing', f, f.length, width);
    else {
      const reach = Math.hypot(
        flights[end - 1]!.corner[0] - f.corner[0],
        flights[end - 1]!.corner[1] - f.corner[1],
      );
      step('landing', flights[i + 1]!, reach / 2, reach + width);
    }
  });
  return { flights, walked, last, rise, steps };
}
