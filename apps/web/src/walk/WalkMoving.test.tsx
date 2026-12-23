import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocateOptions } from '../android-measure/locate/locate-run';
import { ENDED, NO_PICTURE } from './arPhoto';
import type { Figure } from './figure';
import { NO_FRAME, useMoving, WalkMoving, type MovingControl } from './WalkMoving';

const locate = vi.hoisted(() => vi.fn());

vi.mock('../live/live-share', () => ({
  WalkShare: ({ homeId }: { homeId: string }) => <i data-testid="sharing">{homeId}</i>,
}));
vi.mock('../android-measure/locate/android-locate', () => ({ default: locate }));
vi.mock('./arJpeg', () => ({ jpegOf: vi.fn(async () => JPEG) }));

const START: Figure = { x: 1, y: 0, z: 2, yaw: 0, pitch: 0, levelId: 'souterrain' };
const LAST = { ...START, x: 4, z: 5, yaw: 1 };
const JPEG = new Blob(['jpeg'], { type: 'image/jpeg' });

function walkOf() {
  const figureRef = createRef<Figure>() as { current: Figure };
  figureRef.current = START;
  return { figureRef, track: vi.fn(), setPad: vi.fn() };
}

const picture = (width: number, height: number): ImageData => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4),
  colorSpace: 'srgb',
});
const control: { current?: Omit<MovingControl, 'root' | 'panel'> } = {};

function Harness({
  walk,
  holding = false,
}: {
  walk: ReturnType<typeof walkOf>;
  holding?: boolean;
}) {
  const { root, panel, ...moving } = useMoving(walk, holding);
  useEffect(() => {
    control.current = moving;
  });
  return (
    <div ref={root} data-testid="hud">
      <WalkMoving homeId="home" walk={walk} moving={moving} />
      <div ref={panel} data-testid="panel" />
    </div>
  );
}

function withAr(supported: boolean) {
  vi.stubGlobal('navigator', {
    ...navigator,
    xr: { isSessionSupported: vi.fn(async () => supported) },
  });
}

async function automatic(walk = walkOf()) {
  withAr(true);
  let finish!: (run: unknown) => void;
  locate.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const view = render(<Harness walk={walk} />);
  fireEvent.click(await screen.findByRole('radio', { name: /Automatic/ }));
  await vi.waitFor(() => expect(locate).toHaveBeenCalledTimes(1));
  const options = locate.mock.calls[0]?.[0] as LocateOptions;
  return { walk, options, view, finish: (run: unknown) => act(async () => finish(run)) };
}

const manual = () => screen.getByRole('radio', { name: /Manual/ });

afterEach(() => {
  vi.unstubAllGlobals();
  locate.mockReset();
});

describe('WalkMoving', () => {
  it('shares the position from the start, with no switch where the browser has no AR', async () => {
    withAr(false);
    render(<Harness walk={walkOf()} />);
    expect(await screen.findByTestId('sharing')).toHaveTextContent('home');
    expect(screen.queryByRole('radiogroup', { name: 'Moving' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share position' })).not.toBeInTheDocument();
  });

  it('walks by AR in Automatic, then goes on in Manual from where the phone was', async () => {
    const { walk, options, finish } = await automatic();
    expect(options).toMatchObject({ quiet: true, channel: 'walk' });
    expect(options).not.toHaveProperty('record');
    expect(options).not.toHaveProperty('end');
    expect(options.root).toBe(screen.getByTestId('hud'));
    expect(options.overlay).toBe(screen.getByTestId('panel'));
    expect(walk.setPad).toHaveBeenCalledWith(0, 0);
    expect(screen.queryByTestId('sharing')).not.toBeInTheDocument();
    await finish({ outcome: { error: null }, last: LAST });
    expect(walk.track).toHaveBeenCalledWith(LAST);
    expect(manual()).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByTestId('sharing')).toBeInTheDocument();
  });

  it('moves the figure with every tracked pose, but not while a photo holds it', async () => {
    const { walk, options, view, finish } = await automatic();
    const first = { ...START, x: 2 };
    options.onPose?.(first);
    expect(walk.track).toHaveBeenLastCalledWith(first);
    view.rerender(<Harness walk={walk} holding />);
    options.onPose?.({ ...START, x: 3 });
    expect(walk.track).toHaveBeenCalledTimes(1);
    view.rerender(<Harness walk={walk} />);
    options.onPose?.(LAST);
    expect(walk.track).toHaveBeenLastCalledWith(LAST);
    view.rerender(<Harness walk={walk} holding />);
    await finish({ outcome: { error: null }, last: START });
    expect(walk.track).toHaveBeenCalledTimes(2);
  });

  it('ends the session when Manual is chosen in the switch, and stays where the phone was', async () => {
    const { walk, options, finish } = await automatic();
    options.onPose?.(LAST);
    fireEvent.click(manual());
    expect(options.scope.ended).toBe(true);
    expect(manual()).toHaveAttribute('aria-checked', 'true');
    options.onPose?.({ ...START, x: 9 });
    await finish({ outcome: { error: 'ended' }, last: { ...START, x: 9 } });
    expect(walk.track.mock.calls).toEqual([[LAST]]);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(await screen.findByTestId('sharing')).toBeInTheDocument();
  });

  it('waits for the session to have ended when it is stopped', async () => {
    const { finish } = await automatic();
    let stopped = false;
    const stopping = (async () => {
      await control.current?.stop();
      stopped = true;
    })();
    await Promise.resolve();
    expect(stopped).toBe(false);
    await finish({ outcome: { error: null } });
    await stopping;
    expect(stopped).toBe(true);
    await expect(control.current?.stop()).resolves.toBeUndefined();
  });

  it('ends the session when walk mode is left', async () => {
    const { options, view } = await automatic();
    view.unmount();
    expect(options.scope.ended).toBe(true);
  });

  it('takes a photo from the running session only, and says so', async () => {
    withAr(true);
    render(<Harness walk={walkOf()} />);
    await act(async () => expect(await control.current?.photo()).toBeUndefined());
    expect(screen.getByRole('status')).toHaveTextContent('No photo: Automatic is not running');
  });

  it('hands on the session’s camera picture as a JPEG with its size and field of view', async () => {
    const { walk, options, finish } = await automatic();
    const taken = control.current?.photo();
    options.onPose?.(LAST);
    options.photos?.frame(() => ({ image: picture(4, 2), fovH: 1.1 }));
    await expect(taken).resolves.toEqual({
      blob: JPEG,
      camera: { width: 4, height: 2, fovH: 1.1 },
    });
    options.onPose?.(LAST);
    expect(walk.track).not.toHaveBeenCalled();
    await finish({ outcome: { error: null } });
  });

  it('says why there is no photo, and follows the phone again', async () => {
    const { walk, options, finish } = await automatic();
    const none = control.current?.photo();
    options.photos?.frame(() => null);
    await act(async () => expect(await none).toBeUndefined());
    expect(screen.getByRole('status')).toHaveTextContent(`No photo: ${NO_PICTURE}`);
    options.onPose?.(LAST);
    expect(walk.track).toHaveBeenCalledWith(LAST);
    const late = control.current?.photo();
    await finish({ outcome: { error: null } });
    await act(async () => expect(await late).toBeUndefined());
    expect(screen.getByRole('status')).toHaveTextContent(`No photo: ${ENDED}`);
  });

  it('gives up a photo after 3 s without a camera frame, as while tracking is lost', async () => {
    const { walk, options, finish } = await automatic();
    vi.useFakeTimers();
    const none = control.current?.photo();
    await act(() => vi.advanceTimersByTimeAsync(2999));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(async () => expect(await none).toBeUndefined());
    vi.useRealTimers();
    expect(screen.getByRole('status')).toHaveTextContent(`No photo: ${NO_FRAME}`);
    options.onPose?.(LAST);
    expect(walk.track).toHaveBeenCalledWith(LAST);
    await finish({ outcome: { error: null } });
  });

  it('says why Automatic stopped and stays where it was', async () => {
    withAr(true);
    locate.mockResolvedValue({ outcome: { failed: 'no walk-mode start' } });
    const walk = walkOf();
    render(<Harness walk={walk} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Automatic/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Automatic stopped: no walk-mode start',
    );
    expect(walk.track).not.toHaveBeenCalled();
  });

  it('says why Automatic did not start', async () => {
    withAr(true);
    locate.mockRejectedValue(new Error('no camera'));
    render(<Harness walk={walkOf()} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Automatic/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Automatic did not start: no camera',
    );
  });
});
