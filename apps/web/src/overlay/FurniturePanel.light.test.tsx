import { catalog, effectiveParams } from '@my-home/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../editor/operations';
import { FurniturePanel, lightOf, type SelectedInfo } from './FurniturePanel';

const resolved = (id: string, params: Record<string, string> = {}) => {
  const type = catalog.get(id)!;
  return { type, values: effectiveParams(type, params).values };
};

const selected = (light: SelectedInfo['light']): SelectedInfo => ({
  name: 'Work room · hutch',
  typeName: 'Hutch with LED strip',
  where: 'in Work room',
  problems: [],
  href: '/catalog/furniture/furniture.hutch',
  mounting: 'floor',
  mountings: ['floor'],
  elevation: 0,
  hangsAt: 0,
  params: { typeId: 'furniture.hutch', overrides: { lightColor: '#06f6ad' } },
  ...(light && { light }),
});

function panel(editing: boolean, onLightColour = vi.fn()) {
  render(
    <FurniturePanel
      editing={editing}
      loading={false}
      error={undefined}
      sync={{ status: 'saved', restored: false, dismissKept: () => {} }}
      levelName="Souterrain"
      selected={selected(lightOf(resolved('furniture.hutch', { lightColor: '#06f6ad' })).light)}
      piece={undefined}
      onRotate={() => {}}
      onDuplicate={() => {}}
      onDelete={() => {}}
      onElevation={() => {}}
      onMounting={() => {}}
      onLightColour={onLightColour}
      settings={defaultSettings}
      onSettings={() => {}}
      flagged={[]}
      onSelectItem={() => {}}
      onRelocate={() => {}}
    />,
  );
  return onLightColour;
}

describe('the light colour of a selected RGB light', () => {
  it('is known only for a type marked as an RGB light, with its placement value', () => {
    expect(lightOf(resolved('furniture.hutch', { lightColor: '#06f6ad' }))).toEqual({
      light: { key: 'lightColor', typeId: 'furniture.hutch', colour: '#06f6ad' },
    });
    expect(lightOf(resolved('furniture.printer-cabinet')).light?.colour).toBe('#ffffff');
    expect(lightOf(resolved('fixture.downlight'))).toEqual({});
    expect(lightOf(undefined)).toEqual({});
  });

  it('opens the colour wheel in edit mode: typing shows it live, Enter changes it', async () => {
    const onLightColour = panel(true);
    fireEvent.click(await screen.findByRole('button', { name: 'LED strip colour: #06f6ad' }));
    const hex = await screen.findByRole('textbox', { name: 'LED strip colour, hex' });
    fireEvent.change(hex, { target: { value: '#ff2a6d' } });
    expect(onLightColour).toHaveBeenLastCalledWith('lightColor', '#ff2a6d', true);
    fireEvent.keyDown(hex, { key: 'Enter' });
    expect(onLightColour).toHaveBeenLastCalledWith('lightColor', '#ff2a6d', false);
  });

  it('is not offered in view mode', async () => {
    panel(false);
    await screen.findByRole('link', { name: 'Open piece page: Work room · hutch' });
    expect(screen.queryByRole('button', { name: /LED strip colour/ })).toBeNull();
  });
});
