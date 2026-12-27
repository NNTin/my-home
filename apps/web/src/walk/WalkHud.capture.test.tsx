import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHome } from '../builder/buildHome';
import { SceneClock } from '../overlay/SceneClock';
import { answer, asked, discardPhoto } from '../test/ask';
import { mockHome, testPhoto } from '../test/fixtures';
import { fakeTime } from '../test/time';
import type { Figure } from './figure';
import { useWalk } from './useWalk';
import { WalkHud, type WalkView } from './WalkHud';
import { walkLayers } from './walkLayers';
import { buildWalkWorld } from './world';

fakeTime();

const world = buildWalkWorld(mockHome, buildHome(mockHome));
const start: Figure = { x: 0.5, z: 0, y: -1.2, levelId: 'souterrain', yaw: 0, pitch: 0 };
const upload = vi.fn(async () => testPhoto());
const noop = () => {};

function Harness() {
  const walk = useWalk(world, start, true);
  const [view, setView] = useState<WalkView>('first');
  return (
    <WalkHud
      homeId="mock-home"
      walk={walk}
      describe={() => 'Hallway'}
      view={view}
      onView={setView}
      onExit={noop}
      api={{ upload, update: async (id) => testPhoto({ id }) }}
      sensors
    />
  );
}

const clock = (
  <SceneClock
    minute={735}
    simulated={false}
    open={false}
    showChip
    focusOnOpen={false}
    onToggle={noop}
    onDismiss={noop}
    onMinute={noop}
    onReset={noop}
    onScrub={noop}
  />
);

const sheet = () => screen.queryByRole('region', { name: 'New photo' });

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  upload.mockClear();
  sessionStorage.clear();
  localStorage.clear();
});

describe('a photo just taken in Walk', () => {
  it('is never lost with one tap on Discard: the paper question asks first', async () => {
    render(<Harness />);
    const file = new File(['fake image bytes'], 'photo.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Take photo'), { target: { files: [file] } });
    await screen.findByLabelText('Note');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(asked()).toHaveAccessibleName('Discard this photo?');
    expect(sheet()).toBeInTheDocument();
    answer('Keep it');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(sheet()).toBeInTheDocument();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await discardPhoto();
    expect(sheet()).toBeNull();
    expect(upload).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });
});

describe('the scene clock in Walk', () => {
  const track = { stop: vi.fn(), kind: 'video' };
  beforeEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [track],
          getVideoTracks: () => [track],
        })),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.restoreAllMocks();
  });

  it('is not drawn while the camera inside the page is open, and comes back after', async () => {
    render(
      <>
        <Harness />
        {clock}
      </>,
    );
    const chip = () => document.querySelector('.scene-clock');
    expect(screen.getByTestId('walk-hud')).toContainElement(chip() as HTMLElement | null);
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    await screen.findByRole('region', { name: 'Camera' });
    expect(chip()).toBeNull();
    act(() => walkLayers()?.close());
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Camera' })).toBeNull());
    expect(screen.getByTestId('walk-hud')).toContainElement(chip() as HTMLElement | null);
  });
});
