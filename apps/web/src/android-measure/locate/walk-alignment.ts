import { angleDiff, normalizeAngle, rotate } from '@my-home/shared';
import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import { separation } from './trajectory-views';

const DEG = Math.PI / 180;
const MIN_BLEND_MS = 240;
const MAX_BLEND_MS = 950;

interface Adjustment {
  at: number;
  durationMs: number;
  distanceM: number;
  turnDeg: number;
  kind: 'start' | 'first fix' | 'tracking' | 'recovery';
}

interface Blend {
  from: PlanTransform;
  to: PlanTransform;
  pivot: PlanPoint;
  at: number;
  durationMs: number;
}

export class WalkAlignment {
  private target: PlanTransform | null = null;
  private blend: Blend | null = null;
  private held = false;
  private waiting: { to: PlanTransform; pivot: PlanPoint; kind: Adjustment['kind'] } | null = null;

  clear() {
    this.target = null;
    this.blend = null;
    this.waiting = null;
  }

  get pending(): boolean {
    return this.waiting !== null;
  }

  hold(on: boolean, now: number) {
    this.held = on;
    const waiting = this.waiting;
    if (on || !waiting) return;
    this.waiting = null;
    this.accept(waiting.to, waiting.pivot, now, waiting.kind);
  }

  at(now: number): PlanTransform | null {
    const blend = this.blend;
    if (!blend || now >= blend.at + blend.durationMs) return this.target;
    const t = Math.max(0, (now - blend.at) / blend.durationMs);
    const share = t * t * (3 - 2 * t);
    const { from, to, pivot } = blend;
    const a = toHome(from, pivot.x, 0, pivot.z);
    const b = toHome(to, pivot.x, 0, pivot.z);
    const yaw = normalizeAngle(from.yaw + share * angleDiff(to.yaw, from.yaw));
    const [x, z] = rotate([pivot.x, pivot.z], yaw);
    return {
      yaw,
      tx: a.x + share * (b.x - a.x) - x,
      tz: a.z + share * (b.z - a.z) - z,
      ty: to.ty,
    };
  }

  accept(to: PlanTransform, pivot: PlanPoint, now: number, kind: Adjustment['kind']): Adjustment {
    const from = this.at(now);
    if (this.held && from) {
      this.waiting = { to, pivot, kind };
      return { at: now, durationMs: 0, distanceM: 0, turnDeg: 0, kind };
    }
    this.target = to;
    this.blend = null;
    if (!from) return { at: now, durationMs: 0, distanceM: 0, turnDeg: 0, kind };
    const distanceM = separation(
      toHome(from, pivot.x, 0, pivot.z),
      toHome(to, pivot.x, 0, pivot.z),
    );
    const turnDeg = angleDiff(to.yaw, from.yaw) / DEG;
    const durationMs = Math.min(
      MAX_BLEND_MS,
      Math.max(MIN_BLEND_MS, distanceM * 950, Math.abs(turnDeg) * 55),
    );
    if (kind !== 'recovery') this.blend = { from, to, pivot, at: now, durationMs };
    return { at: now, durationMs: this.blend ? durationMs : 0, distanceM, turnDeg, kind };
  }
}

export type AlignmentAdjustment = ReturnType<WalkAlignment['accept']>;
