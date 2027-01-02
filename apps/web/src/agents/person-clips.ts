import type { SpotActivity } from '@my-home/shared';
import type { ModelRow } from '../models/assets';
import type { ModelInstance } from '../models/instance';
import { LOOP_FPS, type FigureState } from './figure';

export const CHAIR_SEAT = 0.46;
export const DAYBED = 0.5;

export interface PersonPlay {
  clip: string;
  progress: number;
  lift: number;
  moving: boolean;
  looping: boolean;
}

export interface StateSince {
  state: FigureState;
  since: number;
  from: FigureState | undefined;
}

export interface PlayInput {
  state: FigureState;
  activity?: SpotActivity | undefined;
  walked?: number | undefined;
  now: number;
  since: StateSince;
  phase?: number | undefined;
}

type Clips = ModelRow['clips'];

const arrived = (from: FigureState | undefined) => from === 'walk' || from === 'leave';

export function nextSince(
  before: StateSince | undefined,
  state: FigureState,
  now: number,
): StateSince {
  if (before?.state === state) return before;
  return { state, since: now, from: before?.state };
}

export function phaseOf(entityId: string): number {
  let hash = 0;
  for (const char of entityId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % 1000) / 1000;
}

function seatedLoop(state: FigureState, activity: SpotActivity | undefined): string {
  if (state === 'type') return 'type';
  if (activity === 'read') return 'read';
  if (activity === 'meet') return 'meet';
  return 'sit-idle';
}

function liftOf(clips: Clips, clip: string, share = 1): number {
  const seat = clips[clip]?.seatMetres;
  if (seat === undefined) return 0;
  return ((clip === 'lie-down' ? DAYBED : CHAIR_SEAT) - seat) * share;
}

function once(clips: Clips, clip: string, elapsed: number): PersonPlay | undefined {
  const seconds = clips[clip]?.seconds;
  if (seconds === undefined || elapsed >= seconds) return undefined;
  const progress = Math.max(0, elapsed / seconds);
  const share = clip === 'sit-down' ? progress : 1;
  return { clip, progress, lift: liftOf(clips, clip, share), moving: true, looping: false };
}

function held(clips: Clips, clip: string, progress = 0): PersonPlay {
  return { clip, progress, lift: liftOf(clips, clip), moving: false, looping: false };
}

function looped(clips: Clips, clip: string, now: number, phase: number): PersonPlay {
  const seconds = clips[clip]?.seconds ?? 1;
  const frame = Math.floor((now / 1000) * LOOP_FPS) / LOOP_FPS;
  const progress = (((frame / seconds + phase) % 1) + 1) % 1;
  return { clip, progress, lift: liftOf(clips, clip), moving: false, looping: true };
}

function walking(clips: Clips, walked: number): PersonPlay {
  const stride = clips.walk?.strideMetres ?? 1;
  const progress = (walked % stride) / stride;
  return { clip: 'walk', progress, lift: 0, moving: true, looping: false };
}

export function personPlay(clips: Clips, input: PlayInput): PersonPlay {
  const { state, activity, walked = 0, now, since, phase = 0 } = input;
  const elapsed = (now - since.since) / 1000;
  const came = arrived(since.from);
  if (state === 'walk' || (state === 'leave' && walked > 0)) return walking(clips, walked);
  if (state === 'sit' || state === 'type') {
    const loop = seatedLoop(state, activity);
    const sitting = came ? once(clips, 'sit-down', elapsed) : undefined;
    if (sitting) return sitting;
    return loop === 'sit-idle' ? held(clips, loop) : looped(clips, loop, now, phase);
  }
  if (state === 'lie')
    return (came && once(clips, 'lie-down', elapsed)) || held(clips, 'lie-down', 1);
  const waving = came && activity === 'arrive' ? once(clips, 'wave', elapsed) : undefined;
  return waving ?? held(clips, 'idle');
}

export function showPlay(person: ModelInstance, play: PersonPlay): void {
  person.seek(play.clip, play.progress);
  person.advance(0);
  person.root.position.y = play.lift;
}
