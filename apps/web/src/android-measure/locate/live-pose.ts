import {
  LIVE_DEVICE_MAX_HEIGHT,
  type LiveDevice,
  type LivePose,
  type LiveQuality,
} from '@my-home/shared/live';
import { MAX_PITCH } from '../../walk/figure';
import type { TrackedPose } from './trajectory-types';

export const LOST_AFTER_MS = 2_000;
export const LIMITED_AFTER_MS = 10_000;
const MOVE_M = 0.03;
const TURN_RAD = (2 * Math.PI) / 180;
const CONFIDENCE_STEP = 0.05;
const HEIGHT_M = 0.03;
const CM = 100;
const MILLIRAD = 1000;

export interface Tracked {
  position: TrackedPose | null;
  checked: boolean;
  steady: boolean;
  score: number | null;
  device?: LiveDevice | null;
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

const rounded = (value: number, steps: number) => Math.round(value * steps) / steps + 0;
const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function deviceOf(matrix: ArrayLike<number>, floorY: number): LiveDevice | null {
  const { 1: rightY, 5: upY, 9: backY, 13: y } = matrix;
  if (rightY === undefined || upY === undefined || backY === undefined || y === undefined)
    return null;
  if (![rightY, upY, backY, y, floorY].every(Number.isFinite)) return null;
  return {
    height: rounded(within(y - floorY, 0, LIVE_DEVICE_MAX_HEIGHT), CM),
    pitch: rounded(Math.asin(within(-backY, -1, 1)), MILLIRAD),
    roll: rounded(Math.atan2(rightY, upY), MILLIRAD),
  };
}

export function trackedFigure<F extends { x: number; z: number; yaw: number; pitch: number }>(
  start: F,
  at: Pick<TrackedPose, 'x' | 'z' | 'yaw'>,
  device: Pick<LiveDevice, 'pitch'> | null,
): F {
  return {
    ...start,
    x: at.x,
    z: at.z,
    yaw: at.yaw ?? start.yaw,
    pitch: device ? within(device.pitch, -MAX_PITCH, MAX_PITCH) : start.pitch,
  };
}

export function readingOfTracked(
  { position, checked, steady, score, device }: Tracked,
  floor: Floor,
): TrackedReading | null {
  if (!position || position.status === 'start') return null;
  const good = position.status === 'tracking' && checked && steady;
  return {
    pose: {
      position: { x: position.x, y: floor.y, z: position.z },
      ...(position.yaw !== null && { yaw: position.yaw }),
      ...(floor.levelId !== undefined && { levelId: floor.levelId }),
      ...(device && { device }),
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
  turn(a.pose.yaw, b.pose.yaw) < TURN_RAD &&
  Math.abs((a.pose.device?.height ?? 0) - (b.pose.device?.height ?? 0)) < HEIGHT_M &&
  turn(a.pose.device?.pitch, b.pose.device?.pitch) < TURN_RAD &&
  turn(a.pose.device?.roll, b.pose.device?.roll) < TURN_RAD;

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
