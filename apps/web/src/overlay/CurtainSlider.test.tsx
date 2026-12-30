import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { curtainKey, curtainStore, type CurtainOf } from '../curtains/curtainState';
import { defaultSettings } from '../editor/operations';
import { ACTIONS } from '../keys/actions';
import { boundAction } from '../keys/bindings';
import { curtainText } from './CurtainSlider';
import { FurniturePanel, type PieceInfo } from './FurniturePanel';
import { PieceToolbar } from './FurnitureToolbar';

const SOUTH: CurtainOf = { id: 'window-souterrain-living-room-south', closed: 0 };

const piece = (curtain?: CurtainOf): PieceInfo => ({
  name: 'Living room · south window',
  typeName: 'Tilt-and-turn window',
  href: '/catalog/openings/window.tilt-turn',
  between: [],
  ...(curtain && { curtain }),
});

function panel(shown: PieceInfo, { editing = false, compact = false } = {}) {
  render(
    <FurniturePanel
      editing={editing}
      onCloseInspector={compact ? () => {} : undefined}
      loading={false}
      error={undefined}
      sync={{ status: 'saved', restored: false, dismissKept: () => {} }}
      levelName="Souterrain"
      selected={undefined}
      piece={shown}
      onRotate={() => {}}
      onDuplicate={() => {}}
      onDelete={() => {}}
      onElevation={() => {}}
      onMounting={() => {}}
      settings={defaultSettings}
      onSettings={() => {}}
      flagged={[]}
      onSelectItem={() => {}}
      onRelocate={() => {}}
    />,
  );
}

const slider = () => document.querySelector('sakuga-slider[label^="Curtain"]');

function slide(percent: number) {
  const host = slider();
  if (!host) throw new Error('no curtain slider');
  Object.defineProperty(host, 'valueAsNumber', { value: percent, configurable: true });
  act(() => void fireEvent.input(host));
}

afterEach(() => curtainStore.clear());

describe('the curtain slider', () => {
  it('says how far the curtain is closed, from Open to Closed', () => {
    expect(curtainText(0)).toBe('Open');
    expect(curtainText(40)).toBe('40% closed');
    expect(curtainText(100)).toBe('Closed');
  });

  it.each([
    ['view mode on a desktop', { editing: false, compact: false }],
    ['edit mode on a desktop', { editing: true, compact: false }],
    ['the inspector on a phone', { editing: false, compact: true }],
  ])('is in the Selected area of a window with a curtain, in %s', (_, mode) => {
    panel(piece(SOUTH), mode);
    expect(slider()?.getAttribute('size')).toBe('compact');
    expect(slider()?.getAttribute('label')).toBe('Curtain, Open');
  });

  it('is not shown for a window without a curtain', () => {
    panel(piece());
    expect(screen.getByLabelText('Selected piece')).toBeInTheDocument();
    expect(slider()).toBeNull();
  });

  it('moves the curtain with the hand, and shows where it is', () => {
    panel(piece(SOUTH));
    slide(60);
    expect(curtainStore.target(SOUTH)).toEqual({ closed: 0.6, motion: 'follow' });
    expect(slider()?.getAttribute('label')).toBe('Curtain, 60% closed');
    act(() => void curtainStore.set(SOUTH, 1));
    expect(slider()?.getAttribute('label')).toBe('Curtain, Closed');
  });

  it('is a second row of the phone’s chip, only for a window with a curtain', () => {
    const toolbar = (curtain?: CurtainOf) =>
      render(
        <PieceToolbar
          name="Living room · south window"
          typeName="Tilt-and-turn window"
          curtain={curtain}
          onDetails={() => {}}
          onClose={() => {}}
        />,
      );
    const bare = toolbar();
    expect(bare.container.querySelector('.piece-toolbar-row')).toBeNull();
    bare.unmount();
    const { container } = toolbar(SOUTH);
    const row = container.querySelector('.piece-toolbar-row');
    expect(row?.querySelector('sakuga-slider[size="compact"]')).not.toBeNull();
    slide(25);
    expect(curtainStore.of(SOUTH)).toBe(0.25);
  });
});

describe('the curtain key', () => {
  it('is C, in view, edit and walk mode, and listed with the shortcuts', () => {
    const action = ACTIONS.find((a) => a.id === 'curtain');
    expect(action?.name).toBe('Open or close the curtain');
    for (const context of ['orbit', 'edit', 'walk'] as const)
      expect(boundAction('c', context)?.id).toBe('curtain');
  });

  it('toggles the selected window’s curtain, and the slider shows it', () => {
    panel(piece(SOUTH));
    act(() => void curtainKey('curtain', piece(SOUTH)));
    expect(curtainStore.target(SOUTH)).toEqual({ closed: 1, motion: 'spring' });
    expect(slider()?.getAttribute('label')).toBe('Curtain, Closed');
    act(() => void curtainKey('curtain', piece(SOUTH)));
    expect(curtainStore.of(SOUTH)).toBe(0);
  });

  it('does nothing without a curtain', () => {
    expect(curtainKey('curtain', piece())).toBe(false);
    expect(curtainKey('curtain', undefined)).toBe(false);
  });
});
