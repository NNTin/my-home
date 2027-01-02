import { describe, expect, it } from 'vitest';
import { modelRow } from '../models/assets';
import type { FigureState } from './figure';
import {
  CHAIR_SEAT,
  DAYBED,
  nextSince,
  personPlay,
  phaseOf,
  type PlayInput,
  type StateSince,
} from './person-clips';

const row = modelRow('person.ada');
if (!row) throw new Error('Missing Ada');
const { clips } = row;

const seat = (name: string) => {
  const metres = clips[name]?.seatMetres;
  if (metres === undefined) throw new Error(`${name} has no seat`);
  return metres;
};

const since = (state: FigureState, from?: FigureState, at = 0): StateSince => ({
  state,
  since: at,
  from,
});

const play = (input: Omit<PlayInput, 'since'> & { from?: FigureState | undefined }) =>
  personPlay(clips, { ...input, since: since(input.state, input.from) });

describe("Ada's clip for each state of a figure", () => {
  it('walks by the metres walked, a cycle to a stride, on the floor', () => {
    const stride = clips.walk?.strideMetres ?? 0;
    expect(stride).toBeGreaterThan(1);
    expect(play({ state: 'walk', walked: stride * 2.5, now: 0 })).toMatchObject({
      clip: 'walk',
      lift: 0,
      moving: true,
    });
    expect(play({ state: 'walk', walked: stride * 2.5, now: 0 }).progress).toBeCloseTo(0.5);
    expect(play({ state: 'leave', walked: stride / 4, now: 0 }).progress).toBeCloseTo(0.25);
  });

  it('sits down once on arriving at a seat, the hips lowered onto a 0.46 m chair as it goes', () => {
    const half = ((clips['sit-down']?.seconds ?? 0) * 1000) / 2;
    const sitting = play({ state: 'sit', from: 'walk', now: half });
    expect(sitting).toMatchObject({ clip: 'sit-down', moving: true, looping: false });
    expect(sitting.progress).toBeCloseTo(0.5);
    expect(sitting.lift).toBeCloseTo((CHAIR_SEAT - seat('sit-down')) / 2);
    expect(play({ state: 'sit', from: 'walk', now: 0 }).lift).toBeCloseTo(0);
    expect(play({ state: 'sit', from: 'walk', now: half * 2 })).toEqual({
      clip: 'sit-idle',
      progress: 0,
      lift: CHAIR_SEAT - seat('sit-idle'),
      moving: false,
      looping: false,
    });
  });

  it('holds the first frame of sitting or standing for a figure found at rest: nothing to draw', () => {
    expect(play({ state: 'sit', now: 5000 })).toMatchObject({
      clip: 'sit-idle',
      progress: 0,
      moving: false,
      looping: false,
    });
    expect(play({ state: 'stand', now: 5000 })).toMatchObject({ clip: 'idle', progress: 0 });
    expect(play({ state: 'leave', now: 5000 })).toMatchObject({ clip: 'idle', moving: false });
  });

  it('types with the hands 3 cm over a 0.75 m desk, a frame at 10 fps', () => {
    const typing = play({ state: 'type', now: 1234 });
    expect(typing).toMatchObject({ clip: 'type', looping: true, moving: false });
    expect(typing.progress).toBeCloseTo(1.2 / 0.8 - 1);
    expect(play({ state: 'type', now: 1299 }).progress).toBe(typing.progress);
    expect((clips.type?.keyboardMetres ?? 0) + typing.lift).toBeCloseTo(0.78);
    expect(play({ state: 'type', now: 1234, phase: 0.25 }).progress).toBeCloseTo(0.75);
  });

  it('reads and talks in a loop at a seat, by the activity of the spot', () => {
    expect(play({ state: 'sit', activity: 'read', now: 0 })).toMatchObject({
      clip: 'read',
      looping: true,
    });
    expect(play({ state: 'sit', activity: 'meet', now: 0 })).toMatchObject({
      clip: 'meet',
      looping: true,
    });
    expect(play({ state: 'sit', activity: 'idle', now: 0 }).clip).toBe('sit-idle');
  });

  it('lies down once on arriving, onto the 0.5 m daybed, and then stays lying', () => {
    const lying = play({ state: 'lie', from: 'walk', now: 1000 });
    expect(lying).toMatchObject({ clip: 'lie-down', moving: true });
    expect(lying.progress).toBeCloseTo(0.5);
    expect(lying.lift).toBeCloseTo(DAYBED - seat('lie-down'));
    expect(play({ state: 'lie', from: 'walk', now: 2500 })).toMatchObject({
      clip: 'lie-down',
      progress: 1,
      moving: false,
    });
    expect(play({ state: 'lie', now: 0 })).toMatchObject({ clip: 'lie-down', progress: 1 });
  });

  it('waves once on arriving at Reception, then stands', () => {
    expect(play({ state: 'stand', activity: 'arrive', from: 'walk', now: 800 })).toMatchObject({
      clip: 'wave',
      moving: true,
    });
    expect(play({ state: 'stand', activity: 'arrive', from: 'walk', now: 1700 }).clip).toBe('idle');
    expect(play({ state: 'stand', activity: 'wait', from: 'walk', now: 800 }).clip).toBe('idle');
  });

  it('asks only for clips the model has', () => {
    const states: FigureState[] = ['walk', 'stand', 'sit', 'type', 'lie', 'leave'];
    const activities = ['code', 'read', 'meet', 'arrive', 'wait', undefined] as const;
    for (const state of states)
      for (const activity of activities)
        for (const from of [undefined, 'walk'] as const)
          for (const now of [0, 400, 900, 3000])
            expect(clips).toHaveProperty([play({ state, activity, from, now, walked: 1 }).clip]);
  });
});

describe('when a state began', () => {
  it('keeps the time a state began while it lasts, and names the state before', () => {
    const walking = nextSince(undefined, 'walk', 100);
    expect(walking).toEqual({ state: 'walk', since: 100, from: undefined });
    expect(nextSince(walking, 'walk', 900)).toBe(walking);
    expect(nextSince(walking, 'sit', 900)).toEqual({ state: 'sit', since: 900, from: 'walk' });
  });

  it('gives each person a steady phase of its own, so loops do not run in step', () => {
    expect(phaseOf('agent-1')).toBe(phaseOf('agent-1'));
    expect(phaseOf('agent-1')).not.toBe(phaseOf('agent-2'));
    for (const id of ['a', 'agent-1', 'agent-00007']) {
      expect(phaseOf(id)).toBeGreaterThanOrEqual(0);
      expect(phaseOf(id)).toBeLessThan(1);
    }
  });
});
