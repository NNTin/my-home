import type { PhotoRequest } from '@my-home/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHome } from '../builder/buildHome';
import { mockHome, testPhoto, testRequest } from '../test/fixtures';
import { nth } from '../test/nth';
import { fakeTime } from '../test/time';
import type { Figure } from './figure';
import type { RequestSwitch } from './requestSettings';
import { useWalk } from './useWalk';
import { WalkHud, type WalkView } from './WalkHud';
import { walkLayers } from './walkLayers';
import { buildWalkWorld } from './world';

fakeTime();

const world = buildWalkWorld(mockHome, buildHome(mockHome));
const start: Figure = { x: 0.5, z: 0, y: -1.2, levelId: 'souterrain', yaw: 0, pitch: 0 };

type Api = Parameters<typeof WalkHud>[0]['api'];
const api: Api = {
  upload: async (_home, meta) => testPhoto({ pose: meta.pose }),
  update: async (id) => testPhoto({ id }),
};

const rack = testRequest({ id: 'rack', position: { x: 3, z: -2 }, reason: 'The coat rack' });
const sink = testRequest({ id: 'sink', position: null, reason: 'The window above the sink' });
const onGoTo = vi.fn<(request: PhotoRequest) => void>();

function Harness({
  requests = [rack, sink],
  shown,
}: {
  requests?: PhotoRequest[];
  shown?: boolean;
}) {
  const walk = useWalk(world, start, true);
  const [view, setView] = useState<WalkView>('first');
  const [requestsShown, show] = useState(shown ?? true);
  const requestSwitch: RequestSwitch | undefined =
    shown === undefined ? undefined : { shown: requestsShown, show };
  return (
    <WalkHud
      homeId="mock-home"
      walk={walk}
      describe={() => 'Hallway'}
      view={view}
      onView={setView}
      onExit={() => undefined}
      api={api}
      requests={requests}
      {...(requestSwitch && { requestSwitch })}
      roomIdOf={() => 'souterrain-hallway'}
      onGoTo={onGoTo}
      sensors
    />
  );
}

const trigger = (count = 2) => screen.getByRole('button', { name: `Requests (${count})` });
const list = () => screen.queryByRole('region', { name: 'Photo requests' });
const openList = () => screen.getByRole('region', { name: 'Photo requests' });
const options = () => screen.queryByRole('region', { name: 'Walk options' });
const optionsToggle = () => screen.getByRole('button', { name: 'Walk options' });
const top = () => walkLayers()?.top;
const escape = () => act(() => walkLayers()?.close());

describe('the Requests list in Walk', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    onGoTo.mockClear();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('has a title with the count and a close control that gives the focus back', () => {
    render(<Harness />);
    expect(list()).toBeNull();
    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute('aria-pressed', 'true');
    const open = within(openList());
    expect(open.getByText('Photo requests (2)')).toBeInTheDocument();
    expect(open.getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(open.getByRole('button', { name: 'Close photo requests' }));
    expect(list()).toBeNull();
    expect(trigger()).toHaveAttribute('aria-pressed', 'false');
    expect(trigger()).toHaveFocus();
  });

  it('keeps the pad, the view button, its own button and the shutter beside the open list', () => {
    const { container } = render(<Harness />);
    fireEvent.click(trigger());
    const child = (selector: string) =>
      container.querySelector<HTMLElement>(`.walk-controls.listing > ${selector}`);
    expect(child('.joystick')).not.toBeNull();
    expect(child('.walk-requests')).toBe(list());
    const actions = within(
      screen.getByRole('button', { name: 'Overview' }).parentElement ?? container,
    );
    expect(child('.walk-actions')).toContainElement(trigger());
    expect(actions.getByRole('button', { name: 'Overview' })).toBeInTheDocument();
    expect(actions.getByRole('button', { name: 'Requests (2)' })).toBeInTheDocument();
    expect(actions.getByLabelText('Take photo')).toBeInTheDocument();
    fireEvent.click(trigger());
    expect(container.querySelector('.walk-controls.listing')).toBeNull();
  });

  it('shows the count as a badge on its button, as Photos does', () => {
    const { container, rerender } = render(<Harness />);
    const badge = () => container.querySelector('.walk-requests-trigger sakuga-badge');
    expect(badge()).toHaveAttribute('data-count', '2');
    expect(badge()).toHaveAttribute('shown');
    expect(badge()).toHaveAttribute('aria-hidden', 'true');
    rerender(<Harness requests={[rack]} />);
    expect(badge()).toHaveAttribute('data-count', '1');
    expect(trigger(1)).toBeInTheDocument();
    rerender(<Harness requests={[]} />);
    expect(badge()).toBeNull();
    expect(screen.queryByRole('button', { name: /^Requests/ })).toBeNull();
  });

  it('closes on Go there and puts the figure on the spot', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.click(within(openList()).getByRole('button', { name: 'Go there' }));
    expect(onGoTo).toHaveBeenCalledWith(rack);
    expect(list()).toBeNull();
  });

  it('is gone with its last open request, leaving nothing for Escape to close', () => {
    const { rerender } = render(<Harness />);
    fireEvent.click(trigger());
    expect(top()).toBe('requests');
    rerender(<Harness requests={[]} />);
    expect(list()).toBeNull();
    expect(top()).toBeUndefined();
  });

  it('shows each reason in two lines, in normal weight, with more and less where it is longer', () => {
    const long = testRequest({ id: 'long', position: null, reason: 'A reason of seven lines' });
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.textContent === long.reason && this.classList.contains('clamped') ? 140 : 40;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    render(<Harness requests={[rack, long]} />);
    fireEvent.click(trigger());
    const items = within(openList()).getAllByRole('listitem');
    const reason = (item: HTMLElement) => within(item).getByText(/coat rack|seven lines/);
    expect(reason(nth(items, 0))).toHaveClass('clamped');
    expect(reason(nth(items, 0)).closest('strong')).toBeNull();
    expect(within(nth(items, 0)).queryByRole('button', { name: 'more' })).toBeNull();
    const more = within(nth(items, 1)).getByRole('button', { name: 'more' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(reason(nth(items, 1))).not.toHaveClass('clamped');
    const less = within(nth(items, 1)).getByRole('button', { name: 'less' });
    expect(less).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(less);
    expect(reason(nth(items, 1))).toHaveClass('clamped');
    vi.restoreAllMocks();
  });

  it('still lists every open request with the Photo requests switch off, and says so on its button', () => {
    render(<Harness shown={false} />);
    expect(options()).toBeNull();
    const crossed = screen.getByRole('button', { name: 'Requests (2), hidden' });
    expect(crossed).toHaveAttribute('title', 'Photo requests hidden: the list still opens');
    expect(crossed.parentElement).toHaveClass('requests-hidden');
    fireEvent.click(crossed);
    expect(within(openList()).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(openList()).getByRole('button', { name: 'Close photo requests' }));
    fireEvent.click(optionsToggle());
    const toggle = screen.getByRole('switch', { name: 'Photo requests' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(screen.getByRole('switch', { name: 'Photo requests' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(trigger()).toBeInTheDocument();
    expect(trigger().parentElement).not.toHaveClass('requests-hidden');
  });
});

describe("Escape and Walk's own layers", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.restoreAllMocks();
  });

  it('has nothing to close in a fresh Walk, and nothing once Walk is left', () => {
    const { unmount } = render(<Harness />);
    expect(walkLayers()).toBeDefined();
    expect(top()).toBeUndefined();
    unmount();
    expect(walkLayers()).toBeUndefined();
  });

  it('closes the list, and gives the focus to its button', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    expect(top()).toBe('requests');
    escape();
    expect(list()).toBeNull();
    expect(trigger()).toHaveFocus();
    expect(top()).toBeUndefined();
  });

  it('closes the options, and gives the focus to their toggle', () => {
    render(<Harness />);
    fireEvent.click(optionsToggle());
    expect(top()).toBe('options');
    escape();
    expect(options()).toBeNull();
    expect(optionsToggle()).toHaveFocus();
    expect(top()).toBeUndefined();
  });

  it('has one of the list and the options open at a time', () => {
    render(<Harness />);
    fireEvent.click(optionsToggle());
    fireEvent.click(trigger());
    expect(options()).toBeNull();
    expect(top()).toBe('requests');
    fireEvent.click(optionsToggle());
    expect(list()).toBeNull();
    expect(top()).toBe('options');
    escape();
    expect(top()).toBeUndefined();
  });

  it('closes the compass calibration before the options it was opened from', () => {
    vi.stubGlobal('DeviceOrientationEvent', class {});
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    render(<Harness />);
    fireEvent.click(optionsToggle());
    fireEvent.click(screen.getByRole('radio', { name: /Sensors/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Calibrate' }));
    const calibration = () => screen.queryByRole('region', { name: 'Calibrate the compass' });
    expect(calibration()).not.toBeNull();
    expect(top()).toBe('calibrate');
    escape();
    expect(calibration()).toBeNull();
    expect(screen.getByRole('button', { name: 'Calibrate' })).toHaveFocus();
    expect(top()).toBe('options');
    fireEvent.click(screen.getByRole('button', { name: 'Calibrate' }));
    fireEvent.click(trigger());
    expect(calibration()).toBeNull();
    expect(top()).toBe('requests');
    vi.unstubAllGlobals();
  });

  it('closes the viewfinder before the list under it, one press each', async () => {
    const track = { stop: vi.fn(), kind: 'video' };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          Promise.resolve({ getTracks: () => [track], getVideoTracks: () => [track] }),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    render(<Harness />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    expect(await screen.findByRole('region', { name: 'Camera' })).toBeInTheDocument();
    expect(top()).toBe('viewfinder');
    escape();
    expect(screen.queryByRole('region', { name: 'Camera' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Take photo' })).toHaveFocus();
    expect(list()).not.toBeNull();
    expect(top()).toBe('requests');
    escape();
    expect(list()).toBeNull();
    expect(top()).toBeUndefined();
  });

  it('holds a photo just taken: the sheet is a task, ended by its own buttons', async () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const shutter = screen.getByLabelText('Take photo');
    fireEvent.click(shutter);
    fireEvent.change(shutter, { target: { files: [new File(['x'], 'photo.jpg')] } });
    expect(await screen.findByRole('region', { name: 'New photo' })).toBeInTheDocument();
    expect(top()).toBe('task');
    escape();
    expect(screen.getByRole('region', { name: 'New photo' })).toBeInTheDocument();
    expect(top()).toBe('task');
  });
});
