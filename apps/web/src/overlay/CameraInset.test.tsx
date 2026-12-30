import { EMEET_PIXY_CAMERA } from '@my-home/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { drawnInset } from '../cameras/inset';
import { CAMERA_INSET_KEY, insetChoice } from '../cameras/insetChoice';
import { lookStore } from '../cameras/look';
import { ptzStore, type PlacedCamera } from '../cameras/ptz-store';
import { LookThrough } from './LookThrough';
import { PtzPanel } from './PtzPanel';

const ID = 'souterrain-emeet-pixy-1';
const camera: PlacedCamera = { capability: EMEET_PIXY_CAMERA, home: { pan: 0, tilt: 0, zoom: 1 } };
const RECT = { left: 1264, top: 648, width: 320, height: 180 };

afterEach(() => {
  act(() => {
    drawnInset.set(undefined);
    lookStore.leave();
  });
  ptzStore.clear();
  localStorage.removeItem(CAMERA_INSET_KEY);
  insetChoice.reread();
});

const inset = () => screen.queryByTestId('camera-inset');

describe("the camera picture's frame", () => {
  it('lies over the drawn picture, and a click on it looks through the camera', () => {
    render(<LookThrough look={undefined} compact={false} onCompact={() => undefined} />);
    expect(inset()).toBeNull();
    act(() => drawnInset.set({ id: ID, rect: RECT }));
    const frame = inset();
    expect(frame).toHaveStyle({ left: '1264px', top: '648px', width: '320px', height: '180px' });
    fireEvent.click(frame ?? document.body);
    expect(lookStore.looking()).toBe(ID);
  });

  it('closes with its ✕ without looking through, and Picture in the panel brings it back', () => {
    render(
      <>
        <PtzPanel selected={{ id: ID, camera }} editing={false} />
        <LookThrough look={undefined} compact={false} onCompact={() => undefined} />
      </>,
    );
    act(() => drawnInset.set({ id: ID, rect: RECT }));
    const picture = within(screen.getByRole('group', { name: 'Pan, tilt and zoom' })).getByRole(
      'button',
      { name: 'Picture' },
    );
    expect(picture).toHaveAttribute('pressed', 'true');
    fireEvent.click(
      within(inset() ?? document.body).getByRole('button', { name: 'Close camera picture' }),
    );
    expect(insetChoice.shown()).toBe(false);
    expect(lookStore.looking()).toBeUndefined();
    expect(picture).not.toHaveAttribute('pressed', 'true');
    fireEvent.click(picture);
    expect(insetChoice.shown()).toBe(true);
  });
});
