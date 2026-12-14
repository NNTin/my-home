import type { ActorState } from '@my-home/shared';
import type { RestClip, Touch } from './walking/posture';
import type { ModelRow } from './assets';

export const CROSS_FADE_SECONDS = 0.14;

export interface Motion {
  state: ActorState;
  speed: number;
  distance: number;
  progress: number;
  clip?: RestClip;
  reaction?: Pick<Touch, 'ear' | 'lean' | 'side'>;
}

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

export function clipTime(
  clip: { seconds: number; loop: boolean; strideMetres?: number },
  motion: Pick<Motion, 'distance' | 'progress'>,
): number | undefined {
  if (clip.strideMetres)
    return ((motion.distance % clip.strideMetres) / clip.strideMetres) * clip.seconds;
  return clip.loop ? undefined : motion.progress * clip.seconds;
}
