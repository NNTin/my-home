import { rotate } from '@my-home/shared';
import type { PlanTransform } from './frame';
import type { PlanPoint } from './match';
import { wallPoints, type DepthSampler } from './points';
import { BAND, blocked, type Feature } from './walk-evidence-features';

export const VIEW_MS = 250;
const QUIET_MS = 1000;
const MIN_PASS_VIEWS = 20;
const MIN_PASS_MS = 8000;
const GATES = [0.45, 0.35, 0.25, 0.18, 0.12, 0.12, 0.12];
const HUBER_M = 0.04;
const INTERIOR_WEIGHT = 0.05;
const FIT_POINTS = 160;
const READ_GATE_M = 0.3;
const RIVAL_M = 0.05;
const VIEW_POINTS = 6;
const JAMB_EDGE_M = 0.025;
export const MAX_SHIFT_M = 0.4;
export const MAX_TURN = (10 * Math.PI) / 180;

export interface EvidencePoint extends PlanPoint {
  h: number;
}

export interface EvidenceView {
  t: number;
  origin: PlanPoint;
  points: EvidencePoint[];
  plan: PlanTransform;
}

export interface EvidencePass {
  walk: string;
  index: number;
  views: EvidenceView[];
}

const home = (plan: PlanTransform, p: PlanPoint): PlanPoint => {
  const [x, z] = rotate([p.x, p.z], plan.yaw);
  return { x: x + plan.tx, z: z + plan.tz };
};

const POINT_STEP = 3;

export function evidencePoints(
  sampler: DepthSampler,
  projection: ArrayLike<number>,
  transform: ArrayLike<number>,
  floorY: number,
): EvidencePoint[] {
  return wallPoints(sampler, projection, transform, floorY, POINT_STEP)
    .map(({ x, y, z }) => ({ x, z, h: y - floorY }))
    .filter(({ h }) => h >= BAND.low && h <= BAND.high);
}

export class PassCollector {
  readonly passes: EvidencePass[] = [];
  private views: EvidenceView[] = [];
  private quietUntil = -Infinity;

  constructor(readonly walk: string) {}

  wants(t: number) {
    const last = this.views.at(-1);
    return t >= this.quietUntil && (!last || t - last.t >= VIEW_MS);
  }

  add(view: EvidenceView | null) {
    if (!view) return this.end();
    if (view.t >= this.quietUntil) this.views.push(view);
  }

  end(t?: number) {
    const views = this.views;
    this.views = [];
    if (t !== undefined) this.quietUntil = t + QUIET_MS;
    const first = views[0];
    const last = views.at(-1);
    if (!first || !last || views.length < MIN_PASS_VIEWS || last.t - first.t < MIN_PASS_MS) return;
    this.passes.push({ walk: this.walk, index: this.passes.length, views });
  }
}

interface Hit {
  feature: Feature;
  r: number;
  along: number;
}

function hitOn(feature: Feature, origin: PlanPoint, p: EvidencePoint, gate: number) {
  if (p.h < feature.low || p.h > feature.high) return null;
  const lx = p.x - feature.a.x;
  const lz = p.z - feature.a.z;
  const r = lx * feature.n.x + lz * feature.n.z;
  if (Math.abs(r) > gate) return null;
  const along = lx * feature.d.x + lz * feature.d.z;
  const edge = feature.kind === 'jamb' ? JAMB_EDGE_M : 0;
  if (along < edge || along > feature.length - edge) return null;
  const seen = (origin.x - feature.a.x) * feature.n.x + (origin.z - feature.a.z) * feature.n.z;
  return seen - r > 0.1 ? { feature, r, along } : null;
}

export function assign(
  features: readonly Feature[],
  origin: PlanPoint,
  p: EvidencePoint,
  gate: number,
) {
  let best: Hit | null = null;
  let rival = Infinity;
  for (const feature of features) {
    const hit = hitOn(feature, origin, p, gate);
    if (!hit) continue;
    if (!best || Math.abs(hit.r) < Math.abs(best.r)) {
      if (best && best.feature.key !== hit.feature.key) rival = Math.abs(best.r);
      best = hit;
    } else if (hit.feature.key !== best.feature.key) rival = Math.min(rival, Math.abs(hit.r));
  }
  return best && rival - Math.abs(best.r) > RIVAL_M ? best : null;
}

type Row = { n: PlanPoint; r: number; q: PlanPoint; weight: number };

function solve(rows: readonly Row[], centre: PlanPoint) {
  const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const b = [0, 0, 0];
  for (const { n, r, q, weight } of rows) {
    const J = [n.x, n.z, n.x * (q.z - centre.z) - n.z * (q.x - centre.x)];
    const w = weight * (Math.abs(r) <= HUBER_M ? 1 : HUBER_M / Math.abs(r));
    for (let i = 0; i < 3; i++) {
      b[i] = (b[i] ?? 0) - w * (J[i] ?? 0) * r;
      for (let k = 0; k < 3; k++)
        A[i * 3 + k] = (A[i * 3 + k] ?? 0) + w * (J[i] ?? 0) * (J[k] ?? 0);
    }
  }
  const det = (c: readonly number[]) =>
    (c[0] ?? 0) * ((c[4] ?? 0) * (c[8] ?? 0) - (c[5] ?? 0) * (c[7] ?? 0)) -
    (c[1] ?? 0) * ((c[3] ?? 0) * (c[8] ?? 0) - (c[5] ?? 0) * (c[6] ?? 0)) +
    (c[2] ?? 0) * ((c[3] ?? 0) * (c[7] ?? 0) - (c[4] ?? 0) * (c[6] ?? 0));
  const whole = det(A);
  if (Math.abs(whole) < 1e-9) return null;
  return [0, 1, 2].map(
    (col) => det(A.map((v, i) => (i % 3 === col ? (b[Math.floor(i / 3)] ?? 0) : v))) / whole,
  );
}

export function refine(
  features: readonly Feature[],
  views: readonly EvidenceView[],
  start: PlanTransform,
  leftOut?: string,
): PlanTransform | null {
  let plan = start;
  for (const gate of GATES) {
    const rows: Row[] = [];
    for (const view of views) {
      const origin = home(plan, view.origin);
      const stride = Math.max(1, Math.ceil(view.points.length / FIT_POINTS));
      for (let i = 0; i < view.points.length; i += stride) {
        const p = view.points[i];
        if (!p) continue;
        const q = { ...home(plan, p), h: p.h };
        const hit = assign(features, origin, q, gate);
        if (!hit || hit.feature.wallId === leftOut) continue;
        const weight = hit.feature.exterior ? 1 : INTERIOR_WEIGHT;
        rows.push({ n: hit.feature.n, r: hit.r, q, weight });
      }
    }
    if (rows.length < 100) return null;
    const total = rows.reduce((sum, { weight }) => sum + weight, 0);
    const centre = {
      x: rows.reduce((sum, { q, weight }) => sum + q.x * weight, 0) / total,
      z: rows.reduce((sum, { q, weight }) => sum + q.z * weight, 0) / total,
    };
    const step = solve(rows, centre);
    if (!step) return null;
    const [dx = 0, dz = 0, turn = 0] = step;
    const [rx, rz] = rotate([plan.tx - centre.x, plan.tz - centre.z], turn);
    plan = { ...plan, yaw: plan.yaw + turn, tx: centre.x + rx + dx, tz: centre.z + rz + dz };
  }
  return plan;
}

export interface FeatureReading {
  key: string;
  kind: Feature['kind'];
  wallId: string;
  openingId?: string;
  side: 1 | -1;
  exterior: boolean;
  offsetM: number;
  spreadM: number;
  views: number;
  coverageM: number;
  separationM: number;
}

const quantile = (sorted: readonly number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

interface PerView {
  values: number[];
  from: number;
  to: number;
  origins: PlanPoint[];
}

export function readFeatures(
  features: readonly Feature[],
  views: readonly EvidenceView[],
  plan: PlanTransform,
  only?: (feature: Feature) => boolean,
): FeatureReading[] {
  const per = new Map<string, PerView>();
  for (const view of views) {
    const origin = home(plan, view.origin);
    const hits = new Map<string, Hit[]>();
    for (const p of view.points) {
      const hit = assign(features, origin, { ...home(plan, p), h: p.h }, READ_GATE_M);
      if (!hit || (only && !only(hit.feature))) continue;
      hits.set(hit.feature.key, [...(hits.get(hit.feature.key) ?? []), hit]);
    }
    for (const [key, group] of hits) {
      if (group.length < VIEW_POINTS) continue;
      const rs = group.map(({ r }) => r).sort((a, b) => a - b);
      const entry = per.get(key) ?? { values: [], from: Infinity, to: -Infinity, origins: [] };
      entry.values.push(quantile(rs, 0.5));
      for (const { along } of group) {
        entry.from = Math.min(entry.from, along);
        entry.to = Math.max(entry.to, along);
      }
      entry.origins.push(origin);
      per.set(key, entry);
    }
  }
  return [...per].flatMap(([key, entry]) => {
    const feature = features.find((f) => f.key === key);
    if (!feature) return [];
    const sorted = [...entry.values].sort((a, b) => a - b);
    const separationM = Math.max(
      0,
      ...entry.origins.flatMap((a) => entry.origins.map((b) => Math.hypot(a.x - b.x, a.z - b.z))),
    );
    return [
      {
        key,
        kind: feature.kind,
        wallId: feature.wallId,
        ...(feature.openingId ? { openingId: feature.openingId } : {}),
        side: feature.side,
        exterior: feature.exterior,
        offsetM: quantile(sorted, 0.5),
        spreadM: quantile(sorted, 0.9) - quantile(sorted, 0.1),
        views: sorted.length,
        coverageM: entry.to - entry.from,
        separationM,
      },
    ];
  });
}

export function withoutFurniture(
  pass: EvidencePass,
  furniture: Parameters<typeof blocked>[0],
  plan: PlanTransform,
): EvidenceView[] {
  return pass.views.map((view) => ({
    ...view,
    points: view.points.filter((p) => !blocked(furniture, home(plan, p))),
  }));
}

export { home as toPlan };
