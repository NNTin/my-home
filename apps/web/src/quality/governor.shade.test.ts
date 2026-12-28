import { describe, expect, it } from 'vitest';
import { SLOW_FRAME_MS, STEP_DOWN_FRAMES } from './governor';
import { MOVING_SHADE_MS } from './movingShade';
import { report, setup } from '../test/governorRig';

const slow = SLOW_FRAME_MS + 10;

function steppedDown(options: { ready?: boolean } = {}) {
  const rig = setup({ setting: 'beautiful', ready: options.ready ?? true });
  rig.governor.setMoving('orbit', true);
  rig.frame(0);
  for (let i = 0; i < STEP_DOWN_FRAMES; i++) rig.frame(slow);
  expect(rig.loop.steps).toEqual(['auto']);
  const shaded = (ms: number, drawn = rig.governor.shadesMoving) => {
    rig.advance(ms);
    rig.tiers.push(rig.governor.frameStarted());
    rig.governor.movingShaded(drawn);
    rig.governor.frameDrawn(report());
  };
  return { ...rig, shaded };
}

describe('ambient occlusion in moving frames', () => {
  it('shades the fast moving frames of `beautiful` once it behaves as `auto`, and only then', () => {
    const { governor, frame, tiers } = setup({ setting: 'beautiful', ready: true });
    governor.setMoving('orbit', true);
    frame(0);
    expect(governor.shadesMoving).toBe(false);
    for (let i = 0; i < STEP_DOWN_FRAMES; i++) frame(slow);
    expect(governor.shadesMoving).toBe(true);
    frame(MOVING_SHADE_MS);
    expect(tiers.at(-1)).toBe('fast');
  });

  it('keeps shading while the median of 30 shaded moving frames stays within 17 ms', () => {
    const { governor, shaded, loop } = steppedDown();
    for (let i = 0; i < 3 * STEP_DOWN_FRAMES; i++) shaded(i % 3 === 0 ? 40 : MOVING_SHADE_MS);
    expect(governor.shadesMoving).toBe(true);
    expect(loop.steps).toEqual(['auto']);
  });

  it('steps down once more, logged as a step of its own, when the median is over 17 ms', () => {
    const { governor, shaded, frame, loop } = steppedDown();
    for (let i = 0; i < STEP_DOWN_FRAMES - 1; i++) shaded(MOVING_SHADE_MS + 3);
    expect(governor.shadesMoving).toBe(true);
    shaded(MOVING_SHADE_MS + 3);
    expect(governor.shadesMoving).toBe(false);
    expect(loop.steps).toEqual(['auto', 'movingOcclusion']);
    expect(governor.perf()).toMatchObject({
      steppedDown: 'auto',
      stepsDown: ['auto', 'movingOcclusion'],
    });
    for (let i = 0; i < 2 * STEP_DOWN_FRAMES; i++) shaded(slow);
    expect(loop.steps).toEqual(['auto', 'movingOcclusion']);
    governor.setSetting('auto');
    governor.setSetting('beautiful');
    expect(governor.perf().stepsDown).toEqual([]);
    frame(0);
    for (let i = 0; i < STEP_DOWN_FRAMES; i++) frame(slow);
    expect(governor.shadesMoving).toBe(true);
  });

  it('counts only frames the output shaded, so a phone’s slow moving frames take no step', () => {
    const { governor, shaded, loop } = steppedDown();
    for (let i = 0; i < 2 * STEP_DOWN_FRAMES; i++) shaded(slow, false);
    expect(governor.shadesMoving).toBe(true);
    expect(loop.steps).toEqual(['auto']);
  });

  it('never shades moving frames for a setting of `auto` or `fast`, before the beautiful frame is ready, or without step-down', () => {
    for (const setting of ['auto', 'fast'] as const) {
      const { governor, frame } = setup({ setting, ready: true });
      governor.setMoving('orbit', true);
      for (let i = 0; i <= STEP_DOWN_FRAMES; i++) frame(slow);
      expect(governor.shadesMoving).toBe(false);
    }
    const waiting = setup({ setting: 'beautiful' });
    expect(waiting.governor.shadesMoving).toBe(false);
    const { governor } = steppedDown();
    governor.setStepDown(false);
    expect(governor.shadesMoving).toBe(false);
    expect(governor.perf().stepsDown).toEqual([]);
  });
});
