import {
  FrameGovernor,
  type FrameReport,
  type GovernorClock,
  type StepDown,
} from '../quality/governor';
import type { Quality } from '../quality/setting';

export function fakeClock() {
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
  return { clock, advance };
}

export const report = (patch: Partial<FrameReport> = {}): FrameReport => ({
  drawCalls: 140,
  triangles: 15000,
  programs: 6,
  compiles: 6,
  compiled: false,
  lateLinks: [],
  textures: 0,
  textureFiles: 0,
  textureFailures: 0,
  shadowLights: 1,
  litLamps: 0,
  lampChanges: 0,
  lampOutput: 0,
  lightsAtEye: 0,
  sunLight: 1.6,
  environmentLight: 0.15,
  exposure: 1,
  ...patch,
});

export function setup(options: { setting?: Quality; ready?: boolean; stepDown?: boolean } = {}) {
  const { clock, advance } = fakeClock();
  const governor = new FrameGovernor(clock, { stepDown: options.stepDown ?? true });
  const seen: string[] = [];
  const loop = { pending: false, requests: 0, steps: [] as StepDown[] };
  governor.attach({
    onChange: (state, tier) => seen.push(`${state}/${tier}`),
    framePending: () => loop.pending,
    requestFrame: () => loop.requests++,
    onStepDown: (to) => loop.steps.push(to),
  });
  if (options.setting) governor.setSetting(options.setting);
  if (options.ready) governor.setBeautifulReady(true);
  loop.requests = 0;
  const tiers: string[] = [];
  const frame = (ms: number, patch?: Partial<FrameReport>, took = 0) => {
    advance(ms);
    tiers.push(governor.frameStarted());
    advance(took);
    governor.frameDrawn(report(patch));
  };
  const drawRequested = (took = 0) => {
    while (loop.requests > 0) {
      loop.requests = 0;
      frame(0, undefined, took);
    }
  };
  return { governor, advance, seen, frame, loop, tiers, drawRequested };
}
