import {
  alongFlight,
  pointInPolygon,
  stairFinishes,
  stairLayout,
  STAIR_MIN_GOING,
  type Level,
  type Stair,
  type StairFinishes,
} from '@my-home/shared';
import type { ProfileSolid } from './types';
import type { Box, Vec2, Vec3 } from '../geom/types';
import { EPS, rotationFor } from '../geom/plan';
import { unionOutline } from './stair-well';

export const STAIR_DETAIL = {
  tread: { thickness: 0.03, nosing: 0.02 },
  slab: 0.2,
  minGoing: STAIR_MIN_GOING,
  headroom: 2.0,
  floorSlab: 0.2,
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

export function buildStairs(stairs: readonly Stair[], levels: readonly Level[]): StairDescriptor[] {
  const level = (id: string) => levels.find((l) => l.id === id);
  const elevationOf = (id: string) => level(id)?.elevation.value ?? 0;
  const build = (s: Stair, below?: Vec2[][]) =>
    buildStair(
      s,
      elevationOf(s.levelId),
      elevationOf(s.toLevelId),
      below,
      level(s.toLevelId)?.slabThickness.value,
    );
  const standing = stairs.map((s) => build(s));
  return stairs.map((s, i) => {
    const below = standing.filter((o) => o.toLevelId === s.levelId).map((o) => o.well);
    return below.length === 0 ? (standing[i] ?? build(s)) : build(s, below);
  });
}

export function buildStair(
  stair: Stair,
  from: number,
  to: number,
  wellsBelow: readonly Vec2[][] = [],
  floorSlab: number = STAIR_DETAIL.floorSlab,
): StairDescriptor {
  const D = STAIR_DETAIL;
  const width = stair.width.value;
  const height = to - from;
  const layout = stairLayout(stair, height);
  const { last, rise } = layout;
  const flights = layout.flights.map((f) =>
    Object.assign(f, { rotationY: rotationFor(f.dir[0], f.dir[1]) }),
  );
  type Flight = (typeof flights)[number];
  const walked = flights.filter((f) => !f.link);
  const at = alongFlight;
  const steps: StairDescriptor['steps'] = [];
  const slabs: StairDescriptor['slabs'] = [];
  const footprints = layout.steps.map((s) => ({ corners: s.corners, top: s.top }));
  for (const { part, along, depth, top, ...s } of layout.steps) {
    const f = s.flight as Flight;
    const nosing = part === 'tread' ? D.tread.nosing : 0;
    const [x, z] = at(f, along - nosing / 2);
    const id = `${stair.id}:${steps.length}:${part}`;
    steps.push({
      id,
      part,
      center: [x, from + top - D.tread.thickness / 2, z],
      size: [depth + nosing, D.tread.thickness, width],
      rotationY: f.rotationY,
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
  }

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

  const overWell = (f: Flight) =>
    wellsBelow.some((well) => pointInPolygon(at(f, f.start + f.run / 2), well));
  const bodies = walked.map((f, i) => {
    const end = f.start + f.run;
    const tread = (j: number) => rise * (f.base + j) - D.tread.thickness;
    const standing = i === 0 && !overWell(f);
    const under = standing ? () => 0 : (along: number) => nosings(f, along) - rise - D.slab;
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

  const open = footprints
    .filter((s) => s.top > height - floorSlab - D.headroom + EPS)
    .map((s) => s.corners);
  const well = unionOutline(open, flights[0]?.dir ?? [1, 0]);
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
    well,
  };
}
