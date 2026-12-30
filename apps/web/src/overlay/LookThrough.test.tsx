import { EMEET_PIXY_CAMERA, fovAt } from '@my-home/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lensView, lookStore, useLooking } from '../cameras/look';
import { ptzStore, type PlacedCamera } from '../cameras/ptz-store';
import { LookThrough } from './LookThrough';
import { PtzPanel } from './PtzPanel';

const ID = 'souterrain-emeet-pixy-1';
const camera: PlacedCamera = { capability: EMEET_PIXY_CAMERA, home: { pan: 0, tilt: 0, zoom: 1 } };
const FRAME = { width: 1600, height: 900 };

function Looking({ compact = false, onCompact = () => undefined }) {
  const id = useLooking();
  const look = id && {
    selected: { id, camera },
    view: lensView(
      { position: [0, 0, 0], rotationY: 0 },
      ptzStore.of(id, camera),
      camera.capability,
    ),
  };
  return <LookThrough look={look || undefined} compact={compact} onCompact={onCompact} />;
}

const frame = () => {
  const element = screen.getByTestId('look-frame');
  element.getBoundingClientRect = () => new DOMRect(0, 0, FRAME.width, FRAME.height);
  return element;
};
const state = () => ptzStore.of(ID, camera);
const view = () => screen.queryByRole('region', { name: "The camera's view" });

afterEach(() => {
  act(() => lookStore.leave());
  ptzStore.clear();
});

describe('looking through a camera', () => {
  it('opens from Look through in the PTZ panel, and its button and ✕ leave it', () => {
    render(
      <>
        <PtzPanel selected={{ id: ID, camera }} editing={false} />
        <Looking />
      </>,
    );
    const panel = within(screen.getByRole('group', { name: 'Pan, tilt and zoom' }));
    expect(view()).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Look through' }));
    expect(view()).not.toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Leave this view' }));
    expect(view()).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Look through' }));
    fireEvent.click(
      within(view() ?? document.body).getByRole('button', { name: 'Close camera view' }),
    );
    expect(view()).toBeNull();
    expect(panel.getByRole('button', { name: 'Look through' })).toBeInTheDocument();
  });

  it('pans and tilts by a drag, zooms by a pinch and by the wheel, within the limits', () => {
    act(() => lookStore.through(ID));
    render(<Looking />);
    const surface = frame();
    const { horizontal } = fovAt(1, EMEET_PIXY_CAMERA);
    fireEvent.pointerDown(surface, { pointerId: 1, clientX: 800, clientY: 450 });
    fireEvent.pointerMove(surface, { pointerId: 1, clientX: 400, clientY: 450 });
    expect(state().pan).toBeCloseTo(horizontal / 4, 6);
    fireEvent.pointerMove(surface, { pointerId: 1, clientX: 400, clientY: 300 });
    expect(state().tilt).toBeLessThan(0);
    fireEvent.pointerDown(surface, { pointerId: 2, clientX: 600, clientY: 300 });
    fireEvent.pointerMove(surface, { pointerId: 2, clientX: 800, clientY: 300 });
    expect(state().zoom).toBe(EMEET_PIXY_CAMERA.zoom[1]);
    fireEvent.pointerMove(surface, { pointerId: 2, clientX: 700, clientY: 300 });
    expect(state().zoom).toBeCloseTo(1.5 * (300 / 400), 6);
    fireEvent.pointerUp(surface, { pointerId: 2 });
    fireEvent.pointerUp(surface, { pointerId: 1 });
    fireEvent.wheel(surface, { deltaY: 1e5 });
    expect(state().zoom).toBe(EMEET_PIXY_CAMERA.zoom[0]);
    fireEvent.wheel(surface, { deltaY: -100 });
    expect(state().zoom).toBeGreaterThan(1);
    fireEvent.pointerDown(surface, { pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(surface, { pointerId: 1, clientX: 1e6, clientY: -1e6 });
    expect([state().pan, state().tilt]).toEqual([
      EMEET_PIXY_CAMERA.pan[0],
      EMEET_PIXY_CAMERA.tilt[0],
    ]);
  });

  it('brings a compact PTZ bar on a phone and collapses the sheet once', () => {
    const onCompact = vi.fn();
    act(() => lookStore.through(ID));
    render(<Looking compact onCompact={onCompact} />);
    expect(onCompact).toHaveBeenCalledTimes(1);
    const bar = within(
      within(view() ?? document.body).getByRole('group', { name: 'Pan, tilt and zoom' }),
    );
    fireEvent.click(bar.getByRole('button', { name: 'Pan right' }));
    fireEvent.click(bar.getByRole('button', { name: 'Zoom in' }));
    expect(state()).toEqual({ pan: 5, tilt: 0, zoom: 1.1 });
    expect(bar.getByRole('button', { name: 'Zoom out' })).not.toBeDisabled();
    fireEvent.click(bar.getByRole('button', { name: 'Home' }));
    expect(state()).toEqual(camera.home);
    expect(bar.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
  });
});
