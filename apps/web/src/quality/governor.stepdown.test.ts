import { describe, expect, it } from 'vitest';
import { SETTLE_MS, SLOW_FRAME_MS, SLOW_REFINE_MS, STEP_DOWN_FRAMES } from './governor';
import { report, setup } from '../test/governorRig';

describe('stepping down (§3.4)', () => {
  const slow = SLOW_FRAME_MS + 10;

  it('`beautiful` behaves as `auto` once the median of 30 consecutive moving frames is over 40 ms', () => {
    const { governor, frame, tiers, loop, advance, drawRequested } = setup({
      setting: 'beautiful',
      ready: true,
    });
    governor.setMoving('orbit', true);
    frame(0);
    for (let i = 0; i < STEP_DOWN_FRAMES - 1; i++) frame(slow);
    expect(loop.steps).toEqual([]);
    frame(slow);
    expect(loop.steps).toEqual(['auto']);
    expect(governor.perf()).toMatchObject({ setting: 'beautiful', steppedDown: 'auto' });
    frame(slow);
    expect(tiers.at(-1)).toBe('fast');
    governor.setMoving('orbit', false);
    advance(SETTLE_MS);
    drawRequested();
    expect(tiers.at(-1)).toBe('beautiful');
    expect(loop.steps).toEqual(['auto']);
  });

  it('goes back to the setting when step-down is switched off, and steps down no more', () => {
    const { governor, frame, loop } = setup({ setting: 'beautiful', ready: true });
    governor.setMoving('orbit', true);
    frame(0);
    for (let i = 0; i < STEP_DOWN_FRAMES; i++) frame(slow);
    expect(governor.perf().steppedDown).toBe('auto');
    governor.setStepDown(false);
    expect(governor.perf().steppedDown).toBeUndefined();
    for (let i = 0; i < STEP_DOWN_FRAMES * 2; i++) frame(slow);
    expect(governor.effective).toBe('beautiful');
    expect(loop.steps).toEqual(['auto']);
  });

  it('does not step down at 40 ms, nor for a few slow frames among fast ones', () => {
    const { governor, frame, loop } = setup({ setting: 'beautiful', ready: true });
    governor.setMoving('orbit', true);
    frame(0);
    for (let i = 0; i < 3 * STEP_DOWN_FRAMES; i++) frame(SLOW_FRAME_MS);
    for (let i = 0; i < 3 * STEP_DOWN_FRAMES; i++) frame(i % 3 === 0 ? 200 : 16);
    expect(loop.steps).toEqual([]);
    expect(governor.perf().steppedDown).toBeUndefined();
  });

  it('counts consecutive frames only: a rest starts the count again', () => {
    const { governor, frame, advance, loop } = setup({ setting: 'beautiful', ready: true });
    for (let run = 0; run < 4; run++) {
      frame(1000);
      for (let i = 0; i < STEP_DOWN_FRAMES - 2; i++) frame(slow);
      advance(SETTLE_MS);
      expect(governor.state).toBe('settled');
    }
    expect(loop.steps).toEqual([]);
  });

  it('ignores a frame that compiled a shader when it judges frame times', () => {
    const { governor, frame, loop } = setup({ setting: 'beautiful', ready: true });
    governor.setMoving('orbit', true);
    frame(0);
    for (let i = 0; i < 4 * STEP_DOWN_FRAMES; i++)
      frame(i % 2 ? 900 : 16, { compiled: i % 2 === 1 });
    expect(loop.steps).toEqual([]);
    expect(governor.perf().p95FrameMs).toBe(16);
  });

  it('`auto` behaves as `fast` once a refined frame takes longer than 1 s', () => {
    const { governor, frame, advance, tiers, loop, drawRequested } = setup({
      setting: 'auto',
      ready: true,
    });
    frame(0);
    advance(SETTLE_MS);
    drawRequested(SLOW_REFINE_MS);
    expect(loop.steps).toEqual([]);
    frame(1000);
    advance(SETTLE_MS);
    drawRequested(SLOW_REFINE_MS + 1);
    expect(loop.steps).toEqual(['fast']);
    expect(governor.perf().steppedDown).toBe('fast');
    frame(1000);
    advance(SETTLE_MS);
    expect(loop.requests).toBe(0);
    expect(governor.state).toBe('settled');
    expect(tiers.at(-1)).toBe('fast');
  });

  it('a step down is not settled before the frame it asks for is drawn', () => {
    const { governor, frame, advance, seen, loop, tiers } = setup({ setting: 'auto', ready: true });
    frame(0);
    advance(SETTLE_MS);
    expect(loop.requests).toBe(1);
    loop.requests = 0;
    frame(0, undefined, SLOW_REFINE_MS + 1);
    expect(loop.steps).toEqual(['fast']);
    expect(loop.requests).toBe(1);
    expect(governor.state).toBe('moving');
    expect(seen).not.toContain('settled/beautiful');
    advance(SETTLE_MS * 5);
    expect(governor.state).toBe('moving');
    loop.requests = 0;
    frame(0);
    advance(SETTLE_MS);
    expect(loop.requests).toBe(0);
    expect(tiers.at(-1)).toBe('fast');
    expect(governor.state).toBe('settled');
    expect(seen.at(-1)).toBe('settled/fast');
  });

  it('a refined frame that compiled a shader steps nothing down', () => {
    const { governor, frame, advance, loop } = setup({ setting: 'auto', ready: true });
    frame(0);
    advance(SETTLE_MS);
    loop.requests = 0;
    governor.frameStarted();
    advance(SLOW_REFINE_MS * 2);
    governor.frameDrawn(report({ compiled: true }));
    expect(loop.steps).toEqual([]);
  });

  it('`beautiful` can step down twice: to `auto`, then to `fast`', () => {
    const { governor, frame, advance, loop, drawRequested } = setup({
      setting: 'beautiful',
      ready: true,
    });
    governor.setMoving('orbit', true);
    frame(0);
    for (let i = 0; i < STEP_DOWN_FRAMES; i++) frame(slow);
    frame(slow);
    governor.setMoving('orbit', false);
    advance(SETTLE_MS);
    drawRequested(SLOW_REFINE_MS + 1);
    expect(loop.steps).toEqual(['auto', 'fast']);
    expect(governor.effective).toBe('fast');
  });

  it('choosing a value clears the step down; it is not remembered by the setting', () => {
    const { governor, frame, loop } = setup({ setting: 'beautiful', ready: true });
    governor.setMoving('orbit', true);
    frame(0);
    for (let i = 0; i < STEP_DOWN_FRAMES; i++) frame(slow);
    expect(governor.effective).toBe('auto');
    expect(governor.perf().setting).toBe('beautiful');
    governor.setSetting('fast');
    governor.setSetting('beautiful');
    expect(governor.perf().steppedDown).toBeUndefined();
    expect(governor.tier()).toBe('beautiful');
    expect(loop.steps).toEqual(['auto']);
  });

  it('`?stepdown=off` never steps down', () => {
    const { governor, frame, advance, loop, drawRequested } = setup({
      setting: 'beautiful',
      ready: true,
      stepDown: false,
    });
    governor.setMoving('orbit', true);
    frame(0);
    for (let i = 0; i < 3 * STEP_DOWN_FRAMES; i++) frame(slow);
    governor.setMoving('orbit', false);
    expect(loop.steps).toEqual([]);
    expect(governor.tier()).toBe('beautiful');
    governor.setSetting('auto');
    drawRequested();
    advance(SETTLE_MS);
    drawRequested(5 * SLOW_REFINE_MS);
    expect(loop.steps).toEqual([]);
    expect(governor.effective).toBe('auto');
  });
});
