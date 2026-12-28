import { describe, expect, it } from 'vitest';
import { FrameGovernor, SETTLE_MS, type FrameReport, type GovernorClock } from './governor';

function fakeClock() {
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

const report: FrameReport = {
  drawCalls: 1,
  triangles: 1,
  programs: 1,
  compiles: 1,
  compiled: false,
  lateLinks: [],
  textures: 0,
  textureFiles: 0,
  textureFailures: 0,
  shadowLights: 0,
  litLamps: 0,
  lampChanges: 0,
  lampOutput: 0,
  lightsAtEye: 0,
  sunLight: 1,
  environmentLight: 0,
  exposure: 1,
};

describe('what holds the view, while the settle waits for the GPU', () => {
  it('counts the waits a frame cut short, so a view held by frames does not read as a stuck GPU', () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock);
    const held: string[] = [];
    let drawn: (() => void) | undefined;
    governor.attach({
      onChange: () => undefined,
      framePending: () => false,
      whenDrawn: (done) => (drawn = done),
    });
    governor.watchHeld((why) => held.push(why));
    governor.frameStarted();
    governor.frameDrawn(report);
    advance(SETTLE_MS);
    expect(held.at(-1)).toBe('gpu');

    governor.frameStarted();
    drawn?.();
    expect(held.at(-1)).toBe('settling cut=1');
    governor.frameDrawn(report);
    advance(SETTLE_MS);
    expect(held.at(-1)).toBe('gpu cut=1');

    drawn?.();
    expect(governor.state).toBe('settled');
    expect(held.at(-1)).toBe('');
  });
});
