import { HomeModel } from '@my-home/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import { roofIndex, type Visibility } from '../builder/visibility';
import { parseView, viewVisibility } from '../views/named';
import { LevelControl } from './LevelControl';

const home = buildHome(HomeModel.parse(structuredClone(realHomeJson)));
const index = (id: string) => home.levels.find((l) => l.id === id)?.index ?? -1;

function show(visibility: Visibility) {
  const onChange = vi.fn<(v: Visibility) => void>();
  render(
    <LevelControl
      scene={home}
      visibility={visibility}
      onChange={onChange}
      open
      onToggle={() => {}}
      onDismiss={() => {}}
      tone="dark"
    />,
  );
  return { onChange, picker: within(screen.getByRole('radiogroup', { name: 'Show up to level' })) };
}

describe('the level button', () => {
  it('shows the level of a cutaway link', () => {
    const view = parseView('?view=cutaway&level=ground-floor', home);
    if (!view) throw new Error('the link names no cutaway');
    const { picker } = show(viewVisibility(home, view));
    expect(screen.getByRole('button', { name: 'Level: Ground floor' })).toHaveTextContent('Ground');
    expect(picker.getByLabelText('Ground floor')).toBeChecked();
  });

  it('a choice says the level shown up to, which a cutaway takes as its level', () => {
    const { onChange, picker } = show(
      viewVisibility(home, { kind: 'cutaway', levelId: 'souterrain' }),
    );
    fireEvent.click(picker.getByLabelText('First floor (attic)'));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxLevelIndex: index('first-floor') }),
    );
    fireEvent.click(picker.getByLabelText('Roof'));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ maxLevelIndex: roofIndex(home) }),
    );
  });
});
