import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree, type RootState } from '@react-three/fiber';
import { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FrameGovernor } from '../quality/governor';
import { holdOrbit, orbitHeld } from './orbitHold';
import { SceneOrbit } from './SceneCanvas';

const probe: { get?: () => RootState } = {};
const enabled = () => (probe.get?.().controls as { enabled: boolean } | null)?.enabled;

function Probe() {
  const get = useThree((s) => s.get);
  useLayoutEffect(() => {
    probe.get = get;
  }, [get]);
  return null;
}

const orbit = (allowed: boolean) => (
  <>
    <SceneOrbit target={[0, 0, 0]} enabled={allowed} governor={new FrameGovernor()} />
    <Probe />
  </>
);

afterEach(() => {
  holdOrbit('a', false);
  holdOrbit('b', false);
});

describe('a hold on the orbit', () => {
  it('lasts while any holder holds it', () => {
    holdOrbit('a', true);
    holdOrbit('b', true);
    holdOrbit('a', false);
    expect(orbitHeld()).toBe(true);
    holdOrbit('b', false);
    expect(orbitHeld()).toBe(false);
  });

  it('turns the orbit off, and on again when let go', async () => {
    const renderer = await ReactThreeTestRenderer.create(orbit(true));
    expect(enabled()).toBe(true);
    await ReactThreeTestRenderer.act(async () => holdOrbit('a', true));
    expect(enabled()).toBe(false);
    await ReactThreeTestRenderer.act(async () => holdOrbit('a', false));
    expect(enabled()).toBe(true);
    await renderer.unmount();
  });

  it('let go during a walk or a look through a camera leaves the orbit off', async () => {
    const renderer = await ReactThreeTestRenderer.create(orbit(true));
    await ReactThreeTestRenderer.act(async () => holdOrbit('a', true));
    await renderer.update(orbit(false));
    await ReactThreeTestRenderer.act(async () => holdOrbit('a', false));
    expect(enabled()).toBe(false);
    await renderer.unmount();
  });
});
