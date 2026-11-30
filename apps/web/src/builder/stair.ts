import { stairFinishes, type Stair, type StairFinishes } from '@my-home/shared';
import type { ProfileSolid } from './types';
import type { Box, Vec2, Vec3 } from '../geom/types';
import { EPS, rotationFor, toOutline } from '../geom/plan';

export const MAX_RISER = 0.19;

export const STAIR_DETAIL = {
  tread: { thickness: 0.03, nosing: 0.02 },
  slab: 0.2,
  minGoing: 0.15,
  headroom: 2.2,
  riserPlate: 0.01,
  railing: {
    reach: 0.05,
    post: 0.09,
    postAbove: 0.1,
    height: 0.9,
    handrail: 0.045,
    stringer: { thickness: 0.04, above: 0.06, below: 0.1 },
    baluster: { diameter: 0.014, spacing: 0.125 },
  },
} as const;

export interface Baluster {
  id: string;
  center: Vec3;
  diameter: number;
  height: number;
}

export interface StairDescriptor {
  id: string;
  name: string;
  levelId: string;
  toLevelId: string;
  apartmentId?: string;
  turn: 'clockwise' | 'counter-clockwise' | 'straight';
  rise: number;
  steps: (Box & { id: string; part: 'tread' | 'landing' })[];
  flights: (ProfileSolid & { id: string })[];
  slabs: (Box & { id: string })[];
  railing: {
    posts: (Box & { id: string })[];
    rails: (ProfileSolid & { id: string; part: 'stringer' | 'handrail' })[];
    balusters: Baluster[];
  };
  well: Vec2[];
  finishes: StairFinishes;
}

export function buildStair(stair: Stair, from: number, to: number): StairDescriptor {
  const D = STAIR_DETAIL;
  const width = stair.width.value;
  const height = to - from;
  const points = toOutline(stair.path);
  const last = points.length - 2;
  const flights = points.slice(0, -1).map(([sx, sz], i) => {
    const [ex, ez] = points[i + 1]!;
    const length = Math.hypot(ex - sx, ez - sz);
    const dir: Vec2 = [(ex - sx) / length, (ez - sz) / length];
    const start = i > 0 ? width / 2 : 0;
    const run = Math.max(length - (i < last ? width / 2 : 0) - start, 0);
    return {
      origin: [sx, sz] as Vec2,
      corner: [ex, ez] as Vec2,
      dir,
      length,
      start,
      run,
      rotationY: rotationFor(dir[0], dir[1]),
      link: i > 0 && i < last && run < D.minGoing,
      treads: 0,
      going: 0,
      base: 0,
    };
  });
  type Flight = (typeof flights)[number];
  const walked = flights.filter((f) => !f.link);
  const landings = flights.length - 1 - (flights.length - walked.length);
  const totalRun = walked.reduce((sum, f) => sum + f.run, 0);
  const wanted = Math.ceil(height / MAX_RISER - EPS) - 1 - landings;
  const shares = walked.map((f) => (wanted * f.run) / Math.max(totalRun, EPS));
  walked.forEach((f, i) => (f.treads = Math.max(1, Math.floor(shares[i]! + EPS))));
  const byRemainder = shares
    .map((share, i) => ({ i, remainder: share - Math.floor(share + EPS) }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  const treadCount = () => walked.reduce((sum, f) => sum + f.treads, 0);
  for (let k = 0; treadCount() < wanted; k++)
    walked[byRemainder[k % byRemainder.length]!.i]!.treads++;
  const rise = height / (treadCount() + landings + 1);

  const at = (f: Flight, along: number, aside = 0): Vec2 => [
    f.origin[0] + f.dir[0] * along - f.dir[1] * aside,
    f.origin[1] + f.dir[1] * along + f.dir[0] * aside,
  ];
  const steps: StairDescriptor['steps'] = [];
  const slabs: StairDescriptor['slabs'] = [];
  const footprints: { corners: Vec2[]; top: number }[] = [];
  let level = 0;
  const step = (
    part: 'tread' | 'landing',
    f: Flight,
    along: number,
    depth: number,
    nosing: number,
  ) => {
    level++;
    const top = rise * level;
    const [x, z] = at(f, along - nosing / 2);
    const id = `${stair.id}:${steps.length}:${part}`;
    steps.push({
      id,
      part,
      center: [x, from + top - D.tread.thickness / 2, z],
      size: [depth + nosing, D.tread.thickness, width],
      rotationY: f.rotationY,
    });
    footprints.push({
      top,
      corners: [-1, 1].flatMap((i) =>
        [-1, 1].map((j) => at(f, along + (i * depth) / 2, (j * width) / 2)),
      ),
    });
    if (part === 'landing') {
      const [cx, cz] = at(f, along);
      const thickness = D.slab - D.tread.thickness;
      slabs.push({
        id: `${id}:slab`,
        center: [cx, from + top - D.tread.thickness - thickness / 2, cz],
        size: [depth, thickness, width],
        rotationY: f.rotationY,
      });
    }
  };
  flights.forEach((f, i) => {
    f.base = level;
    if (f.link) return;
    f.going = f.run / f.treads;
    for (let j = 0; j < f.treads; j++) {
      step('tread', f, f.start + (j + 0.5) * f.going, f.going, D.tread.nosing);
    }
    if (i === last) return;
    let end = i + 1;
    while (flights[end]!.link) end++;
    if (end === i + 1) step('landing', f, f.length, width, 0);
    else {
      const link = flights[i + 1]!;
      const reach = Math.hypot(
        flights[end - 1]!.corner[0] - f.corner[0],
        flights[end - 1]!.corner[1] - f.corner[1],
      );
      step('landing', link, reach / 2, reach + width, 0);
    }
  });

  const turns = flights
    .slice(1)
    .map((f, i) => flights[i]!.dir[0] * f.dir[1] - flights[i]!.dir[1] * f.dir[0]);
  const cross = turns.reduce((sum, each) => sum + each, 0);
  const oneWay = turns.every((each) => each * cross > -EPS);
  const turn = Math.abs(cross) < EPS ? 'straight' : cross < 0 ? 'counter-clockwise' : 'clockwise';

  const nosings = (f: Flight, along: number) =>
    rise * (f.base + 1) + ((along - f.start) * rise) / f.going;
  const solid = (f: Flight, aside: number, depth: number, outline: Vec2[]) => {
    const [x, z] = at(f, 0, aside);
    return { center: [x, from, z] as Vec3, rotationY: f.rotationY, depth, outline };
  };

  const bodies = walked.map((f, i) => {
    const end = f.start + f.run;
    const tread = (j: number) => rise * (f.base + j) - D.tread.thickness;
    const under = i === 0 ? () => 0 : (along: number) => nosings(f, along) - rise - D.slab;
    const outline: Vec2[] = [
      [f.start, under(f.start)],
      [end, under(end)],
    ];
    if (f === flights[last]) {
      outline.push(
        [end, height],
        [end - D.riserPlate, height],
        [end - D.riserPlate, tread(f.treads)],
      );
    } else outline.push([end, tread(f.treads)]);
    for (let j = f.treads; j >= 1; j--) {
      const front = f.start + (j - 1) * f.going;
      if (j < f.treads) outline.push([front + f.going, tread(j)]);
      outline.push([front, tread(j)]);
    }
    return { id: `${stair.id}:flight:${i}`, ...solid(f, 0, width, outline) };
  });

  const railing: StairDescriptor['railing'] = { posts: [], rails: [], balusters: [] };
  if (turn !== 'straight' && oneWay) {
    const R = D.railing;
    const side = turn === 'clockwise' ? 1 : -1;
    const links = flights.filter((f) => f.link);
    const aside =
      width / 2 +
      (links.length > 0 ? Math.min(...links.map((f) => f.length - width)) / 2 : R.reach);
    const post = (f: Flight, along: number, bottom: number, top: number) => {
      const [x, z] = at(f, along, side * aside);
      railing.posts.push({
        id: `${stair.id}:post:${railing.posts.length}`,
        center: [x, from + (bottom + top) / 2, z],
        size: [R.post, top - bottom, R.post],
        rotationY: f.rotationY,
      });
    };
    walked.forEach((f, i) => {
      const upper = f === flights[last];
      const a0 = i === 0 ? f.start + f.going + R.post / 2 : aside;
      const a1 = upper ? f.length - R.post / 2 : f.length - aside;
      const floor = rise * f.base;
      const rail = (along: number) => nosings(f, along) + R.height;
      const bottom = (along: number) => nosings(f, along) - rise - R.stringer.below;
      if (i === 0) post(f, a0, floor, rail(a0) + R.handrail + R.postAbove);
      const next = walked[i + 1];
      const held = Math.max(rail(a1), next ? nosings(next, aside + R.post / 2) + R.height : 0);
      post(f, a1, Math.max(bottom(a1), floor), held + R.handrail + R.postAbove);
      const [r0, r1] = [a0 + R.post / 2, a1 - R.post / 2];
      if (r1 - r0 < R.baluster.spacing) return;
      const landed = f.start + (R.stringer.below * f.going) / rise;
      const top = (along: number) => nosings(f, along) + R.stringer.above;
      railing.rails.push(
        {
          id: `${stair.id}:stringer:${i}`,
          part: 'stringer',
          ...solid(f, side * aside, R.stringer.thickness, [
            [r0, Math.max(bottom(r0), floor)],
            ...(r0 < landed - EPS && landed < r1 - EPS ? [[landed, floor] as Vec2] : []),
            [r1, Math.max(bottom(r1), floor)],
            [r1, top(r1)],
            [r0, top(r0)],
          ]),
        },
        {
          id: `${stair.id}:handrail:${i}`,
          part: 'handrail',
          ...solid(f, side * aside, R.handrail, [
            [r0, rail(r0)],
            [r1, rail(r1)],
            [r1, rail(r1) + R.handrail],
            [r0, rail(r0) + R.handrail],
          ]),
        },
      );
      const count = Math.ceil((r1 - r0) / R.baluster.spacing - EPS) - 1;
      for (let k = 1; k <= count; k++) {
        const along = r0 + (k * (r1 - r0)) / (count + 1);
        const [x, z] = at(f, along, side * aside);
        railing.balusters.push({
          id: `${stair.id}:baluster:${railing.balusters.length}`,
          center: [x, from + (top(along) + rail(along)) / 2, z],
          diameter: R.baluster.diameter,
          height: rail(along) - top(along),
        });
      }
    });
  }

  const open = footprints.filter((s) => s.top > height - D.headroom).flatMap((s) => s.corners);
  const xs = open.map(([x]) => x);
  const zs = open.map(([, z]) => z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return {
    id: stair.id,
    name: stair.name,
    levelId: stair.levelId,
    toLevelId: stair.toLevelId,
    ...(stair.apartmentId !== undefined && { apartmentId: stair.apartmentId }),
    turn,
    rise,
    steps,
    flights: bodies,
    slabs,
    railing,
    finishes: stairFinishes(stair),
    well: [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ],
  };
}
