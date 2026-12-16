import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Figure } from './figure';
import { WalkMoving } from './WalkMoving';

const locate = vi.hoisted(() => vi.fn());

vi.mock('../live/live-share', () => ({
  WalkShare: ({ homeId }: { homeId: string }) => <i data-testid="sharing">{homeId}</i>,
}));
vi.mock('../android-measure/locate/android-locate', () => ({ default: locate }));

const START: Figure = { x: 1, y: 0, z: 2, yaw: 0, pitch: 0, levelId: 'souterrain' };

function walkOf() {
  const figureRef = createRef<Figure>() as { current: Figure };
  figureRef.current = START;
  return { figureRef, place: vi.fn() };
}

function withAr(supported: boolean) {
  vi.stubGlobal('navigator', {
    ...navigator,
    xr: { isSessionSupported: vi.fn(async () => supported) },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  locate.mockReset();
});

describe('WalkMoving', () => {
  it('shares the position from the start, with no switch where the browser has no AR', async () => {
    withAr(false);
    render(<WalkMoving homeId="home" walk={walkOf()} />);
    expect(await screen.findByTestId('sharing')).toHaveTextContent('home');
    expect(screen.queryByRole('radiogroup', { name: 'Moving' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share position' })).not.toBeInTheDocument();
  });

  it('walks by AR in Automatic, then goes on in Manual from where the phone was', async () => {
    withAr(true);
    let finish!: (run: unknown) => void;
    locate.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const walk = walkOf();
    render(<WalkMoving homeId="home" walk={walk} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Automatic/ }));
    await vi.waitFor(() => expect(locate).toHaveBeenCalledTimes(1));
    expect(locate.mock.calls[0]?.[0]).toMatchObject({ quiet: true, channel: 'walk' });
    expect(locate.mock.calls[0]?.[0]).not.toHaveProperty('record');
    expect(screen.queryByTestId('sharing')).not.toBeInTheDocument();
    const last = { ...START, x: 4, z: 5, yaw: 1 };
    await act(async () => finish({ outcome: { error: null }, last }));
    expect(walk.place).toHaveBeenCalledWith(last);
    expect(screen.getByRole('radio', { name: /Manual/ })).toHaveAttribute('aria-checked', 'true');
    expect(await screen.findByTestId('sharing')).toBeInTheDocument();
  });

  it('says why Automatic stopped and stays where it was', async () => {
    withAr(true);
    locate.mockResolvedValue({ outcome: { failed: 'no walk-mode start' } });
    const walk = walkOf();
    render(<WalkMoving homeId="home" walk={walk} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Automatic/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Automatic stopped: no walk-mode start',
    );
    expect(walk.place).not.toHaveBeenCalled();
  });
});
