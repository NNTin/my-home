import type { LivePose, LiveQuality } from '@my-home/shared/live';
import type { TrackedPose } from './trajectory-types';

export const LOST_AFTER_MS = 2_000;
export const LIMITED_AFTER_MS = 10_000;
const MOVE_M = 0.03;
const TURN_RAD = (2 * Math.PI) / 180;
const CONFIDENCE_STEP = 0.05;

export interface Tracked {
  position: TrackedPose | null;
  checked: boolean;
  steady: boolean;
  score: number | null;
}

export interface Floor {
  y: number;
  levelId?: string | undefined;
}

export interface TrackedReading {
  pose: LivePose;
  quality: LiveQuality;
}

const turn = (a: number | undefined, b: number | undefined) =>
  a === undefined || b === undefined
    ? Number(a !== b) * Math.PI
    : Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function confidenceOf(score: number | null): Pick<LiveQuality, 'confidence'> {
  if (score === null) return {};
  const steps = Math.round(Math.min(1, Math.max(0, score)) / CONFIDENCE_STEP);
  return { confidence: Math.round(steps * CONFIDENCE_STEP * 100) / 100 };
}

export function readingOfTracked(
  { position, checked, steady, score }: Tracked,
  floor: Floor,
): TrackedReading | null {
  if (!position || position.status === 'start') return null;
  const good = position.status === 'tracking' && checked && steady;
  return {
    pose: {
      position: { x: position.x, y: floor.y, z: position.z },
      ...(position.yaw !== null && { yaw: position.yaw }),
      ...(floor.levelId !== undefined && { levelId: floor.levelId }),
    },
    quality: { state: good ? 'tracking' : 'limited', ...confidenceOf(score) },
  };
}

const settled = (a: TrackedReading, b: TrackedReading) =>
  a.quality.state === b.quality.state &&
  a.quality.confidence === b.quality.confidence &&
  a.pose.levelId === b.pose.levelId &&
  Math.hypot(a.pose.position.x - b.pose.position.x, a.pose.position.z - b.pose.position.z) <
    MOVE_M &&
  turn(a.pose.yaw, b.pose.yaw) < TURN_RAD;

export class LivePoseSource {
  private sent: TrackedReading | null = null;
  private seenAt = -Infinity;
  private goodAt = -Infinity;
  private shown = false;

  constructor(private readonly floor: Floor) {}

  read(now: number, tracked: Tracked): TrackedReading | null {
    const fresh = readingOfTracked(tracked, this.floor);
    if (fresh) this.seenAt = now;
    if (fresh?.quality.state === 'tracking') {
      this.goodAt = now;
      this.shown = true;
    }
    const lost = now - this.seenAt > LOST_AFTER_MS || now - this.goodAt > LIMITED_AFTER_MS;
    if (lost) this.shown = false;
    if (!this.shown || !this.sent) {
      this.sent = this.shown ? fresh : null;
      return this.sent;
    }
    const next: TrackedReading = fresh ?? {
      pose: this.sent.pose,
      quality: { ...this.sent.quality, state: 'limited' },
    };
    if (!settled(this.sent, next)) this.sent = next;
    return this.sent;
  }
}
