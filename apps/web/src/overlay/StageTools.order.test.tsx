import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildHome } from '../builder/buildHome';
import { wholeVisibility } from '../builder/visibility';
import { mockHome } from '../test/fixtures';
import { EditActions } from './EditActions';
import { HudCorners } from './HudCorners';
import { MapEntry } from './MapEntry';
import { STAGE_TOOLS, StageTools, type StageStatus } from './StageTools';

const scene = buildHome(mockHome);
const status: StageStatus = {
  loading: false,
  save: 'saved',
  edited: false,
  photosError: undefined,
};
const nothing = () => {};

const desktop = () =>
  render(
    <HudCorners
      scene={scene}
      visibility={wholeVisibility(scene)}
      onChange={nothing}
      onWalk={nothing}
      surface={undefined}
      onSurface={nothing}
      status={status}
      levelOpen={false}
      onLevelToggle={nothing}
      onLevelDismiss={nothing}
      onResetView={nothing}
      tone="dark"
    />,
  );

const phone = () =>
  render(
    <StageTools
      status={status}
      onResetView={nothing}
      viewsOpen={false}
      onViews={nothing}
      toolsOpen={false}
      onTools={nothing}
      tools={null}
      tone="dark"
    />,
  );

const orderIn = (root: Element | null) =>
  [...(root?.querySelectorAll(STAGE_TOOLS.map((tool) => `.${tool}`).join(', ')) ?? [])].map((el) =>
    STAGE_TOOLS.find((tool) => el.classList.contains(tool)),
  );

const iconOnly = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>(
    ':is(.hud-corner, .stage-tools) sakuga-icon-button, .map-entry',
  ),
];

describe('the stage tools', () => {
  it('come in one order on a phone and in a desktop’s corner', () => {
    expect(orderIn(desktop().container.querySelector('.hud-bottom-right'))).toEqual([
      ...STAGE_TOOLS,
    ]);
    expect(orderIn(phone().container.querySelector('.stage-tools'))).toEqual([...STAGE_TOOLS]);
  });
});

describe('every icon-only control of the corners', () => {
  const corners = [
    { name: 'a desktop’s corners', show: () => desktop().container },
    { name: 'a phone’s stage tools', show: () => phone().container },
    {
      name: 'the edit actions',
      show: () =>
        render(
          <EditActions
            canUndo
            canRedo
            onUndo={nothing}
            onRedo={nothing}
            open={false}
            onAdd={nothing}
            tone="dark"
          />,
        ).container,
    },
    {
      name: 'the floor overview',
      show: () => render(<MapEntry tone="dark" pressed={false} onClick={nothing} />).container,
    },
  ];

  it.each(corners)('in $name has a HUD tooltip that keyboard focus shows', ({ show }) => {
    const root = show();
    const icons = iconOnly(root);
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) {
      const name = icon.getAttribute('label') ?? '';
      expect(name).not.toBe('');
      expect(icon.getAttribute('tip'), name).toMatch(new RegExp(`^${name}`));
      expect(icon, name).not.toHaveAttribute('title');
      expect(screen.queryByRole('tooltip')).toBeNull();
      icon.focus();
      const tip = within(icon).getByRole('tooltip');
      expect(tip).toHaveTextContent(name);
      expect(icon).toHaveAttribute('aria-describedby', tip.id);
      fireEvent.keyDown(icon, { key: 'Escape' });
      expect(within(icon).queryByRole('tooltip')).toBeNull();
      icon.blur();
    }
  });
});
