import {
  PERF_BEAUTIFUL_WHAT_IFS,
  PERF_FAST_WHAT_IFS,
  PERF_PATHS,
  PERF_TIERS,
} from '@my-home/shared/perf-measure';
import { describe, expect, it } from 'vitest';
import { asked, PHASES, phaseUrl, planned, seconds } from './plan';

describe('the steps of the measure page', () => {
  it('opens each step with the tier held and the walk on or off', () => {
    const urls = PHASES.map(
      (_, step) => new URL(phaseUrl('https://home.test/?perf=measure', step)),
    );
    expect(urls.map((url) => url.search)).toEqual([
      '?perf=measure&step=0&quality=fast&stepdown=off&hints=off',
      '?perf=measure&step=1&quality=fast&stepdown=off&hints=off&walk=first',
      '?perf=measure&step=2&quality=beautiful&stepdown=off&hints=off',
      '?perf=measure&step=3&quality=beautiful&stepdown=off&hints=off&walk=first',
    ]);
  });

  it('keeps what else the address holds, and drops the walk of the step before', () => {
    const next = new URL(phaseUrl(phaseUrl('https://home.test/?home=a&soak=5&perf=measure', 1), 2));
    expect(next.searchParams.get('home')).toBe('a');
    expect(next.searchParams.get('soak')).toBe('5');
    expect(next.searchParams.has('walk')).toBe(false);
  });

  it('knows its step only from an address that holds the step as it was opened', () => {
    for (const [step] of PHASES.entries())
      expect(asked(new URL(phaseUrl('https://home.test/', step)).search).step).toBe(step);
    expect(asked('?perf=measure').step).toBeUndefined();
    expect(asked('?perf=measure&step=0&quality=beautiful&stepdown=off').step).toBeUndefined();
    expect(asked('?perf=measure&step=0&quality=fast').step).toBeUndefined();
    expect(asked('?perf=measure&step=0&quality=fast&stepdown=off&walk=first').step).toBeUndefined();
    expect(asked('?perf=measure&step=9&quality=fast&stepdown=off').step).toBeUndefined();
    expect(asked('?perf=measure&step=1.5&quality=fast&stepdown=off').step).toBeUndefined();
  });

  it('takes the lengths from the address when they are whole numbers in range', () => {
    expect(asked('?perf=measure')).toMatchObject({ runSeconds: 4, soakSeconds: 120 });
    expect(asked('?run=1&soak=0')).toMatchObject({ runSeconds: 1, soakSeconds: 0 });
    expect(asked('?run=0&soak=601')).toMatchObject({ runSeconds: 4, soakSeconds: 120 });
    expect(asked('?run=x&soak=-3')).toMatchObject({ runSeconds: 4, soakSeconds: 120 });
  });

  it('runs every path in every tier, each what-if once in its tier, and the motion once, fast', () => {
    const all = PHASES.flatMap((phase) =>
      planned(phase).map((step) => ({ ...step, tier: phase.tier })),
    );
    for (const tier of PERF_TIERS)
      for (const path of PERF_PATHS)
        expect(
          all.filter((s) => s.kind === 'run' && s.tier === tier && s.path === path && !s.whatIf),
        ).toHaveLength(1);
    const whatIfs = all.flatMap((s) =>
      s.kind === 'run' && s.whatIf ? [`${s.tier} ${s.path} ${s.whatIf}`] : [],
    );
    expect(whatIfs).toEqual([
      ...PERF_FAST_WHAT_IFS.map((id) => `fast first ${id}`),
      ...PERF_BEAUTIFUL_WHAT_IFS.map((id) => `beautiful first ${id}`),
    ]);
    expect(all.filter((s) => s.kind === 'soak')).toEqual([{ kind: 'soak', tier: 'fast' }]);
    expect(all.at(-1)).toMatchObject({ kind: 'run', path: 'walk', tier: 'beautiful' });
  });

  it('adds up how long the runs take', () => {
    expect(seconds({ step: 0, runSeconds: 4, soakSeconds: 120 })).toBe(17 * 4 + 120 + 4);
    expect(seconds({ step: 0, runSeconds: 1, soakSeconds: 0 })).toBe(18);
  });
});
