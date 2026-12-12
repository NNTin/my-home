import type { PhotoPose, PhotoPoseChange } from '@my-home/shared';
import { z } from 'zod';
import { UsageError } from '../../my-home-environments/src/exit';

export function roundAway(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

function tenths(radians: number): number {
  return roundAway(((radians * 180) / Math.PI) * 10) / 10;
}

function hundredths(metres: number): number {
  return roundAway(metres * 100) / 100;
}

function heading(yaw: number): number {
  const degrees = tenths(-yaw);
  return Math.round((degrees - 360 * Math.floor(degrees / 360)) * 10) / 10;
}

export function poseLine(pose: PhotoPose): string {
  const fovH = pose.fovH ? `${tenths(pose.fovH)}°` : '-';
  return `x ${hundredths(pose.position.x)} z ${hundredths(pose.position.z)} heading ${heading(pose.yaw)}° pitch ${tenths(pose.pitch)}° fovH ${fovH}`;
}

export function shortLine(pose: PhotoPose): string {
  const fovH = pose.fovH ? String(tenths(pose.fovH)) : '-';
  return `x ${hundredths(pose.position.x)} z ${hundredths(pose.position.z)} h ${heading(pose.yaw)} p ${tenths(pose.pitch)} f ${fovH}`;
}

export function historyLine(change: PhotoPoseChange): string {
  return [
    change.at,
    change.actor,
    `${shortLine(change.before)} -> ${shortLine(change.after)}`,
    change.reason ?? (change.undoesId ? 'undo' : ''),
    change.canUndo ? 'can undo' : '',
    change.id,
  ].join('\t');
}

const NUMBER = /^-?[0-9]+([.][0-9]+)?$/;

export function numberOf(option: string, value: string | undefined): number {
  if (value === undefined || !NUMBER.test(value))
    throw new UsageError(`${option} needs a number, not '${value ?? ''}'`);
  return Number(value);
}

export function radians(degrees: number, sign = 1): number {
  return Number(((sign * degrees * Math.PI) / 180).toFixed(6));
}

const Given = z.object({
  yaw: z.number().optional(),
  pitch: z.number().optional(),
  fovH: z.number().optional(),
});
export type Given = z.infer<typeof Given>;

export function poseFrom(value: unknown): Given | null {
  const root = value as { camera?: { pose?: unknown }; pose?: unknown } | null;
  const pose = root?.camera?.pose ?? root?.pose ?? value;
  if (!pose || typeof pose !== 'object') return null;
  const picked = Object.fromEntries(
    Object.entries(pose as Record<string, unknown>).filter(
      ([key, inner]) =>
        ['yaw', 'pitch', 'fovH'].includes(key) && inner !== null && inner !== undefined,
    ),
  );
  const parsed = Given.safeParse(picked);
  return parsed.success && Object.keys(parsed.data).length ? parsed.data : null;
}

export interface Move {
  readonly x: number | null;
  readonly z: number | null;
}

export function nextPose(current: PhotoPose, given: Given, move: Move): PhotoPose {
  const merged = {
    ...current,
    ...(given.yaw !== undefined && { yaw: given.yaw }),
    ...(given.pitch !== undefined && { pitch: given.pitch }),
    ...(given.fovH !== undefined && { fovH: given.fovH }),
  };
  return {
    ...merged,
    yaw: Math.atan2(Math.sin(merged.yaw), Math.cos(merged.yaw)),
    position: {
      ...current.position,
      ...(move.x !== null ? { x: move.x } : {}),
      ...(move.z !== null ? { z: move.z } : {}),
    },
  };
}

export function poseIsValid(pose: PhotoPose): boolean {
  return (
    Math.abs(pose.pitch) <= Math.PI / 2 &&
    (pose.fovH === undefined || (pose.fovH > 0 && pose.fovH < Math.PI))
  );
}
