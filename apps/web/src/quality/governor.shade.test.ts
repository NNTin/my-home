import { describe, expect, it } from 'vitest';
import { MOVING_SHADE_MS, SLOW_FRAME_MS, STEP_DOWN_FRAMES } from './governor';
import { setup } from '../test/governorRig';

const slow = SLOW_FRAME_MS + 10;

function steppedDown(options: { ready?: boolean } = {}) {
  const rig = setup({ setting: 'beautiful', ready: options.ready ?? true });
  rig.governor.setMoving('orbit', true);
  rig.frame(0);
  for (let i = 0; i < STEP_DOWN_FRAMES; i++) rig.frame(slow);
  expect(rig.loop.steps).toEqual(['auto']);
  return rig;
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

  it('keeps shading while the median of 30 moving frames stays within 17 ms', () => {
    const { governor, frame } = steppedDown();
    for (let i = 0; i < 3 * STEP_DOWN_FRAMES; i++) frame(i % 3 === 0 ? 40 : MOVING_SHADE_MS);
    expect(governor.shadesMoving).toBe(true);
  });

  it('stops for the visit once the median is over 17 ms, until the setting changes', () => {
    const { governor, frame } = steppedDown();
    for (let i = 0; i < STEP_DOWN_FRAMES - 1; i++) frame(MOVING_SHADE_MS + 3);
    expect(governor.shadesMoving).toBe(true);
    frame(MOVING_SHADE_MS + 3);
    expect(governor.shadesMoving).toBe(false);
    for (let i = 0; i < STEP_DOWN_FRAMES; i++) frame(10);
    expect(governor.shadesMoving).toBe(false);
    governor.setSetting('auto');
    governor.setSetting('beautiful');
    frame(0);
    for (let i = 0; i < STEP_DOWN_FRAMES; i++) frame(slow);
    expect(governor.shadesMoving).toBe(true);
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
  });
});
