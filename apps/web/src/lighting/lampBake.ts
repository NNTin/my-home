import type { Vec3 } from '../geom/types';
import {
  BAKE_CELL,
  beamShare,
  MAP_TEXEL,
  ROOM_BOUNDS_FADE,
  type Beam,
  type RoomBounds,
} from '../graphics/roomBounds';

const VOLUME_NEAR = BAKE_CELL / 2;
const MAP_NEAR = 0.1;

export interface BakeBox {
  id: string;
  min: Vec3;
  max: Vec3;
}

export interface BakeLamp {
  id: string;
  position: Vec3;
  color: Vec3;
  intensity: number;
  range: number;
  beam?: Beam | undefined;
  bounds?: readonly RoomBounds[] | undefined;
}

export interface BoxBake {
  nodes: Vec3;
  tile: [number, number];
  volume: Float32Array;
  floor: Float32Array;
  ceiling: Float32Array;
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const sub = ([ax, ay, az]: readonly number[], [bx, by, bz]: readonly number[]): Vec3 => [
  (ax ?? 0) - (bx ?? 0),
  (ay ?? 0) - (by ?? 0),
  (az ?? 0) - (bz ?? 0),
];

const largest = ([x, y, z]: Vec3) => Math.max(x, y, z);

export function boxShare(p: Vec3, { low, high }: RoomBounds): number {
  const beyond = Math.max(largest(sub(low, p)), largest(sub(p, high)), 0);
  return 1 - smoothstep(0, ROOM_BOUNDS_FADE, beyond);
}

export function roomShare(lamp: Pick<BakeLamp, 'bounds'>, p: Vec3): number {
  const [room, open] = lamp.bounds ?? [];
  return Math.max(room ? boxShare(p, room) : 1, open ? boxShare(p, open) : 0);
}

export function falloff(distance: number, range: number, near: number): number {
  const inverse = 1 / Math.max(distance * distance, near * near);
  if (range <= 0) return inverse;
  const cut = clamp(1 - (distance / range) ** 4, 0, 1);
  return inverse * cut * cut;
}

export interface LampAt {
  light: number;
  toLamp: Vec3;
}

export function lampAt(lamp: BakeLamp, p: Vec3, near: number): LampAt {
  const [dx, dy, dz] = sub(lamp.position, p);
  const distance = Math.hypot(dx, dy, dz) || 1e-6;
  const toLamp: Vec3 = [dx / distance, dy / distance, dz / distance];
  const share = roomShare(lamp, p);
  if (share <= 0) return { light: 0, toLamp };
  return { light: lamp.intensity * falloff(distance, lamp.range, near) * share, toLamp };
}

export const housing = (beam: Beam | undefined, up: number): number =>
  beam ? beam.residual * (1 - clamp(up, 0, 1)) : 1;

export const nodeCount = (size: number, step: number): number =>
  Math.max(2, Math.ceil(size / step - 1e-6) + 1);
export const texelCount = (size: number, step: number): number =>
  Math.max(1, Math.ceil(size / step - 1e-6));

const overlaps = ({ low, high }: RoomBounds, { min, max }: BakeBox) =>
  largest(sub(sub(low, [ROOM_BOUNDS_FADE, ROOM_BOUNDS_FADE, ROOM_BOUNDS_FADE]), max)) < 0 &&
  largest(
    sub(min, [high[0] + ROOM_BOUNDS_FADE, high[1] + ROOM_BOUNDS_FADE, high[2] + ROOM_BOUNDS_FADE]),
  ) < 0;

export function reaches(lamp: BakeLamp, box: BakeBox): boolean {
  const [x, y, z] = lamp.position;
  const nearest: Vec3 = [
    clamp(x, box.min[0], box.max[0]),
    clamp(y, box.min[1], box.max[1]),
    clamp(z, box.min[2], box.max[2]),
  ];
  const gap = Math.hypot(...sub(nearest, lamp.position));
  if (lamp.range > 0 && gap >= lamp.range) return false;
  const [room, open] = lamp.bounds ?? [];
  return !room || overlaps(room, box) || (open !== undefined && overlaps(open, box));
}

function addLight(target: Float32Array, at: number, color: Vec3, light: number): void {
  color.forEach((c, channel) => {
    target[at + channel] = (target[at + channel] ?? 0) + light * c;
  });
}

function addNode(volume: Float32Array, base: number, lamp: BakeLamp, p: Vec3): void {
  const { light, toLamp } = lampAt(lamp, p, VOLUME_NEAR);
  if (light <= 0) return;
  const beamed = light * beamShare(lamp.beam, toLamp[1]);
  lamp.color.forEach((c, channel) => {
    const at = base + channel * 4;
    const terms = [1 / 4, toLamp[0] / 2, toLamp[1] / 2, toLamp[2] / 2];
    terms.forEach((term, k) => {
      volume[at + k] = (volume[at + k] ?? 0) + beamed * c * term;
    });
  });
}

function bakeVolume(box: BakeBox, lamps: readonly BakeLamp[], [nx, ny, nz]: Vec3): Float32Array {
  const volume = new Float32Array(nx * ny * nz * 12);
  const [x0, y0, z0] = box.min;
  const [sx, sy, sz] = sub(box.max, box.min);
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const p: Vec3 = [
          x0 + (sx * x) / (nx - 1),
          y0 + (sy * y) / (ny - 1),
          z0 + (sz * z) / (nz - 1),
        ];
        const base = ((z * ny + y) * nx + x) * 12;
        for (const lamp of lamps) addNode(volume, base, lamp, p);
      }
  return volume;
}

function bakePlane(
  box: BakeBox,
  lamps: readonly BakeLamp[],
  [tx, tz]: [number, number],
  ceiling: boolean,
): Float32Array {
  const map = new Float32Array(tx * tz * 4);
  const y = ceiling ? box.max[1] : box.min[1];
  for (let z = 0; z < tz; z++)
    for (let x = 0; x < tx; x++) {
      const p: Vec3 = [box.min[0] + (x + 0.5) * MAP_TEXEL, y, box.min[2] + (z + 0.5) * MAP_TEXEL];
      const at = (z * tx + x) * 4;
      map[at + 3] = 1;
      for (const lamp of lamps) {
        const { light, toLamp } = lampAt(lamp, p, MAP_NEAR);
        const facing = ceiling ? -toLamp[1] : toLamp[1];
        if (light <= 0 || facing <= 0) continue;
        const beamed = ceiling ? housing(lamp.beam, facing) : beamShare(lamp.beam, toLamp[1]);
        addLight(map, at, lamp.color, light * beamed * facing);
      }
    }
  return map;
}

export function bakeBox(box: BakeBox, lamps: readonly BakeLamp[]): BoxBake {
  const [sx, sy, sz] = sub(box.max, box.min);
  const nodes: Vec3 = [
    nodeCount(sx, BAKE_CELL),
    nodeCount(sy, BAKE_CELL),
    nodeCount(sz, BAKE_CELL),
  ];
  const tile: [number, number] = [texelCount(sx, MAP_TEXEL), texelCount(sz, MAP_TEXEL)];
  const reaching = lamps.filter((lamp) => reaches(lamp, box));
  return {
    nodes,
    tile,
    volume: bakeVolume(box, reaching, nodes),
    floor: bakePlane(box, reaching, tile, false),
    ceiling: bakePlane(box, reaching, tile, true),
  };
}

export function boxKey(box: BakeBox, lamps: readonly BakeLamp[]): string {
  const reaching = lamps
    .filter((lamp) => reaches(lamp, box))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return JSON.stringify([box, reaching]);
}

function corner(at: number, count: number): [number, number] {
  const low = Math.min(Math.floor(at), count - 2);
  return [low, at - low];
}

export function sampleVolume(bake: BoxBake, box: BakeBox, p: Vec3, normal: Vec3): Vec3 {
  const [nx, ny, nz] = bake.nodes;
  const [px, py, pz] = sub(p, box.min);
  const [sx, sy, sz] = sub(box.max, box.min);
  const [lx, tx] = corner(clamp((px / sx) * (nx - 1), 0, nx - 1), nx);
  const [ly, ty] = corner(clamp((py / sy) * (ny - 1), 0, ny - 1), ny);
  const [lz, tz] = corner(clamp((pz / sz) * (nz - 1), 0, nz - 1), nz);
  const out: Vec3 = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    const [ox, oy, oz] = [k & 1, (k >> 1) & 1, (k >> 2) & 1];
    const weight = (ox ? tx : 1 - tx) * (oy ? ty : 1 - ty) * (oz ? tz : 1 - tz);
    const base = (((lz + oz) * ny + ly + oy) * nx + lx + ox) * 12;
    out.forEach((value, channel) => {
      const [a = 0, bx = 0, by = 0, bz = 0] = bake.volume.subarray(base + channel * 4);
      out[channel] = value + weight * (a + bx * normal[0] + by * normal[1] + bz * normal[2]);
    });
  }
  return [Math.max(0, out[0]), Math.max(0, out[1]), Math.max(0, out[2])];
}

export function sampleMap(bake: BoxBake, box: BakeBox, p: Vec3, ceiling: boolean): Vec3 {
  const [tx, tz] = bake.tile;
  const x = clamp(Math.floor((p[0] - box.min[0]) / MAP_TEXEL), 0, tx - 1);
  const z = clamp(Math.floor((p[2] - box.min[2]) / MAP_TEXEL), 0, tz - 1);
  const [r = 0, g = 0, b = 0] = (ceiling ? bake.ceiling : bake.floor).subarray((z * tx + x) * 4);
  return [r, g, b];
}
