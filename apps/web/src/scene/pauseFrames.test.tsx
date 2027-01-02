import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree, type RootState } from '@react-three/fiber';
import { useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { arCovers, coversWhileLive } from './arCovers';
import { PauseFrames } from './pauseFrames';

const got: { get?: () => RootState; asked: number } = { asked: 0 };

function Watch() {
  const get = useThree((s) => s.get);
  const set = useThree((s) => s.set);
  useLayoutEffect(() => {
    got.get = get;
    set({ invalidate: () => void (got.asked += 1) });
  }, [get, set]);
  return null;
}

function arSession() {
  const ends: (() => void)[] = [];
  return {
    addEventListener: vi.fn((_type: 'end', run: () => void) => void ends.push(run)),
    end: () => ends.forEach((run) => run()),
  };
}

const frameloop = () => got.get?.().frameloop;

describe('the page’s view under an AR session', () => {
  it('draws nothing while an AR session covers the page, and one frame once it ended', async () => {
    const { act } = ReactThreeTestRenderer;
    await ReactThreeTestRenderer.create(
      <>
        <Watch />
        <PauseFrames paused={false} />
      </>,
      { frameloop: 'demand' },
    );
    expect(frameloop()).toBe('demand');
    const session = arSession();
    await act(async () => void coversWhileLive(session));
    expect(arCovers()).toBe(true);
    expect(frameloop()).toBe('never');
    got.asked = 0;
    await act(async () => session.end());
    expect(arCovers()).toBe(false);
    expect(frameloop()).toBe('demand');
    expect(got.asked).toBe(1);
  });

  it('stays paused for the camera in the page after the AR session ended', async () => {
    const { act } = ReactThreeTestRenderer;
    await ReactThreeTestRenderer.create(
      <>
        <Watch />
        <PauseFrames paused />
      </>,
      { frameloop: 'demand' },
    );
    const session = arSession();
    await act(async () => void coversWhileLive(session));
    await act(async () => session.end());
    expect(frameloop()).toBe('never');
  });
});
