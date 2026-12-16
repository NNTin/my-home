import type { RestState } from '@my-home/shared';
import type { Actor } from '../../actors/actor';
import type { ActorCommand } from '../../actors/store';
import { resolveModel } from '../assets';

export const IDLE_MS = 2000;
export const PAUSE_MS: readonly [number, number] = [20_000, 80_000];
const PAW_LIFT = 0.125;
const PET_SECONDS = 1.5;

type RestPose = RestState | 'lounge';
export type RestClip = RestPose | 'groom' | 'fold';
type Posture =
  | { kind: 'rest'; pose: RestPose }
  | { kind: 'change'; clip: RestClip; progress: number; returning?: boolean };

export interface Touch {
  remaining: number;
  target: number;
  lean: number;
  side: number;
  ear: number;
}

const untouched = (): Touch => ({ remaining: 0, target: 0, lean: 0, side: 0, ear: 0 });

const approach = (at: number, target: number, step: number) =>
  at + Math.max(-step, Math.min(step, target - at));

function respond(touch: Touch, supported: boolean, dt: number) {
  const active = touch.remaining > 0;
  if (supported) touch.remaining = Math.max(0, touch.remaining - dt);
  touch.ear = approach(touch.ear, active ? 1 : 0, dt * 8);
  touch.lean = approach(touch.lean, active && supported ? 1 : 0, dt * 3);
  touch.side = approach(touch.side, touch.target, dt * 5);
}

const reacting = (touch: Touch) => touch.remaining > 0 || touch.lean > 0 || touch.ear > 0;

const heldStill = (touch: Touch) =>
  touch.remaining === Infinity &&
  touch.lean === 1 &&
  touch.ear === 1 &&
  touch.side === touch.target;

const change = (clip: RestClip, progress = 0): Posture => ({
  kind: 'change',
  clip,
  progress,
});

function restSample(posture: Posture) {
  const clip = posture.kind === 'rest' ? posture.pose : posture.clip;
  const progress = posture.kind === 'rest' ? 1 : posture.progress;
  const state: RestState =
    clip === 'sit' || clip === 'groom' || (clip === 'fold' && progress < 0.5) ? 'sit' : 'lie';
  return { clip, state, progress };
}

const endPose: Record<RestClip, RestPose> = {
  sit: 'sit',
  lie: 'lie',
  groom: 'sit',
  fold: 'lie',
  lounge: 'lounge',
};

const shiftingWeight = (clip: RestClip, progress: number) =>
  clip === 'groom' && progress < PAW_LIFT;

function advancePosture(
  posture: Posture,
  leaving: boolean,
  touched: boolean,
  seconds: number,
  duration: (clip: RestClip) => number,
): Posture | undefined {
  if (posture.kind === 'rest') {
    if (!leaving) return posture;
    posture = { kind: 'change', clip: posture.pose, progress: 1 };
  }
  const { clip } = posture;
  const rising = leaving && (clip === 'sit' || clip === 'lie');
  if (shiftingWeight(clip, posture.progress) && (leaving || touched)) posture.returning = true;
  const reverse = rising || (leaving && clip === 'lounge') || posture.returning;
  const length = rising ? duration(clip) * 0.7 : duration(clip);
  const t = posture.progress + ((reverse ? -1 : 1) * seconds) / length;
  if (t <= 0 && reverse) {
    if (clip === 'groom') return { kind: 'rest', pose: 'sit' };
    return rising ? undefined : change('lie', 1);
  }
  if (t >= 1 && !reverse) {
    const pose = endPose[clip];
    return { kind: 'rest', pose };
  }
  posture.progress = t;
  return posture;
}

type Phase = Posture | { kind: 'ready'; until: number; next: RestState } | { kind: 'travel' };

export class Behaviour {
  private phase: Phase;
  private readonly touch = untouched();
  private tripAt: number | undefined;
  private activityAt: number | undefined;
  private readonly duration: (clip: RestClip) => number;

  constructor(
    actor: Actor,
    private readonly rng: () => number,
  ) {
    this.phase = { kind: 'rest', pose: actor.rest.state };
    const { clips } = resolveModel(actor.model);
    this.duration = (clip) => clips[clip].seconds;
  }

  get moving() {
    return this.phase.kind !== 'rest' || (reacting(this.touch) && !heldStill(this.touch));
  }

  get wakeAt() {
    return this.activityAt ?? this.tripAt;
  }

  sample() {
    const { ear, lean, side } = this.touch;
    const body =
      this.phase.kind === 'rest' || this.phase.kind === 'change'
        ? restSample(this.phase)
        : undefined;
    return { ...body, reaction: { ear, lean, side } };
  }

  arrive(now: number) {
    this.phase = { kind: 'ready', until: now + IDLE_MS, next: this.rng() < 0.5 ? 'sit' : 'lie' };
  }

  leave() {
    this.touch.remaining = 0;
    this.tripAt = undefined;
    this.activityAt = undefined;
    if (this.phase.kind === 'ready') this.phase = { kind: 'travel' };
  }

  pet(command: Extract<ActorCommand, { kind: 'pet' | 'stroke' | 'release' }>) {
    if (command.kind === 'release') {
      this.touch.remaining = 0;
      return true;
    }
    if (this.phase.kind === 'travel' || this.phase.kind === 'ready') return false;
    this.touch.target = command.kind === 'stroke' ? Math.min(1, Math.max(-1, command.side)) : 0.65;
    this.touch.remaining = command.kind === 'stroke' ? Infinity : PET_SECONDS;
    this.tripAt = undefined;
    this.activityAt = undefined;
    return true;
  }

  private rest(now: number, wander: boolean, roomToStretch: () => boolean) {
    if (this.phase.kind !== 'rest') return 'stay';
    if (this.tripAt === undefined) {
      const delay = PAUSE_MS[0] + this.rng() * (PAUSE_MS[1] - PAUSE_MS[0]);
      this.tripAt = now + delay;
      this.activityAt = now + delay * 0.45;
    }
    if (!wander) return 'stay';
    if (now >= this.tripAt) {
      this.tripAt = undefined;
      this.activityAt = undefined;
      return 'trip';
    }
    if (this.activityAt === undefined || now < this.activityAt) return 'stay';
    this.activityAt = undefined;
    const choice = this.rng();
    if (choice < 0.2) return 'stay';
    if (this.phase.pose === 'sit') {
      if (choice < 0.75) this.phase = change('groom');
      else {
        this.phase = change('fold');
        this.activityAt = now + 2400;
      }
    } else if (this.phase.pose === 'lie' && roomToStretch()) this.phase = change('lounge');
    return 'stay';
  }

  step(
    now: number,
    seconds: number,
    leaving: boolean,
    wander: boolean,
    roomToStretch: () => boolean,
  ) {
    const phase = this.phase;
    if (phase.kind === 'travel') return 'travel';
    if (phase.kind === 'ready') {
      if (now >= phase.until) {
        this.phase = change(
          phase.next,
          Math.min(1, (now - phase.until) / (this.duration(phase.next) * 1000)),
        );
      }
      return 'stay';
    }
    const supported = phase.kind === 'rest';
    respond(this.touch, supported, seconds);
    if (supported && reacting(this.touch)) return 'stay';
    this.phase = advancePosture(
      phase,
      leaving,
      this.touch.remaining > 0,
      seconds,
      this.duration,
    ) ?? { kind: 'travel' };
    if (this.phase.kind === 'travel') return 'stood';
    if (leaving || reacting(this.touch)) return 'stay';
    return this.rest(now, wander, roomToStretch);
  }

  retry(now: number) {
    this.tripAt = now + PAUSE_MS[0] + this.rng() * (PAUSE_MS[1] - PAUSE_MS[0]);
  }
}
