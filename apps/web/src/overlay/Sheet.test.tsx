import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import { fakeApi } from '../test/fakeApi';
import { enterEditMode, leaveEditMode } from '../test/editMode';
import { pointerEvent, stubScreen } from '../test/screen';
import { nearestSnap, Sheet, sheetSize, sheetTitle, type SheetSnap } from './Sheet';

vi.mock('../scene/Scene', () => ({
  Scene: () => (
    <div data-testid="scene">
      <canvas />
    </div>
  ),
}));

function Harness({ side = false, start = 'collapsed' }: { side?: boolean; start?: SheetSnap }) {
  const [snap, setSnap] = useState<SheetSnap>(start);
  return (
    <div data-testid="space">
      <button type="button" onClick={() => setSnap('half')}>
        Show view
      </button>
      <Sheet title="View" snap={snap} onSnap={setSnap} side={side}>
        <p>View content</p>
      </Sheet>
    </div>
  );
}

const sheet = () => screen.getByRole('region', { name: 'Panels' });
const header = () => sheet().querySelector('.sheet-header')!;
const close = () => screen.getByRole('button', { name: 'Close the panel' });
const grow = () => screen.getByRole('button', { name: 'Make the panel larger' });
const snapOf = () => /sheet-(collapsed|half|full)/.exec(sheet().className)?.[1];

describe('sheetSize', () => {
  it('leaves the canvas its whole space when collapsed', () => {
    expect(sheetSize('collapsed', false)).toBe('0px');
    expect(sheetSize('half', false)).toBe('50%');
    expect(sheetSize('full', false)).toBe('100%');
    expect(sheetSize('half', true)).toBe('45%');
    expect(sheetSize('full', true)).toBe('80%');
  });
});

describe('nearestSnap', () => {
  it('picks the snap point closest to where the drag ended', () => {
    expect(nearestSnap(80, 700, false)).toBe('collapsed');
    expect(nearestSnap(174, 700, false)).toBe('collapsed');
    expect(nearestSnap(176, 700, false)).toBe('half');
    expect(nearestSnap(500, 700, false)).toBe('half');
    expect(nearestSnap(560, 700, false)).toBe('full');
    expect(nearestSnap(300, 844, true)).toBe('half');
    expect(nearestSnap(600, 844, true)).toBe('full');
  });
});

describe('Sheet', () => {
  afterEach(() => vi.restoreAllMocks());

  it('hides the header and content when collapsed and supports both open sizes', () => {
    render(<Harness />);
    expect(snapOf()).toBe('collapsed');
    expect(header()).not.toBeVisible();
    expect(screen.getByText('View content')).not.toBeVisible();
    expect(screen.queryByRole('button', { name: 'Close the panel' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show view' }));
    expect(snapOf()).toBe('half');
    expect(screen.getByRole('heading', { name: 'View' })).toBeVisible();
    expect(close()).toHaveFocus();
    fireEvent.click(grow());
    expect(snapOf()).toBe('full');
    fireEvent.click(screen.getByRole('button', { name: 'Make the panel smaller' }));
    expect(snapOf()).toBe('half');
    fireEvent.click(close());
    expect(snapOf()).toBe('collapsed');
  });

  describe('dragging the sheet header', () => {
    const layOut = (axis: 'height' | 'width', collapsed: number, available: number) =>
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        const size =
          this.dataset.testid === 'space'
            ? available
            : this.classList.contains('sheet')
              ? parseFloat(this.style[axis]) || collapsed
              : collapsed;
        return { width: size, height: size } as DOMRect;
      });

    it('follows the finger and snaps to the nearest size on release', () => {
      layOut('height', 56, 700);
      render(<Harness start="half" />);
      const bar = header();

      fireEvent(bar, pointerEvent('pointerdown', 100, 680));
      fireEvent(bar, pointerEvent('pointermove', 100, 420));
      expect(sheet().style.height).toBe('316px');
      expect(sheet()).toHaveClass('dragging');

      fireEvent(bar, pointerEvent('pointerup', 100, 420));
      expect(snapOf()).toBe('half');
      expect(sheet().style.height).toBe('');
      expect(sheet()).not.toHaveClass('dragging');

      fireEvent.click(close());
      expect(snapOf()).toBe('half');
      fireEvent.click(close());
      expect(snapOf()).toBe('collapsed');
    });

    it('goes all the way up and back down', () => {
      layOut('height', 56, 700);
      render(<Harness start="half" />);
      const bar = Object.assign(header(), { setPointerCapture: vi.fn() });
      fireEvent(bar, pointerEvent('pointerdown', 100, 680));
      fireEvent(bar, pointerEvent('pointermove', 100, -400));
      expect(sheet().style.height).toBe('700px');
      fireEvent(bar, pointerEvent('pointerup', 100, -400));
      expect(snapOf()).toBe('full');

      fireEvent(bar, pointerEvent('pointerdown', 100, 20, 2));
      fireEvent(bar, pointerEvent('pointermove', 100, 900, 2));
      fireEvent(bar, pointerEvent('pointerup', 100, 900, 2));
      expect(snapOf()).toBe('collapsed');
    });

    it('treats a press that barely moves as a tap', () => {
      layOut('height', 56, 700);
      render(<Harness start="half" />);
      const resize = grow();
      fireEvent(resize, pointerEvent('pointerdown', 100, 680));
      fireEvent(resize, pointerEvent('pointermove', 102, 676));
      fireEvent(resize, pointerEvent('pointerup', 102, 676));
      expect(sheet().style.height).toBe('');
      fireEvent.click(resize);
      expect(snapOf()).toBe('full');
    });

    it('recovers from a press that is released outside the bar', () => {
      layOut('height', 56, 700);
      render(<Harness start="half" />);
      const bar = header();
      const body = screen.getByText('View content');
      const mouse = (buttons: number) => ({ pointerType: 'mouse', buttons });

      fireEvent(bar, pointerEvent('pointerdown', 100, 380, 1, mouse(1)));
      fireEvent(body, pointerEvent('pointermove', 100, 384, 1, mouse(1)));
      fireEvent(body, pointerEvent('pointerup', 100, 384, 1, mouse(0)));

      fireEvent(bar, pointerEvent('pointermove', 100, 200, 1, mouse(0)));
      fireEvent(bar, pointerEvent('pointermove', 100, 100, 1, mouse(0)));
      expect(sheet().style.height).toBe('');
      expect(sheet()).not.toHaveClass('dragging');
      expect(snapOf()).toBe('half');

      fireEvent(bar, pointerEvent('pointerdown', 100, 400, 1, mouse(1)));
      fireEvent(bar, pointerEvent('pointermove', 100, 100, 1, mouse(1)));
      expect(sheet().style.height).toBe('356px');
      fireEvent(bar, pointerEvent('pointerup', 100, 100, 1, mouse(0)));
      expect(snapOf()).toBe('half');
      expect(sheet().style.height).toBe('');
    });

    it('drops a mouse press whose release was missed outside the window', () => {
      layOut('height', 56, 700);
      render(<Harness start="half" />);
      const bar = header();
      const mouse = (buttons: number) => ({ pointerType: 'mouse', buttons });
      fireEvent(bar, pointerEvent('pointerdown', 100, 680, 1, mouse(1)));
      fireEvent(bar, pointerEvent('pointermove', 100, 300, 1, mouse(0)));
      expect(sheet().style.height).toBe('');
      expect(snapOf()).toBe('half');
      fireEvent(bar, pointerEvent('pointerdown', 100, 680, 1, mouse(1)));
      fireEvent(bar, pointerEvent('pointerdown', 100, 680, 1, mouse(1)));
      fireEvent(bar, pointerEvent('pointermove', 100, 380, 1, mouse(1)));
      expect(sheet().style.height).toBe('356px');
      fireEvent(window, pointerEvent('pointerup', 100, 380, 1, mouse(0)));
      expect(snapOf()).toBe('half');
    });

    it('is dragged sideways when it is at the side', () => {
      layOut('width', 64, 844);
      render(<Harness side start="half" />);
      expect(sheet()).toHaveClass('sheet-side');
      const bar = header();
      fireEvent(bar, pointerEvent('pointerdown', 800, 100));
      fireEvent(bar, pointerEvent('pointermove', 500, 100));
      expect(sheet().style.width).toBe('364px');
      fireEvent(bar, pointerEvent('pointerup', 500, 100));
      expect(snapOf()).toBe('half');
    });
  });
});

describe('the sheet header on a phone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    leaveEditMode();
    window.history.replaceState(null, '', '/');
  });

  async function openApp(mode: Parameters<typeof stubScreen>[0], path = '/?hints=off') {
    window.history.replaceState(null, '', path);
    const turn = stubScreen(mode);
    fakeApi();
    render(<App />);
    await screen.findByTestId('scene');
    await turn.listening();
  }

  const expectTitle = async (title: string) => {
    expect(
      await within(header() as HTMLElement).findByRole('heading', { name: title }),
    ).toBeVisible();
    expect(within(header() as HTMLElement).getByRole('button', { name: 'Close the panel' }));
    expect(screen.getAllByRole('heading', { name: title })).toHaveLength(1);
  };

  it('names every panel', () => {
    expect(sheetTitle('view')).toBe('Views');
    expect(sheetTitle('photos')).toBe('Photos');
    expect(sheetTitle('furniture', true)).toBe('Add furniture');
    expect(sheetTitle('furniture', false, 'Bed')).toBe('Bed');
  });

  it('holds the title of Views in the header row, beside the ✕', async () => {
    await openApp('portrait', '/?hints=off&panel=view');
    await expectTitle('Views');
  });

  it('holds the title of Photos in the header row, beside the ✕', async () => {
    await openApp('portrait', '/?hints=off&panel=photos');
    await expectTitle('Photos');
  });

  it('holds the title of Add furniture in the header row, beside the ✕', async () => {
    enterEditMode();
    await openApp('portrait');
    fireEvent.click(await screen.findByRole('button', { name: 'Add furniture' }));
    await screen.findByRole('region', { name: 'Add furniture' });
    await expectTitle('Add furniture');
  });
});

describe('what a full sheet covers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  async function openFull(mode: 'portrait' | 'landscape') {
    window.history.replaceState(null, '', '/?hints=off&panel=view&sheet=full');
    const turn = stubScreen(mode);
    fakeApi();
    render(<App />);
    await screen.findByTestId('scene');
    await turn.listening();
  }

  const inert = (selector: string) => document.querySelector(selector)?.closest('[inert]') !== null;

  it('upright, takes the top bar and the stage out of the Tab order, and gives them back', async () => {
    await openFull('portrait');
    expect(inert('.topbar')).toBe(true);
    expect(inert('.stage-tools')).toBe(true);
    expect(inert('[data-testid="scene"]')).toBe(true);
    expect(inert('.actor-outlet')).toBe(true);
    expect(inert('.sheet')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Make the panel smaller' }));
    expect(inert('.actor-outlet')).toBe(false);
    expect(inert('.topbar')).toBe(false);
    expect(inert('.stage-tools')).toBe(false);
    expect(inert('[data-testid="scene"]')).toBe(false);
  });

  it('held across, takes the stage’s controls out and leaves the top bar and the 3D view beside it', async () => {
    await openFull('landscape');
    expect(inert('.stage-tools')).toBe(true);
    expect(inert('.topbar')).toBe(false);
    expect(inert('[data-testid="scene"]')).toBe(false);
  });
});
