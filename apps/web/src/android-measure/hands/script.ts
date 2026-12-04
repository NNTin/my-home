import type { Cadence, Delegate, RunMeasure } from '../hands-report';
import type { PinchChange } from './pinch';
import { jitterPx, type ImagePoint } from './stats';

export const STILL_MS = 5000;
export const PINCHES_ASKED = 10;
export const TRIES_ASKED = 10;

export type Phase = 'still' | 'pinch' | 'move' | 'done';

export interface ScriptedRun {
  readonly phase: Phase;
  readonly measure: RunMeasure;
  frame(now: number, hand: readonly ImagePoint[] | null): void;
  pinch(change: PinchChange): void;
  donePinching(): void;
  drop(intended: boolean, within: boolean): void;
  prompt(now: number): string;
}

export function scriptedRun(delegate: Delegate, cadence: Cadence, startedAt: number): ScriptedRun {
  let phase: Phase = 'still';
  const still: ImagePoint[][] = [];
  const measure: RunMeasure = {
    delegate,
    cadence,
    stillFrames: 0,
    stillHandFrames: 0,
    jitterPx: null,
    falsePinches: 0,
    pinchesAsked: PINCHES_ASKED,
    pinchesDetected: 0,
    triesAsked: TRIES_ASKED,
    tries: 0,
    intendedPicked: 0,
    dropsWithin: 0,
  };
  return {
    get phase() {
      return phase;
    },
    measure,
    frame(now, hand) {
      if (phase !== 'still') return;
      if (now - startedAt >= STILL_MS) {
        measure.jitterPx = jitterPx(still);
        phase = 'pinch';
        return;
      }
      measure.stillFrames++;
      if (hand) {
        measure.stillHandFrames++;
        still.push(hand.map((point) => ({ x: point.x, y: point.y })));
      }
    },
    pinch(change) {
      if (change !== 'closed') return;
      if (phase === 'still') measure.falsePinches++;
      else if (phase === 'pinch') measure.pinchesDetected++;
    },
    donePinching() {
      if (phase === 'pinch') phase = 'move';
    },
    drop(intended, within) {
      if (phase !== 'move') return;
      measure.tries++;
      if (intended) measure.intendedPicked++;
      if (intended && within) measure.dropsWithin++;
      if (measure.tries >= TRIES_ASKED) phase = 'done';
    },
    prompt(now) {
      switch (phase) {
        case 'still':
          return `Hold your open hand up, still: ${Math.max(0, Math.ceil((STILL_MS - (now - startedAt)) / 1000))} s`;
        case 'pinch':
          return `Pinch and open ${PINCHES_ASKED} times, then tap Done (${measure.pinchesDetected} seen)`;
        case 'move':
          return `Move the lit cube onto its ring: try ${measure.tries + 1} of ${TRIES_ASKED}`;
        case 'done':
          return 'Run done. Switch the delegate or cadence and run again, or End AR.';
      }
    },
  };
}
