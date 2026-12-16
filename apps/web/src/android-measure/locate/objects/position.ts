import { Matrix4, Vector3, Vector4 } from 'three';
import { toHome, type PlanTransform } from '../frame';
import type { DepthSampler } from '../points';
import type { Box } from './types';

export interface PictureFrame {
  projection: ArrayLike<number>;
  transform: ArrayLike<number>;
  floorY: number;
  plan: PlanTransform;
  depth: DepthSampler | null;
}

export interface Placed {
  x: number;
  z: number;
  rangeM: number;
  how: 'depth' | 'floor';
  raised: boolean;
  heightM: number;
}

const GRID = 9;
const INSET = 0.15;
const RANGE_NEAR_M = 0.3;
const RANGE_FAR_M = 6;
const FLOOR_SKIN_M = 0.05;
const CEILING_M = 2.2;
const GROUP_DEPTH_M = 0.5;
const GROUP_SHARE = 0.2;
const GROUP_LEAST = 6;
const CUT_EDGE = 0.02;
const AGREE_M = 0.6;
const AGREE_SHARE = 0.3;
const LOW_SHARE = 0.1;
const RAISED_M = 0.3;

interface Sample {
  x: number;
  z: number;
  range: number;
  above: number;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const low = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * LOW_SHARE)] ?? 0;
};

function camera({ projection, transform }: PictureFrame) {
  const inverse = new Matrix4().fromArray(Array.from(projection)).invert();
  const pose = new Matrix4().fromArray(Array.from(transform));
  const eye = new Vector3().setFromMatrixPosition(pose);
  const near = new Vector4();
  const through = (u: number, v: number) => {
    near.set(2 * u - 1, 1 - 2 * v, -1, 1).applyMatrix4(inverse);
    return new Vector3(near.x / near.w, near.y / near.w, near.z / near.w);
  };
  return { pose, eye, through };
}

function bodySamples([x, y, width, height]: Box, frame: PictureFrame): Sample[] {
  const { depth, floorY } = frame;
  if (!depth) return [];
  const { pose, eye, through } = camera(frame);
  const samples: Sample[] = [];
  for (let row = 0; row < GRID; row++)
    for (let column = 0; column < GRID; column++) {
      const u = x + width * (INSET + ((1 - 2 * INSET) * column) / (GRID - 1));
      const v = y + height * (INSET + ((1 - 2 * INSET) * row) / (GRID - 1));
      const metres = depth.depthAt(u, v);
      if (metres === null || !Number.isFinite(metres) || metres <= 0) continue;
      const local = through(u, v);
      const point = local.multiplyScalar(metres / -local.z).applyMatrix4(pose);
      const above = point.y - floorY;
      if (above < FLOOR_SKIN_M || above > CEILING_M) continue;
      const range = Math.hypot(point.x - eye.x, point.z - eye.z);
      if (range >= RANGE_NEAR_M && range <= RANGE_FAR_M)
        samples.push({ x: point.x, z: point.z, range, above });
    }
  return samples;
}

function nearestGroup(samples: Sample[]): Sample | null {
  const sorted = [...samples].sort((a, b) => a.range - b.range);
  const least = Math.max(GROUP_LEAST, Math.ceil(sorted.length * GROUP_SHARE));
  for (const [from, first] of sorted.entries()) {
    if (sorted.length - from < least) return null;
    const group = sorted.slice(from).filter(({ range }) => range <= first.range + GROUP_DEPTH_M);
    if (group.length < least) continue;
    return {
      x: median(group.map((sample) => sample.x)),
      z: median(group.map((sample) => sample.z)),
      range: median(group.map((sample) => sample.range)),
      above: low(group.map((sample) => sample.above)),
    };
  }
  return null;
}

function floorUnder([x, y, width, height]: Box, frame: PictureFrame): Sample | null {
  const bottom = y + height;
  if (bottom >= 1 - CUT_EDGE) return null;
  const { pose, eye, through } = camera(frame);
  const direction = through(x + width / 2, bottom)
    .normalize()
    .transformDirection(pose);
  if (direction.y >= -0.05) return null;
  const along = (frame.floorY - eye.y) / direction.y;
  const point = eye.clone().addScaledVector(direction, along);
  const range = Math.hypot(point.x - eye.x, point.z - eye.z);
  return range <= RANGE_FAR_M ? { x: point.x, z: point.z, range, above: 0 } : null;
}

export function placeBox(box: Box, frame: PictureFrame, cut = false): Placed | null {
  const body = nearestGroup(bodySamples(box, frame));
  const floor = cut ? null : floorUnder(box, frame);
  const slack = (range: number) => Math.max(AGREE_M, AGREE_SHARE * range);
  const behind = body && floor && body.range - floor.range > slack(floor.range);
  const chosen = body && !behind ? body : floor;
  if (!chosen) return null;
  const how = chosen === body ? 'depth' : 'floor';
  const raised =
    how === 'depth' &&
    ((!!floor && floor.range - chosen.range > slack(chosen.range)) || chosen.above >= RAISED_M);
  const at = toHome(frame.plan, chosen.x, frame.floorY, chosen.z);
  const heightM = raised ? chosen.above : 0;
  return { x: at.x, z: at.z, rangeM: chosen.range, how, raised, heightM };
}
