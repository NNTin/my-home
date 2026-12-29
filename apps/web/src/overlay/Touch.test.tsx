import { RoomId, typeId } from '@my-home/shared';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import {
  HUD_ROW_HEIGHT,
  HUD_TOP_HEIGHT,
  markToolbarInputs,
  toolbarInView,
  toolbarPosition,
} from '../scene/ItemToolbar';
import { markerScale, markerTapRadius } from '../scene/PhotoMarkers';
import type { SceneProps } from '../scene/Scene';
import { fakeApi } from '../test/fakeApi';
import { enterEditMode } from '../test/editMode';
import { testPhoto, testPlacement } from '../test/fixtures';
import { stubScreen } from '../test/screen';
import { FurnitureToolbar } from './FurnitureToolbar';
import { HINTS_SEEN_KEY, useNoticeAfter } from './Hints';
import { stageStatusText } from './StageTools';
import { useKeyboardViewport } from './useKeyboardViewport';

let lastScene: SceneProps | undefined;
vi.mock('../scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));

const sheet = () => screen.getByRole('region', { name: 'Panels' });
const furniture = () => lastScene?.furniture ?? [];

async function open(
  mode: Parameters<typeof stubScreen>[0],
  options?: Parameters<typeof fakeApi>[0],
) {
  const turn = stubScreen(mode);
  const api = fakeApi(options);
  render(<App />);
  await screen.findByTestId('scene');
  await turn.listening();
  return { turn, api };
}

const bed = testPlacement({ id: 'bed-1', name: 'Bed' });

async function openWithBed(mode: Parameters<typeof stubScreen>[0]) {
  enterEditMode();
  const result = await open(mode, { placements: [bed] });
  await vi.waitFor(() => expect(furniture()).toHaveLength(1));
  return result;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  lastScene = undefined;
  window.history.replaceState(null, '', '/');
});

describe('furniture by touch', () => {
  it('floats a toolbar next to the selected item on a phone, and none on a desktop', async () => {
    const { turn } = await openWithBed('portrait');
    expect(lastScene?.touch).toBe(true);
    expect(lastScene?.toolbar).toBeUndefined();

    act(() => lastScene!.handlers.onSelect('bed-1'));
    expect(lastScene?.toolbar?.name).toBe('Bed');
    expect(sheet()).toHaveClass('sheet-collapsed');

    turn('desktop');
    expect(lastScene?.touch).toBe(false);
    expect(lastScene?.toolbar).toBeUndefined();
    expect(lastScene?.handlers.onLongPress).toBeUndefined();
  });

  it('rotates, duplicates and deletes from the toolbar', async () => {
    await openWithBed('portrait');
    act(() => lastScene!.handlers.onSelect('bed-1'));
    const before = furniture()[0]!.rotationY;

    act(() => lastScene!.toolbar!.onRotate(1));
    expect(furniture()[0]!.rotationY).not.toBe(before);
    act(() => lastScene!.toolbar!.onRotate(-1));
    expect(furniture()[0]!.rotationY).toBeCloseTo(before);

    act(() => lastScene!.toolbar!.onDuplicate());
    expect(furniture()).toHaveLength(2);
    expect(furniture().find((f) => f.selected)?.id).not.toBe('bed-1');

    act(() => lastScene!.toolbar!.onDelete());
    expect(furniture().map((f) => f.id)).toEqual(['bed-1']);
    expect(lastScene?.toolbar).toBeUndefined();
  });

  it('raises and lowers a wall cabinet by 5 cm and drags it along its wall', async () => {
    enterEditMode();
    const cabinet = testPlacement({
      id: 'cab-1',
      name: 'Kitchen · Wall cabinet',
      typeId: typeId('kitchen.wall-cabinet'),
      roomId: RoomId.parse('souterrain-kitchen'),
      position: { x: 3, z: -3.675 },
      mounting: 'wall',
      elevation: 1.33,
    });
    await open('portrait', {
      placements: [
        cabinet,
        testPlacement({
          id: 'light-1',
          typeId: typeId('fixture.downlight'),
          mounting: 'ceiling',
          position: { x: 3, z: -2 },
        }),
      ],
    });
    await vi.waitFor(() => expect(furniture()).toHaveLength(2));
    const y = () => furniture().find((f) => f.id === 'cab-1')!.position[1];
    const start = y();
    act(() => lastScene!.handlers.onSelect('cab-1'));
    act(() => lastScene!.toolbar!.onRaise!(5));
    expect(y()).toBeCloseTo(start + 0.05);
    act(() => lastScene!.toolbar!.onRaise!(-10));
    expect(y()).toBeCloseTo(start - 0.05);
    act(() => lastScene!.handlers.onMoveStart('cab-1'));
    act(() => lastScene!.handlers.onMove('cab-1', [4, -3]));
    act(() => lastScene!.handlers.onDragEnd());
    const moved = furniture().find((f) => f.id === 'cab-1')!;
    expect(moved.position[0]).toBeCloseTo(4);
    expect(moved.position[2]).toBeCloseTo(-3.675);
    act(() => lastScene!.handlers.onSelect('light-1'));
    expect(lastScene!.toolbar!.onRaise).toBeUndefined();
  });

  it('opens the furniture panel from "more" and from a long press', async () => {
    await openWithBed('portrait');
    act(() => lastScene!.handlers.onSelect('bed-1'));
    act(() => lastScene!.toolbar!.onMore());
    expect(sheet()).toHaveClass('sheet-half');
    const inspector = within(screen.getByRole('region', { name: 'Furniture' }));
    expect(within(sheet()).getByRole('heading', { name: 'Bed' })).toBeInTheDocument();
    expect(inspector.getByLabelText('Selected item')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close the panel' }));
    expect(sheet()).toHaveClass('sheet-collapsed');
    act(() => lastScene!.handlers.onSelect(undefined));

    const at = furniture()[0]!.position;
    act(() => lastScene!.handlers.onMoveStart('bed-1'));
    act(() => lastScene!.handlers.onLongPress!('bed-1'));
    expect(sheet()).toHaveClass('sheet-half');
    expect(furniture()[0]).toMatchObject({ selected: true, position: at });
    expect(screen.queryByRole('status', { name: 'Status' })).not.toBeInTheDocument();
  });

  it('has no toolbar while walking', async () => {
    await openWithBed('portrait');
    act(() => lastScene!.handlers.onSelect('bed-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Walk and take photos' }));
    expect(lastScene?.toolbar).toBeUndefined();
  });
});

describe('FurnitureToolbar', () => {
  it('names the item and offers its tools as labelled buttons', () => {
    const on = { onRotate: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onMore: vi.fn() };
    render(
      <FurnitureToolbar name="Round table" href="/catalog/furniture/furniture.table" {...on} />,
    );
    const bar = within(screen.getByRole('toolbar', { name: 'Round table: edit' }));
    expect(bar.getByRole('link', { name: 'Open piece page' })).toHaveAttribute(
      'href',
      '/catalog/furniture/furniture.table',
    );
    fireEvent.click(bar.getByRole('button', { name: 'Rotate left' }));
    fireEvent.click(bar.getByRole('button', { name: 'Rotate right' }));
    expect(on.onRotate.mock.calls).toEqual([[1], [-1]]);
    fireEvent.click(bar.getByRole('button', { name: 'Duplicate' }));
    fireEvent.click(bar.getByRole('button', { name: 'Delete' }));
    fireEvent.click(bar.getByRole('button', { name: /More/ }));
    expect(on.onDuplicate).toHaveBeenCalledOnce();
    expect(on.onDelete).toHaveBeenCalledOnce();
    expect(on.onMore).toHaveBeenCalledOnce();
  });
});

describe('toolbarPosition', () => {
  const view = { width: 390, height: 600 };
  it('puts the bar’s foot above the item, so the bar leaves it in sight', () => {
    expect(toolbarPosition([195, 300], view)).toEqual([195, 288]);
  });
  it('stays inside the view near its edges', () => {
    expect(toolbarPosition([10, 300], view)[0]).toBe(188);
    expect(toolbarPosition([385, 300], view)[0]).toBe(202);
    expect(toolbarPosition([195, 900], view)[1]).toBe(536);
  });
  it('keeps its top under the top bar, whose Walk and level buttons lie over it (z 19)', () => {
    const [, y] = toolbarPosition([195, 20], view);
    expect(y).toBe(208);
    expect(y - 96).toBeGreaterThanOrEqual(HUD_TOP_HEIGHT);
  });
  it('keeps clear of the row of controls at the bottom of the view (Edit, Views, Tools)', () => {
    const [, y] = toolbarPosition([340, 590], view);
    expect(y).toBeLessThanOrEqual(view.height - HUD_ROW_HEIGHT);
  });
  it('is centred in a view narrower than itself', () => {
    expect(toolbarPosition([10, 300], { width: 300, height: 600 })[0]).toBe(150);
  });

  it('leaves its inputs on the toolbar for the phone smoke to print', () => {
    const float = document.createElement('div');
    markToolbarInputs(float, [88.4, 301.6], { width: 176, height: 844 });
    expect(float.dataset).toMatchObject({ anchor: '88,302', view: '176x844' });
  });
});

describe('toolbarInView', () => {
  it('shows the toolbar for an item in the picture or just beside it', () => {
    expect(toolbarInView({ x: 0, y: 0, z: 0.5 })).toBe(true);
    expect(toolbarInView({ x: -1.1, y: 0.9, z: 0.9 })).toBe(true);
  });
  it('hides it for an item behind the camera or well off-screen', () => {
    expect(toolbarInView({ x: 0.2, y: -0.3, z: 1.4 })).toBe(false);
    expect(toolbarInView({ x: 1.6, y: 0, z: 0.5 })).toBe(false);
    expect(toolbarInView({ x: 0, y: -2, z: 0.5 })).toBe(false);
  });
});

describe('markerTapRadius', () => {
  it('is the comfortable target up close, larger for a finger', () => {
    expect(markerTapRadius(1, false)).toBe(0.2);
    expect(markerTapRadius(1, true)).toBe(0.4);
  });
  it('stops growing with the marker, but always covers the ball that is drawn', () => {
    expect(markerTapRadius(2, true)).toBe(0.8);
    expect(markerTapRadius(5, true)).toBe(0.8);
    expect(markerTapRadius(3, false)).toBeCloseTo(0.4);
    expect(markerTapRadius(3, false)).toBeGreaterThan(0.07 * 3);
  });
});

describe('markerScale', () => {
  it('draws a camera marker life-size up close and larger from afar, up to a limit', () => {
    expect(markerScale(2)).toBe(1);
    expect(markerScale(7)).toBe(1);
    expect(markerScale(14)).toBe(2);
    expect(markerScale(500)).toBe(3);
  });
});

describe('the foot of the 3D view on a phone', () => {
  it('resets the view, except while looking from a photo', async () => {
    const reset = vi.fn();
    await open('portrait', { photos: [testPhoto({ id: 'hallway' })] });
    lastScene!.resetViewRef!.current = reset;
    fireEvent.click(screen.getByRole('button', { name: /Reset view/ }));
    expect(reset).toHaveBeenCalledOnce();

    act(() => lastScene!.onSelectPhoto!('hallway'));
    fireEvent.click(await screen.findByRole('button', { name: 'View from here' }));
    expect(lastScene?.viewpoint).toBeDefined();
    expect(screen.queryByRole('button', { name: /Reset view/ })).not.toBeInTheDocument();
  });

  it('has "Reset view" and "Views" on a desktop and on a phone, and neither while walking', async () => {
    const reset = vi.fn();
    const { turn } = await open('desktop');
    lastScene!.resetViewRef!.current = reset;
    fireEvent.click(screen.getByRole('button', { name: /Reset view/ }));
    expect(reset).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Views' })).toBeInTheDocument();
    turn('portrait');
    expect(screen.getByRole('button', { name: /Reset view/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Views' }));
    expect(screen.getByRole('region', { name: 'Views' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Views' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Walk and take photos' }));
    expect(screen.queryByRole('button', { name: /Reset view/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Views' })).not.toBeInTheDocument();
  });

  it('shows that an edit is saved while the sheet is closed, never as a draft', async () => {
    await openWithBed('portrait');
    expect(screen.queryByRole('status', { name: 'Status' })).not.toBeInTheDocument();
    act(() => lastScene!.handlers.onSelect('bed-1'));
    act(() => lastScene!.toolbar!.onRotate(1));
    const said = screen.getByRole('status', { name: 'Status' });
    expect(said).not.toHaveTextContent('Draft: review to save');
    await vi.waitFor(() => expect(said).toHaveTextContent('Saved'));
  });
});

describe('stageStatusText', () => {
  const quiet = { loading: false, save: 'saved' as const, edited: false, photosError: undefined };
  it('is silent when nothing is going on', () => {
    expect(stageStatusText(quiet)).toBeUndefined();
  });
  it('reports loading, saving and saved', () => {
    expect(stageStatusText({ ...quiet, loading: true })?.text).toBe('Loading furniture…');
    expect(stageStatusText({ ...quiet, save: 'pending' })).toEqual({
      text: 'Saving…',
      warn: false,
    });
    expect(stageStatusText({ ...quiet, save: 'saving' })).toEqual({ text: 'Saving…', warn: false });
    expect(stageStatusText({ ...quiet, edited: true })).toEqual({ text: 'Saved', warn: false });
  });
  it('warns about what needs attention', () => {
    expect(stageStatusText({ ...quiet, save: 'offline' })).toMatchObject({ warn: true });
    expect(stageStatusText({ ...quiet, save: 'conflict' })?.text).toMatch(/Changed elsewhere/);
    expect(stageStatusText({ ...quiet, save: 'rejected' })?.text).toMatch(/Not saved/);
    expect(
      stageStatusText({ ...quiet, loading: true, photosError: { sentence: 'boom' } }),
    ).toMatchObject({
      text: expect.stringMatching(/^Photos/) as string,
      warn: true,
    });
  });
});

describe('first-run hints', () => {
  const hints = () => screen.queryByRole('complementary', { name: 'How to use the viewer' });

  it('shows once on a phone and stays away once closed', async () => {
    await open('portrait');
    expect(hints()).toHaveTextContent(/Drag to turn the view/);
    expect(hints()).toHaveTextContent(/Open a panel from Tools/);
    expect(hints()).toHaveTextContent(/Walk lets you walk/);
    fireEvent.click(within(hints()!).getByRole('button', { name: 'Close the hints' }));
    expect(hints()).not.toBeInTheDocument();
    expect(localStorage.getItem(HINTS_SEEN_KEY)).not.toBeNull();
  });

  it('does not show again in the same browser', async () => {
    localStorage.setItem(HINTS_SEEN_KEY, 'earlier');
    await open('portrait');
    expect(hints()).not.toBeInTheDocument();
  });

  it('shows the Tools instruction in landscape and is omitted on desktop', async () => {
    const { turn } = await open('landscape');
    expect(hints()).toHaveTextContent(/Open a panel from Tools/);
    turn('desktop');
    expect(hints()).not.toBeInTheDocument();
  });

  it('is left out with ?hints=off, without counting as seen', async () => {
    window.history.replaceState(null, '', '/?hints=off');
    await open('portrait');
    expect(hints()).not.toBeInTheDocument();
    expect(localStorage.getItem(HINTS_SEEN_KEY)).toBeNull();
  });

  it('holds a notice back until they are closed, and shows no notice twice', () => {
    const first = { message: 'Showing a faster view on this device' };
    const { result, rerender } = renderHook(
      ({ waiting, notice }: { waiting: boolean; notice: { message: string } | undefined }) =>
        useNoticeAfter(waiting, notice),
      { initialProps: { waiting: true, notice: undefined as { message: string } | undefined } },
    );
    expect(result.current).toBeUndefined();
    rerender({ waiting: true, notice: first });
    expect(result.current).toBeUndefined();
    rerender({ waiting: false, notice: first });
    expect(result.current).toBe(first);
    rerender({ waiting: true, notice: first });
    expect(result.current).toBe(first);
  });

  it('is not shown while walking', async () => {
    window.history.replaceState(null, '', '/?walk=first');
    await open('portrait');
    expect(hints()).not.toBeInTheDocument();
  });
});

describe('useKeyboardViewport', () => {
  function stubViewport(width: number, height: number) {
    const viewport = Object.assign(new EventTarget(), { width, height });
    vi.stubGlobal('visualViewport', viewport);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    return (next: { width?: number; height?: number }) => {
      Object.assign(viewport, next);
      viewport.dispatchEvent(new Event('resize'));
    };
  }
  function Probe({ enabled }: { enabled: boolean }) {
    useKeyboardViewport(enabled);
    return null;
  }
  const root = document.documentElement;

  it('keeps the app in what the keyboard leaves free, and lets go when it closes', () => {
    const resize = stubViewport(390, 844);
    const { unmount } = render(<Probe enabled />);
    expect(root).not.toHaveClass('keyboard-open');

    resize({ height: 508 });
    expect(root).toHaveClass('keyboard-open');
    expect(root.style.getPropertyValue('--app-height')).toBe('508px');

    resize({ height: 790 });
    expect(root).not.toHaveClass('keyboard-open');
    expect(root.style.getPropertyValue('--app-height')).toBe('');

    resize({ height: 508 });
    unmount();
    expect(root).not.toHaveClass('keyboard-open');
    expect(root.style.getPropertyValue('--app-height')).toBe('');
  });

  it('starts over when the phone is turned', () => {
    const resize = stubViewport(390, 844);
    render(<Probe enabled />);
    resize({ width: 844, height: 390 });
    expect(root).not.toHaveClass('keyboard-open');
    resize({ height: 170 });
    expect(root).toHaveClass('keyboard-open');
  });

  it('does nothing on a desktop screen', () => {
    const resize = stubViewport(1440, 900);
    render(<Probe enabled={false} />);
    resize({ height: 300 });
    expect(root).not.toHaveClass('keyboard-open');
  });
});
