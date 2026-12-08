import type { PlanTransform } from './frame';
import type { Feature } from './walk-evidence-features';
import {
  MAX_SHIFT_M,
  MAX_TURN,
  readFeatures,
  refine,
  toPlan,
  withoutFurniture,
  type EvidencePass,
  type FeatureReading,
} from './walk-evidence';

export const CONTROL_LIMIT_M = 0.04;

export interface PassReading {
  walk: string;
  index: number;
  fromMs: number;
  toMs: number;
  views: number;
  shiftM: number;
  turn: number;
  noiseM: number | null;
  usable: boolean;
  reason: string | null;
  features: FeatureReading[];
}

const cm = (metres: number) => `${(metres * 100).toFixed(1)} cm`;

export function qualifies(reading: FeatureReading) {
  if (reading.views < 3) return false;
  if (reading.kind === 'jamb') return reading.coverageM >= 0.045 && reading.spreadM <= 0.06;
  return reading.separationM >= 0.25 && reading.coverageM >= 0.4 && reading.spreadM <= 0.1;
}

function controlVerdict(features: readonly FeatureReading[]) {
  const controls = features.filter((f) => f.kind === 'face' && f.exterior && qualifies(f));
  if (!controls.length)
    return { noiseM: null, reason: 'no exterior wall seen well enough to check the alignment' };
  const noiseM = Math.max(...controls.map(({ offsetM }) => Math.abs(offsetM)));
  if (noiseM > CONTROL_LIMIT_M) {
    const worst = controls.find(({ offsetM }) => Math.abs(offsetM) === noiseM);
    return {
      noiseM,
      reason: `exterior wall ${worst?.key ?? ''} reads ${cm(worst?.offsetM ?? noiseM)}, alignment not good enough`,
    };
  }
  return { noiseM, reason: null };
}

function measured(
  features: readonly Feature[],
  views: Parameters<typeof readFeatures>[1],
  plan: PlanTransform,
) {
  const seen = readFeatures(features, views, plan);
  const controls = [...new Set(seen.filter((f) => f.exterior).map(({ wallId }) => wallId))];
  const checked = controls.flatMap((wallId) => {
    const own = refine(features, views, plan, wallId) ?? plan;
    return readFeatures(features, views, own, (feature) => feature.wallId === wallId);
  });
  return [...seen.filter((f) => !f.exterior), ...checked];
}

function unusable(
  pass: EvidencePass,
  reason: string,
  extra: Partial<PassReading> = {},
): PassReading {
  return {
    walk: pass.walk,
    index: pass.index,
    fromMs: pass.views[0]?.t ?? 0,
    toMs: pass.views.at(-1)?.t ?? 0,
    views: pass.views.length,
    shiftM: 0,
    turn: 0,
    noiseM: null,
    usable: false,
    reason,
    features: [],
    ...extra,
  };
}

export function readPass(
  features: readonly Feature[],
  furniture: Parameters<typeof withoutFurniture>[1],
  pass: EvidencePass,
): PassReading {
  const live = pass.views.at(-1)?.plan;
  if (!live) return unusable(pass, 'no views');
  const views = withoutFurniture(pass, furniture, live);
  const plan = refine(features, views, live);
  if (!plan) return unusable(pass, 'too few wall points to refine the alignment');
  const centre = toPlan(
    live,
    pass.views[Math.floor(pass.views.length / 2)]?.origin ?? { x: 0, z: 0 },
  );
  const moved = toPlan(
    plan,
    pass.views[Math.floor(pass.views.length / 2)]?.origin ?? { x: 0, z: 0 },
  );
  const shiftM = Math.hypot(moved.x - centre.x, moved.z - centre.z);
  const turn = Math.abs(Math.atan2(Math.sin(plan.yaw - live.yaw), Math.cos(plan.yaw - live.yaw)));
  if (shiftM > MAX_SHIFT_M || turn > MAX_TURN)
    return unusable(pass, `the refined alignment moved ${cm(shiftM)} from the live fix`, {
      shiftM,
      turn,
    });
  const read = measured(features, views, plan);
  const verdict = controlVerdict(read);
  return {
    ...unusable(pass, verdict.reason ?? '', { shiftM, turn, features: read }),
    noiseM: verdict.noiseM,
    usable: verdict.reason === null,
    reason: verdict.reason,
  };
}
