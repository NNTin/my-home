import { type HomeModel, LevelId, type Stair, typeId } from '@my-home/shared';
import type { Vec2 } from '../../geom/types';
import { seededRandom } from '../pieces/cases';

type Outbuilding = NonNullable<HomeModel['outbuildings']>[number];
type Fence = NonNullable<HomeModel['fences']>[number];

const dim = (value: number) => ({ value, source: 'mock' as const });
const point = ([x, z]: Vec2) => ({ x: dim(x), z: dim(z) });
const between = (random: () => number, low: number, high: number) =>
  Math.round((low + (high - low) * random()) * 1000) / 1000;

const RISER = 0.18;
const GOING = 0.22;

const HEADINGS: Vec2[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

export interface GeneratedStair {
  stair: Stair;
  from: number;
  to: number;
  said: string;
}

export function walkingLine(seed: number): GeneratedStair {
  const random = seededRandom(seed);
  const width = between(random, 0.7, 1.4);
  const wanted = between(random, 0.4, 3.6);
  const from = between(random, -3, 3);
  const flights = 1 + Math.floor(random() * 3);
  const halfLanding = flights > 1 && random() < 0.4;
  const side = random() < 0.5 ? 1 : -1;
  const lengths: number[] = [];
  for (let i = 0; i < flights; i++) {
    const landings = flights === 1 ? 0 : i === 0 || i === flights - 1 ? width / 2 : width;
    lengths.push(landings + between(random, 0.4, 3.5));
    if (halfLanding && i === 0) lengths.push(width + between(random, 0.04, 0.14));
  }
  const walked = lengths.reduce((sum, length) => sum + length, 0) - (lengths.length - 1) * width;
  const rise = Math.min(wanted, RISER * Math.max(1, Math.floor(walked / GOING)));
  let [x, z] = [between(random, -5, 5), between(random, -5, 5)];
  let [dx, dz] = HEADINGS[Math.floor(random() * 4)]!;
  const path: Vec2[] = [[x, z]];
  lengths.forEach((length, i) => {
    [x, z] = [x + dx * length, z + dz * length];
    path.push([x, z]);
    const turn = halfLanding && i < 2 ? side : random() < 0.75 ? side : -side;
    [dx, dz] = [-dz * turn, dx * turn];
  });
  return {
    stair: {
      id: 'stair',
      name: 'Stair',
      levelId: LevelId.parse('lower'),
      toLevelId: LevelId.parse('upper'),
      path: path.map(point),
      width: dim(width),
    },
    from,
    to: from + rise,
    said: `seed ${seed}: width ${width}, rise ${rise}, path ${JSON.stringify(path)}`,
  };
}

export function turnedOutbuilding(seed: number): { outbuilding: Outbuilding; said: string } {
  const random = seededRandom(seed);
  const [w, d] = [between(random, 1.5, 8), between(random, 1.5, 8)];
  const angle = between(random, 0, 2 * Math.PI);
  const [cx, cz] = [between(random, -30, 30), between(random, -30, 30)];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const notch = random() < 0.4 ? between(random, 0.3, 0.6) : 0;
  const plan: Vec2[] = notch
    ? [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2 - d * notch],
        [w / 2 - w * notch, d / 2 - d * notch],
        [w / 2 - w * notch, d / 2],
        [-w / 2, d / 2],
      ]
    : [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ];
  const footprint = plan.map(([px, pz]): Vec2 => [
    cx + px * cos - pz * sin,
    cz + px * sin + pz * cos,
  ]);
  const thickness = between(random, 0.05, 0.4);
  const edge = Math.floor(random() * footprint.length);
  const openEdges = footprint.flatMap((_, i) => (i !== edge && random() < 0.2 ? [i] : []));
  return {
    outbuilding: {
      id: 'shed',
      name: 'Shed',
      kind: 'shed',
      footprint: footprint.map(point),
      floorElevation: dim(between(random, -1, 1)),
      height: dim(between(random, 2.2, 3.5)),
      wallThickness: dim(thickness),
      roofThickness: dim(between(random, 0.05, 0.25)),
      ...(openEdges.length > 0 && { openEdges }),
      openings: [
        {
          id: 'shed-door',
          name: 'Door',
          typeId: typeId('door.exterior'),
          type: 'door',
          edge,
          offset: dim(between(random, 0.1, 0.3)),
          width: dim(between(random, 0.7, 1.1)),
          height: dim(between(random, 1.7, 2.1)),
          sill: dim(0),
        },
      ],
    },
    said: `seed ${seed}: ${w} by ${d} turned ${angle} rad at ${cx}, ${cz}, walls ${thickness}, notch ${notch}, door on edge ${edge}, open edges ${JSON.stringify(openEdges)}`,
  };
}

export function bentFence(seed: number): { fence: Fence; said: string } {
  const random = seededRandom(seed);
  const kind = (['chain-link', 'privacy', 'trellis', 'gate'] as const)[Math.floor(random() * 4)]!;
  let [x, z] = [between(random, -20, 20), between(random, -20, 20)];
  const path: Vec2[] = [[x, z]];
  const runs = 1 + Math.floor(random() * 4);
  let heading = between(random, 0, 2 * Math.PI);
  for (let i = 0; i < runs; i++) {
    const length = between(random, 0.3, 9);
    [x, z] = [x + Math.cos(heading) * length, z + Math.sin(heading) * length];
    path.push([x, z]);
    heading += between(random, -1.6, 1.6);
  }
  const elevation = between(random, -2, 2);
  const endElevation = random() < 0.5 ? elevation + between(random, -2, 2) : undefined;
  const height = between(random, 0.6, 2);
  return {
    fence: {
      id: 'fence',
      name: 'Fence',
      kind,
      ...(kind === 'gate' && { typeId: typeId('gate.swing') }),
      path: path.map(point),
      elevation: dim(elevation),
      ...(endElevation !== undefined && { endElevation: dim(endElevation) }),
      height: dim(height),
    },
    said: `seed ${seed}: ${kind}, height ${height}, from ${elevation} to ${endElevation ?? elevation}, path ${JSON.stringify(path)}`,
  };
}
