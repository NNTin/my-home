import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../editor/operations';
import { FurniturePanel, type SelectedInfo } from './FurniturePanel';

const selected = (typeId: string, overrides: Record<string, string> = {}): SelectedInfo => ({
  name: 'Work room · hutch',
  typeName: 'Hutch with LED strip',
  where: 'in Work room',
  problems: [],
  href: `/catalog/furniture/${typeId}`,
  mounting: 'floor',
  mountings: ['floor'],
  elevation: 0,
  hangsAt: 0,
  params: { typeId, overrides },
});

function panel(
  editing: boolean,
  { typeId = 'furniture.hutch', compact = false } = {},
  onParams = vi.fn(),
) {
  render(
    <FurniturePanel
      editing={editing}
      onCloseInspector={compact ? () => {} : undefined}
      loading={false}
      error={undefined}
      sync={{ status: 'saved', restored: false, dismissKept: () => {} }}
      levelName="Souterrain"
      selected={selected(typeId, { lightColor: '#06f6ad' })}
      piece={undefined}
      onRotate={() => {}}
      onDuplicate={() => {}}
      onDelete={() => {}}
      onElevation={() => {}}
      onMounting={() => {}}
      onParams={onParams}
      settings={defaultSettings}
      onSettings={() => {}}
      flagged={[]}
      onSelectItem={() => {}}
      onRelocate={() => {}}
    />,
  );
  return onParams;
}

describe('the light colour of a selected RGB light', () => {
  it('opens the colour wheel in edit mode: typing shows it live, Enter changes it', async () => {
    const onParams = panel(true);
    fireEvent.click(await screen.findByRole('button', { name: 'LED strip colour: #06f6ad' }));
    const hex = await screen.findByRole('textbox', { name: 'LED strip colour, hex' });
    fireEvent.change(hex, { target: { value: '#ff2a6d' } });
    expect(onParams).toHaveBeenLastCalledWith({ lightColor: '#ff2a6d' }, true, 'Light colour');
    fireEvent.keyDown(hex, { key: 'Enter' });
    expect(onParams).toHaveBeenLastCalledWith({ lightColor: '#ff2a6d' }, false, 'Light colour');
  });

  it('is the only parameter in the compact inspector', async () => {
    panel(true, { compact: true });
    await screen.findByRole('button', { name: 'LED strip colour: #06f6ad' });
    expect(screen.queryByRole('region', { name: 'Parameters' })).toBeNull();
  });

  it('is not offered for a type without an RGB light', async () => {
    panel(true, { typeId: 'furniture.bed' });
    await screen.findByRole('region', { name: 'Parameters' });
    expect(screen.queryByRole('button', { name: /colour: #/ })).toBeNull();
  });

  it('is not offered in view mode', async () => {
    panel(false);
    await screen.findByRole('link', { name: 'Open piece page: Work room · hutch' });
    expect(screen.queryByRole('button', { name: /LED strip colour/ })).toBeNull();
  });
});
