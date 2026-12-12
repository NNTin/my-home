import type { ActorState } from '@my-home/shared';
import type { ModelRow } from './assets';

export const CROSS_FADE_SECONDS = 0.2;

export interface Playing {
  pose: string;
  clip: string | undefined;
}

export function playingFor(row: Pick<ModelRow, 'states' | 'poses'>, state: ActorState): Playing {
  const named = row.states[state] ?? row.states.idle;
  const pose = named && row.poses[named.pose] ? named.pose : Object.keys(row.poses)[0];
  if (pose === undefined) throw new Error('a model without a pose');
  return { pose, clip: named?.pose === pose ? named.clip : undefined };
}

export function timeScale(
  clip: { seconds: number; strideMetres?: number } | undefined,
  speed: number,
): number {
  if (!clip?.strideMetres) return 1;
  return Math.max(0, speed) / (clip.strideMetres / clip.seconds);
}
