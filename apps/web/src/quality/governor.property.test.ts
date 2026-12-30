import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import {
  FrameGovernor,
  SETTLE_MS,
  STEP_DOWN_FRAMES,
  type FrameReport,
  type GovernorClock,
} from './governor';
import type { Quality } from './setting';

type Event =
  | { kind: 'move'; source: string; moving: boolean }
  | { kind: 'frame'; gap: number; took: number; compiled: boolean }
  | { kind: 'setting'; to: Quality }
  | { kind: 'ready'; ready: boolean }
  | { kind: 'wait'; ms: number };

const eventArb: fc.Arbitrary<Event> = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('move' as const),
      source: fc.constantFrom('drag', 'keys', 'walk'),
      moving: fc.boolean(),
    }),
  },
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant('frame' as const),
      gap: fc.integer({ min: 0, max: 120 }),
      took: fc.integer({ min: 0, max: 60 }),
      compiled: fc.integer({ min: 0, max: 4 }).map((n) => n === 0),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('setting' as const),
      to: fc.constantFrom<Quality>('fast', 'auto', 'beautiful'),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('ready' as const), ready: fc.boolean() }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('wait' as const),
      ms: fc.integer({ min: 0, max: 2 * SETTLE_MS }),
    }),
  },
);

const report = (compiled: boolean): FrameReport => ({
  drawCalls: 100,
  triangles: 1000,
  programs: 4,
  compiles: 0,
  compiled,
  lateLinks: [],
  textures: 0,
  textureFiles: 0,
  textureFailures: 0,
  shadowLights: 1,
  litLamps: 0,
  lampChanges: 0,
  lampOutput: 0,
  lightsAtEye: 0,
  sunLight: 1,
  environmentLight: 0,
  exposure: 1,
});

function harness() {
  let time = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: GovernorClock = {
    now: () => time,
    setTimeout(run, ms) {
      timers.set(next, { at: time + ms, run });
      return next++;
    },
    clearTimeout: (id) => void timers.delete(id as number),
  };
  const advance = (ms: number) => {
    const end = time + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      time = due[1].at;
      due[1].run();
    }
    time = end;
  };
  const governor = new FrameGovernor(clock);
  const seen = {
    requests: 0,
    answered: 0,
    steps: [] as { to: Quality; framesSinceSetting: number; segment: number }[],
    segment: 0,
    changes: [] as { state: string; tier: string; moving: boolean; setting: Quality }[],
    framesSinceSetting: 0,
    frames: [] as { tier: string; moving: boolean; setting: Quality }[],
    setting: 'fast' as Quality,
  };
  governor.attach({
    onChange: (state, tier) =>
      seen.changes.push({ state, tier, moving: governor.moving, setting: seen.setting }),
    framePending: () => false,
    requestFrame: () => void (seen.requests += 1),
    onStepDown: (to) => {
      if (to !== 'movingOcclusion')
        seen.steps.push({ to, framesSinceSetting: seen.framesSinceSetting, segment: seen.segment });
    },
  });
  const frame = (gap: number, took: number, compiled: boolean) => {
    advance(gap);
    const moving = governor.moving;
    seen.frames.push({ tier: governor.frameStarted(), moving, setting: seen.setting });
    advance(took);
    seen.framesSinceSetting += 1;
    governor.frameDrawn(report(compiled));
  };
  const apply = (event: Event) => {
    if (event.kind === 'move') governor.setMoving(event.source, event.moving);
    else if (event.kind === 'frame') frame(event.gap, event.took, event.compiled);
    else if (event.kind === 'setting') {
      if (event.to !== seen.setting) {
        seen.framesSinceSetting = 0;
        seen.segment += 1;
      }
      seen.setting = event.to;
      governor.setSetting(event.to);
    } else if (event.kind === 'ready') governor.setBeautifulReady(event.ready);
    else advance(event.ms);
  };
  const quiet = () => {
    for (const source of ['drag', 'keys', 'walk']) governor.setMoving(source, false);
    const owed = () => seen.requests - seen.answered;
    for (let round = 0; round < 20; round++) {
      advance(SETTLE_MS);
      const asked = owed();
      seen.answered += asked;
      if (asked > 0) frame(16, 8, false);
    }
    advance(SETTLE_MS);
  };
  return { governor, seen, apply, quiet, advance };
}

const RANK: Record<Quality, number> = { beautiful: 2, auto: 1, fast: 0 };

describe('the frame governor on any sequence of input, frames and settings', () => {
  it('settles after the input stops and the frames it asked for are drawn, and then asks for no frame', async () => {
    await fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 80, size: 'max' }), (events) => {
        const { governor, seen, apply, quiet, advance } = harness();
        for (const event of events) apply(event);
        quiet();
        expect(governor.state).toBe('settled');
        const asked = seen.requests;
        advance(20 * SETTLE_MS);
        expect(seen.requests).toBe(asked);
        expect(governor.state).toBe('settled');
      }),
      propertyConfig('pure'),
    );
  }, 60_000);

  it('steps down only after enough frames, and only ever down while the setting stays', async () => {
    const stepped: number[] = [];
    const slow = fc.array(
      fc.oneof(
        {
          weight: 8,
          arbitrary: fc.record({
            kind: fc.constant('frame' as const),
            gap: fc.integer({ min: 30, max: 120 }),
            took: fc.constant(0),
            compiled: fc.constant(false),
          }),
        },
        { weight: 1, arbitrary: eventArb },
      ),
      { minLength: 40, maxLength: 120 },
    );
    await fc.assert(
      fc.property(slow, (events) => {
        stepped.push(0);
        const { seen, apply } = harness();
        apply({ kind: 'ready', ready: true });
        apply({ kind: 'setting', to: 'beautiful' });
        apply({ kind: 'move', source: 'drag', moving: true });
        for (const event of events) apply(event);
        seen.steps.forEach((step, i) => {
          if (step.to === 'auto')
            expect(step.framesSinceSetting).toBeGreaterThanOrEqual(STEP_DOWN_FRAMES);
          const before = seen.steps[i - 1];
          if (before && before.segment === step.segment)
            expect(RANK[step.to]).toBeLessThan(RANK[before.to]);
        });
        stepped[stepped.length - 1] = seen.steps.length;
      }),
      propertyConfig('pure'),
    );
    expect(stepped.some((n) => n > 0)).toBe(true);
  }, 60_000);

  it('on `auto`, draws every frame that starts while the view moves in the fast tier', async () => {
    await fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 80, size: 'max' }), (events) => {
        const { seen, apply, quiet } = harness();
        apply({ kind: 'ready', ready: true });
        apply({ kind: 'setting', to: 'auto' });
        for (const event of events) if (event.kind !== 'setting') apply(event);
        quiet();
        for (const frame of seen.frames)
          if (frame.moving && frame.setting === 'auto') expect(frame.tier).toBe('fast');
      }),
      propertyConfig('pure'),
    );
  }, 60_000);
});
