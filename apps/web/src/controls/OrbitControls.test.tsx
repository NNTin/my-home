import { useThree, type RootState } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useEffect } from 'react';
import { OrbitControls as Controls } from 'three/addons/controls/OrbitControls.js';
import { describe, expect, it, vi } from 'vitest';
import { orbitControls } from './orbit';
import { OrbitControls } from './OrbitControls';

function Probe({ found }: { found(get: () => RootState): void }) {
  const get = useThree((s) => s.get);
  useEffect(() => found(get), [found, get]);
  return null;
}

async function scene(controls: React.ReactNode) {
  let get: (() => RootState) | undefined;
  const found = (state: () => RootState) => {
    get = state;
  };
  const renderer = await ReactThreeTestRenderer.create(
    <>
      {controls}
      <Probe found={found} />
    </>,
  );
  const current = () => {
    if (!get) throw new Error('no scene');
    return get().controls;
  };
  return { renderer, current, found };
}

const element = () => document.createElement('div');

describe('the orbit controls', () => {
  it("are three's own and the scene's default, damped, aimed at the target, and say when a drag starts, moves and ends", async () => {
    const onStart = vi.fn();
    const onChange = vi.fn();
    const onEnd = vi.fn();
    const { renderer, current } = await scene(
      <OrbitControls
        domElement={element()}
        target={[1, 2, 3]}
        maxPolarAngle={1}
        onStart={onStart}
        onChange={onChange}
        onEnd={onEnd}
      />,
    );
    const controls = current();
    expect(controls).toBeInstanceOf(Controls);
    const orbit = orbitControls(controls);
    expect(orbit?.target.toArray()).toEqual([1, 2, 3]);
    expect(orbit?.enableDamping).toBe(true);
    expect((controls as Controls).maxPolarAngle).toBe(1);
    for (const type of ['start', 'change', 'end'] as const)
      (controls as Controls).dispatchEvent({ type });
    expect([onStart, onChange, onEnd].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    await renderer.unmount();
  });

  it('follow a damping switched off, and give the default back to what was there before when they go', async () => {
    const { renderer, current, found } = await scene(
      <OrbitControls domElement={element()} enableDamping={false} />,
    );
    expect((current() as Controls).enableDamping).toBe(false);
    await renderer.update(<Probe found={found} />);
    expect(current()).toBeNull();
    await renderer.unmount();
  });
});
