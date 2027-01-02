import { act, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelShot } from '../photos/modelRender';
import { fakeTime, pass } from '../test/time';
import { NOT_DRAWN, useModelShot, type ShotDraw } from './useModelShot';

const renderPose = vi.hoisted(() => vi.fn());
vi.mock('../capture/capture', () => ({ renderPose }));

fakeTime();

const shot: ModelShot = {
  pose: { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 },
  roll: 0,
  fovH: 1,
  aspect: 1,
  width: 1080,
  height: 1080,
};
const draw = (unsettled = 0): ShotDraw => ({
  state: () => {
    throw new Error('nothing is drawn in this test');
  },
  frame: {
    idle: () => Promise.resolve(),
    drawNow: () => undefined,
    finishes: { textures: { unsettled, subscribe: () => () => undefined } },
  },
});

type Hook = ReturnType<typeof useModelShot>;
const seen: { hook?: Hook | undefined; shooting: boolean[] } = { shooting: [] };
const hook = (): Hook => {
  if (!seen.hook) throw new Error('the hook is not mounted');
  return seen.hook;
};

function Scene({ drawn }: { drawn: ShotDraw | undefined }) {
  const shots = useModelShot();
  const { drawRef, shot: asked, onShot } = shots.draw;
  useEffect(() => {
    seen.hook = shots;
  });
  useEffect(() => {
    drawRef.current = drawn;
  }, [drawRef, drawn]);
  useEffect(() => {
    seen.shooting.push(shots.shooting);
    if (asked !== undefined) onShot(asked);
  }, [asked, onShot, shots.shooting]);
  return null;
}

async function settled<T>(promise: Promise<T>): Promise<T | Error> {
  const out: { result?: { value: T | Error } } = {};
  const watch = async () => {
    try {
      out.result = { value: await promise };
    } catch (error) {
      out.result = { value: error instanceof Error ? error : new Error(String(error)) };
    }
  };
  void watch();
  while (!out.result) await act(() => pass(10));
  return out.result.value;
}

describe('the model shot of the 3D view', () => {
  afterEach(() => {
    vi.clearAllMocks();
    seen.shooting = [];
    seen.hook = undefined;
  });

  it('holds the whole building in view for the render, then lets it go', async () => {
    const picture = new Blob(['jpeg']);
    const drawn = draw();
    renderPose.mockImplementation(async () => {
      expect(hook().shooting).toBe(true);
      return picture;
    });
    render(<Scene drawn={drawn} />);
    const started = Date.now();
    expect(await settled(hook().renderModel(shot))).toBe(picture);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(renderPose).toHaveBeenCalledWith(drawn, shot);
    expect(seen.shooting).toEqual([false, true, false]);
  });

  it('fails when no 3D view is drawn, and lets go', async () => {
    render(<Scene drawn={undefined} />);
    expect(await settled(hook().renderModel(shot))).toEqual(new Error(NOT_DRAWN));
    expect(renderPose).not.toHaveBeenCalled();
    expect(hook().shooting).toBe(false);
  });

  it('waits for the surfaces still loading, but not for ever', async () => {
    renderPose.mockResolvedValue(new Blob(['jpeg']));
    render(<Scene drawn={draw(2)} />);
    const rendered = hook().renderModel(shot);
    await act(() => pass(1000));
    expect(renderPose).not.toHaveBeenCalled();
    expect(await settled(rendered)).toBeInstanceOf(Blob);
    expect(renderPose).toHaveBeenCalledTimes(1);
  });

  it('renders one shot after the other, also after a failed one', async () => {
    const order: string[] = [];
    renderPose
      .mockImplementationOnce(async () => {
        order.push('first');
        throw new Error('context lost');
      })
      .mockImplementationOnce(async () => {
        order.push('second');
        return new Blob(['jpeg']);
      });
    render(<Scene drawn={draw()} />);
    const first = hook().renderModel(shot);
    const second = hook().renderModel(shot);
    expect(await settled(first)).toEqual(new Error('context lost'));
    expect(await settled(second)).toBeInstanceOf(Blob);
    expect(order).toEqual(['first', 'second']);
    expect(hook().shooting).toBe(false);
  });

  it('hands the walk HUD the photo api and the source of the model pictures', () => {
    const onKept = vi.fn();
    function Kept() {
      const shots = useModelShot(onKept);
      useEffect(() => {
        seen.hook = shots;
      });
      return null;
    }
    render(<Kept />);
    expect(hook().hud.pictures.render).toBe(hook().renderModel);
    expect(hook().hud.pictures.onKept).toBe(onKept);
    expect(typeof hook().hud.api.upload).toBe('function');
    expect(typeof hook().hud.pictures.api.upload).toBe('function');
  });
});
