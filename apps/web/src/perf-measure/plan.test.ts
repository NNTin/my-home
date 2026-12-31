import {
  PERF_BEAUTIFUL_WHAT_IFS,
  PERF_FAST_WHAT_IFS,
  PERF_PATHS,
  PERF_SCALE_WHAT_IFS,
  PERF_SCENES,
  PERF_TIERS,
  type PerfScene,
} from '@my-home/shared/perf-measure';
import { describe, expect, it } from 'vitest';
import { asked, loads, PHASES, phaseUrl, planned, scenesAsked, seconds } from './plan';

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
      ...PERF_SCALE_WHAT_IFS.map((id) => `fast walk ${id}`),
      ...PERF_BEAUTIFUL_WHAT_IFS.map((id) => `beautiful first ${id}`),
      ...PERF_SCALE_WHAT_IFS.map((id) => `beautiful walk ${id}`),
    ]);
    expect(all.filter((s) => s.kind === 'soak')).toEqual([{ kind: 'soak', tier: 'fast' }]);
    expect(all.at(-1)).toMatchObject({ kind: 'run', path: 'walk', tier: 'beautiful' });
  });

  it('adds up how long the runs take', () => {
    const all = { step: 0, scenes: undefined, refused: undefined };
    expect(seconds({ ...all, runSeconds: 4, soakSeconds: 120 })).toBe(32 * 4 + 120 + 4);
    expect(seconds({ ...all, runSeconds: 1, soakSeconds: 0 })).toBe(33);
    expect(
      seconds({ ...all, scenes: ['fast-walk', 'soak'], runSeconds: 4, soakSeconds: 120 }),
    ).toBe(4 + 4 + 120 + 4);
  });
});

describe('the scenes the measure page is asked for', () => {
  const plan = (scenes: readonly PerfScene[]) =>
    PHASES.flatMap((phase) =>
      planned(phase, scenes).map((step) =>
        [
          phase.tier,
          step.kind === 'soak' ? 'soak' : step.path,
          step.kind === 'run' ? step.whatIf : undefined,
        ]
          .filter(Boolean)
          .join(' '),
      ),
    );

  it('runs everything without a list, and with a list of every scene', () => {
    expect(scenesAsked(null)).toEqual({ scenes: undefined });
    expect(asked('?perf=measure').scenes).toBeUndefined();
    for (const phase of PHASES) expect(planned(phase, PERF_SCENES)).toEqual(planned(phase));
    expect(loads(undefined)).toEqual([0, 1, 2, 3]);
  });

  it('reads the ids in their own order, once each, whatever order the address gives', () => {
    expect(scenesAsked('soak,fast-first,soak')).toEqual({ scenes: ['fast-first', 'soak'] });
    expect(scenesAsked(' beautiful-walk , fast-house')).toEqual({
      scenes: ['fast-house', 'beautiful-walk'],
    });
    expect(asked('?scenes=what-ifs').scenes).toEqual(['what-ifs']);
  });

  it('refuses an id it does not know, and a list with none, with a message', () => {
    const unknown = scenesAsked('fast-first,slow-first,walk');
    expect(unknown.scenes).toBeUndefined();
    expect(unknown.refused).toBe(
      `The measure page knows no scene "slow-first", "walk": it knows ${PERF_SCENES.join(', ')}.`,
    );
    expect(scenesAsked('').refused).toMatch(/^The measure page was asked for no scene/);
    expect(scenesAsked(',').refused).toMatch(/^The measure page was asked for no scene/);
    const refused = asked(
      `?scenes=nope&${new URL(phaseUrl('https://home.test/', 0)).searchParams}`,
    );
    expect(refused.refused).toMatch(/"nope"/);
    expect(refused.step).toBeUndefined();
  });

  it('plans each path scene alone, in the load of its tier and walk', () => {
    expect(plan(['fast-first'])).toEqual(['fast first']);
    expect(plan(['fast-house'])).toEqual(['fast house']);
    expect(plan(['fast-walk'])).toEqual(['fast walk']);
    expect(plan(['beautiful-first'])).toEqual(['beautiful first']);
    expect(plan(['beautiful-house'])).toEqual(['beautiful house']);
    expect(plan(['beautiful-walk'])).toEqual(['beautiful walk']);
    expect(loads(['fast-walk'])).toEqual([1]);
    expect(loads(['beautiful-house', 'fast-house'])).toEqual([0, 2]);
    expect(loads(['beautiful-walk'])).toEqual([3]);
  });

  it('runs the what-ifs of both tiers and the soak against the plain first view they are compared with', () => {
    expect(plan(['what-ifs'])).toEqual([
      'fast first',
      ...PERF_FAST_WHAT_IFS.map((id) => `fast first ${id}`),
      'beautiful first',
      ...PERF_BEAUTIFUL_WHAT_IFS.map((id) => `beautiful first ${id}`),
    ]);
    expect(loads(['what-ifs'])).toEqual([0, 2]);
    expect(PERF_FAST_WHAT_IFS).toEqual(expect.arrayContaining([...PERF_SCALE_WHAT_IFS]));
    expect(PERF_BEAUTIFUL_WHAT_IFS).toEqual(expect.arrayContaining([...PERF_SCALE_WHAT_IFS]));
    expect(plan(['soak'])).toEqual(['fast first', 'fast soak']);
    expect(loads(['soak'])).toEqual([0]);
    expect(plan(['fast-first', 'fast-house', 'soak'])).toEqual([
      'fast first',
      'fast house',
      'fast soak',
    ]);
  });

  it('runs the render scale what-ifs on the walk of both tiers, against the plain walk', () => {
    expect(plan(['walk-what-ifs'])).toEqual([
      'fast walk',
      ...PERF_SCALE_WHAT_IFS.map((id) => `fast walk ${id}`),
      'beautiful walk',
      ...PERF_SCALE_WHAT_IFS.map((id) => `beautiful walk ${id}`),
    ]);
    expect(loads(['walk-what-ifs'])).toEqual([1, 3]);
    expect(plan(['fast-walk', 'walk-what-ifs'])).toEqual([
      'fast walk',
      ...PERF_SCALE_WHAT_IFS.map((id) => `fast walk ${id}`),
      'beautiful walk',
      ...PERF_SCALE_WHAT_IFS.map((id) => `beautiful walk ${id}`),
    ]);
  });

  it('knows its step only in a load the scenes need', () => {
    const scenes = '&scenes=fast-walk';
    expect(asked(new URL(`${phaseUrl('https://home.test/', 1)}${scenes}`).search).step).toBe(1);
    expect(
      asked(new URL(`${phaseUrl('https://home.test/', 0)}${scenes}`).search).step,
    ).toBeUndefined();
  });
});
