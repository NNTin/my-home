import { EMEET_PIXY_CAMERA } from '@my-home/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ptzStore, type PlacedCamera } from '../cameras/ptz-store';
import { panText, PtzPanel, tiltText, zoomText } from './PtzPanel';

const ID = 'souterrain-emeet-pixy-1';
const camera: PlacedCamera = { capability: EMEET_PIXY_CAMERA, home: { pan: 0, tilt: 0, zoom: 1 } };

const panel = (editing = false, onSetHome = vi.fn()) => {
  render(<PtzPanel selected={{ id: ID, camera }} editing={editing} onSetHome={onSetHome} />);
  return { group: screen.getByRole('group', { name: 'Pan, tilt and zoom' }), onSetHome };
};

const state = () => ptzStore.of(ID, camera);

function slide(label: string, value: number) {
  const slider = document.querySelector(`sakuga-slider[label^="${label}"]`);
  if (!slider) throw new Error(`no ${label} slider`);
  Object.defineProperty(slider, 'valueAsNumber', { value, configurable: true });
  act(() => void fireEvent.input(slider));
}

afterEach(() => ptzStore.clear());

describe('the PTZ panel', () => {
  it('says each axis with its number and unit', () => {
    expect(panText(35)).toBe('35° right');
    expect(panText(-20.4)).toBe('20° left');
    expect(panText(0)).toBe('0°, ahead');
    expect(tiltText(15)).toBe('15° up');
    expect(tiltText(-80)).toBe('80° down');
    expect(zoomText(1.25)).toBe('1.25×');
    expect(zoomText(1)).toBe('1×');
    panel();
    act(() => void ptzStore.set(ID, { pan: 35, tilt: -10, zoom: 1.2 }, camera));
    expect(screen.getByText('35° right')).toBeInTheDocument();
    expect(screen.getByText('10° down')).toBeInTheDocument();
    expect(screen.getByText('1.2×')).toBeInTheDocument();
  });

  it('labels every control, each a button or a slider', () => {
    const { group } = panel();
    for (const name of [
      'Pan left',
      'Pan right',
      'Tilt down',
      'Tilt up',
      'Zoom out',
      'Zoom in',
      'Home',
    ])
      expect(within(group).getByRole('button', { name })).toBeInTheDocument();
    expect(within(group).getAllByRole('slider')).toHaveLength(3);
    expect(document.querySelector('sakuga-slider[label="Pan, 0°, ahead"]')).not.toBeNull();
  });

  it('turns the head by steps and by its sliders, within its limits', () => {
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Pan right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tilt up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(state()).toEqual({ pan: 5, tilt: 5, zoom: 1.1 });
    slide('Pan', 148);
    fireEvent.click(screen.getByRole('button', { name: 'Pan right' }));
    expect(state().pan).toBe(150);
    expect(screen.getByRole('button', { name: 'Pan right' })).toHaveAttribute('disabled');
    slide('Tilt', -79);
    fireEvent.click(screen.getByRole('button', { name: 'Tilt down' }));
    expect(state().tilt).toBe(-80);
    slide('Zoom', 1);
    expect(screen.getByRole('button', { name: 'Zoom out' })).toHaveAttribute('disabled');
    slide('Pan', 999);
    expect(state().pan).toBe(150);
  });

  it('takes the arrows, + and − and Home while it has the focus', () => {
    const { group } = panel();
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    fireEvent.keyDown(group, { key: 'ArrowDown' });
    fireEvent.keyDown(group, { key: '+' });
    expect(state()).toEqual({ pan: -10, tilt: -5, zoom: 1.1 });
    fireEvent.keyDown(group, { key: '-' });
    expect(state().zoom).toBeCloseTo(1);
    const unrelated = fireEvent.keyDown(group, { key: 'r' });
    expect(unrelated).toBe(true);
    fireEvent.keyDown(group, { key: 'Home' });
    expect(state()).toEqual(camera.home);
  });

  it('goes home with Home, and saves the state as home only in edit mode', () => {
    panel(false);
    act(() => void ptzStore.set(ID, { pan: -40, tilt: 15, zoom: 1.25 }, camera));
    expect(screen.queryByRole('button', { name: 'Set as home' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(state()).toEqual(camera.home);
  });

  it('saves the current state as the placement’s home parameters in edit mode', () => {
    const { onSetHome } = panel(true);
    act(() => void ptzStore.set(ID, { pan: -40.4, tilt: 15, zoom: 1.26 }, camera));
    fireEvent.click(screen.getByRole('button', { name: 'Set as home' }));
    expect(onSetHome).toHaveBeenCalledWith({ homePan: -40, homeTilt: 15, homeZoom: 1.25 });
  });
});
