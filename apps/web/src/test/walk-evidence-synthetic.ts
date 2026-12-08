import { rotate, type HomeModel } from '@my-home/shared';
import { resolveLayout, type LayoutOperation } from '@my-home/shared/layout';
import type { PlanTransform } from '../android-measure/locate/frame';
import { featuresOf, type Feature } from '../android-measure/locate/walk-evidence-features';
import type { EvidencePass, EvidenceView } from '../android-measure/locate/walk-evidence';
import { mockHome } from './fixtures';

export const LEVEL = 'souterrain';
export const PLAN: PlanTransform = { yaw: 0.7, tx: 1.2, tz: -0.4, ty: 0 };
const HEIGHTS = [1.25, 1.5, 1.75, 2.0];

export function truth(operations: LayoutOperation[]): HomeModel {
  const result = resolveLayout(mockHome, operations);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.after;
}

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32 - 0.5;
  };
}

function hitDistance(feature: Feature, o: { x: number; z: number }, dir: { x: number; z: number }) {
  const facing = dir.x * feature.n.x + dir.z * feature.n.z;
  if (facing >= -1e-6) return null;
  const den = dir.x * feature.d.z - dir.z * feature.d.x;
  if (Math.abs(den) < 1e-9) return null;
  const ax = feature.a.x - o.x;
  const az = feature.a.z - o.z;
  const t = (ax * feature.d.z - az * feature.d.x) / den;
  const u = (ax * dir.z - az * dir.x) / den;
  return t > 0.2 && u >= 0 && u <= feature.length ? t : null;
}

interface Shot {
  x: number;
  z: number;
  heading: number;
}

function view(
  world: Feature[],
  shot: Shot,
  t: number,
  noise: () => number,
  scale: number,
): EvidenceView {
  const points: EvidenceView['points'] = [];
  for (let i = 0; i < 240; i++) {
    const angle = shot.heading + (i / 239 - 0.5) * (Math.PI / 3);
    const dir = { x: Math.sin(angle), z: -Math.cos(angle) };
    for (const h of HEIGHTS) {
      let best = Infinity;
      for (const f of world) {
        if (h < f.low || h > f.high) continue;
        best = Math.min(best, hitDistance(f, shot, dir) ?? Infinity);
      }
      if (best > 6) continue;
      const range = best * scale + noise() * 0.03;
      const home = { x: shot.x + dir.x * range, z: shot.z + dir.z * range };
      const [x, z] = rotate([home.x - PLAN.tx, home.z - PLAN.tz], -PLAN.yaw);
      points.push({ x, z, h });
    }
  }
  const [ox, oz] = rotate([shot.x - PLAN.tx, shot.z - PLAN.tz], -PLAN.yaw);
  return {
    t,
    origin: { x: ox, z: oz },
    points,
    plan: { ...PLAN, tx: PLAN.tx + 0.08, yaw: PLAN.yaw + 0.02 },
  };
}

export function walkThrough(world: HomeModel, walk: string, seed: number, scale = 1): EvidencePass {
  const features = featuresOf(world, LEVEL);
  const noise = random(seed);
  const shots: Shot[] = [];
  for (let k = 0; k < 48; k++) {
    const f = k / 47;
    shots.push({
      x: -3.6 + 1.6 * f + 0.1 * noise(),
      z: -2.6 + 1.4 * f,
      heading: f * 2 * Math.PI + seed * 0.2,
    });
  }
  for (let k = 0; k < 16; k++)
    shots.push({
      x: -2.2 + 0.05 * k,
      z: -1.6 + 0.08 * k,
      heading: Math.PI / 2 + ((k % 8) - 4) * 0.09,
    });
  return {
    walk,
    index: 0,
    views: shots.map((shot, k) => view(features, shot, k * 250, noise, scale)),
  };
}
