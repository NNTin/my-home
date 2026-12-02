import { HomeModel } from '@my-home/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import { sectionRange, type NamedView } from './named';
import { ViewsControl } from './ViewsControl';

const home = buildHome(HomeModel.parse(structuredClone(realHomeJson)));

function show(view?: NamedView, saving = false) {
  const onView = vi.fn();
  const onBackdrop = vi.fn();
  const onSave = vi.fn();
  render(
    <ViewsControl
      scene={home}
      view={view}
      onView={onView}
      backdrop={view ? 'studio-light' : 'sky'}
      onBackdrop={onBackdrop}
      levelId="ground-floor"
      onSave={onSave}
      saving={saving}
    />,
  );
  const group = within(screen.getByRole('group', { name: 'Views' }));
  return { onView, onBackdrop, onSave, group };
}

describe('the Views control', () => {
  it('opens each named view with its defaults; the cutaway on the level looked into', () => {
    const { onView, group } = show();
    expect(group.getByRole('radio', { name: 'Free' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(group.getByRole('radio', { name: 'Cutaway' }));
    expect(onView).toHaveBeenLastCalledWith({ kind: 'cutaway', levelId: 'ground-floor' });
    fireEvent.click(group.getByRole('radio', { name: 'Section' }));
    expect(onView).toHaveBeenLastCalledWith({
      kind: 'section',
      look: 'north',
      at: sectionRange(home, 'north').depth / 2,
    });
    fireEvent.click(group.getByRole('radio', { name: 'Eye level' }));
    expect(onView).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'eye', roomId: 'souterrain-stair-hall' }),
    );
  });

  it('"Free" goes back to the free view', () => {
    const { onView, group } = show({ kind: 'cutaway', levelId: 'souterrain' });
    expect(group.getByRole('radio', { name: 'Cutaway' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(group.getByRole('radio', { name: 'Free' }));
    expect(onView).toHaveBeenLastCalledWith(undefined);
  });

  it('a cutaway of the modelled apartment has the Apartment focus switch between Level and Backdrop', () => {
    const on = show({ kind: 'cutaway', levelId: 'souterrain', apartment: true });
    const focus = on.group.getByRole('switch', { name: 'Apartment focus' });
    expect(focus).toBeChecked();
    expect(focus.closest('sakuga-toggle')).toHaveAttribute(
      'title',
      'Frame the apartment and lower foreground walls.',
    );
    const order = (a: Element, b: Element) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(order(on.group.getByLabelText('Level'), focus)).toBeTruthy();
    expect(order(focus, on.group.getByLabelText('Backdrop'))).toBeTruthy();
    fireEvent.click(focus);
    expect(on.onView).toHaveBeenLastCalledWith({
      kind: 'cutaway',
      levelId: 'souterrain',
      apartment: false,
    });
    cleanup();

    const off = show({ kind: 'cutaway', levelId: 'souterrain', apartment: false });
    const again = off.group.getByRole('switch', { name: 'Apartment focus' });
    expect(again).not.toBeChecked();
    fireEvent.keyDown(again, { key: ' ' });
    expect(off.onView).toHaveBeenLastCalledWith({
      kind: 'cutaway',
      levelId: 'souterrain',
      apartment: true,
    });
    fireEvent.change(off.group.getByLabelText('Level'), { target: { value: 'first-floor' } });
    expect(off.onView).toHaveBeenLastCalledWith({ kind: 'cutaway', levelId: 'first-floor' });
    cleanup();

    const upper = show({ kind: 'cutaway', levelId: 'ground-floor' });
    expect(upper.group.queryByRole('switch')).toBeNull();
    fireEvent.change(upper.group.getByLabelText('Level'), { target: { value: 'souterrain' } });
    expect(upper.onView).toHaveBeenLastCalledWith({
      kind: 'cutaway',
      levelId: 'souterrain',
      apartment: true,
    });
    cleanup();

    const kept = show({ kind: 'cutaway', levelId: 'souterrain', apartment: false });
    fireEvent.change(kept.group.getByLabelText('Level'), { target: { value: 'souterrain' } });
    expect(kept.onView).toHaveBeenLastCalledWith({
      kind: 'cutaway',
      levelId: 'souterrain',
      apartment: false,
    });
  });

  it('a cutaway chooses its level', () => {
    const cutaway = show({ kind: 'cutaway', levelId: 'souterrain' });
    fireEvent.change(cutaway.group.getByLabelText('Level'), { target: { value: 'first-floor' } });
    expect(cutaway.onView).toHaveBeenLastCalledWith({ kind: 'cutaway', levelId: 'first-floor' });
    cutaway.group.getByLabelText('Backdrop');
  });

  it('the eye chooses its room among those modelled inside', () => {
    const { onView, group } = show({ kind: 'eye', roomId: 'souterrain-kitchen', look: 10 });
    const rooms = within(group.getByLabelText('Room')).getAllByRole('option');
    expect(rooms.map((o) => o.textContent)).not.toContain('Ground floor');
    expect(rooms.length).toBe(8);
    fireEvent.change(group.getByLabelText('Room'), { target: { value: 'souterrain-bed-room' } });
    expect(onView).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'eye', roomId: 'souterrain-bed-room' }),
    );
  });

  it('a section chooses where it looks and moves its cut with a slider', () => {
    const { onView, group } = show({ kind: 'section', look: 'north', at: 2 });
    const slider = group.getByLabelText(/Cut at/);
    expect(slider).toHaveAttribute('min', '0');
    expect(Number(slider.getAttribute('max'))).toBeCloseTo(sectionRange(home, 'north').depth);
    expect(slider).toHaveAttribute('aria-valuetext', '2 m');
    act(() => {
      (slider as HTMLElement & { value: string }).value = '3.5';
      fireEvent.input(slider);
    });
    expect(onView).toHaveBeenLastCalledWith({ kind: 'section', look: 'north', at: 3.5 });
    fireEvent.change(group.getByLabelText('Looking'), { target: { value: 'east' } });
    const turned = onView.mock.lastCall![0] as Extract<NamedView, { kind: 'section' }>;
    expect(turned.look).toBe('east');
    expect(turned.at / sectionRange(home, 'east').depth).toBeCloseTo(
      2 / sectionRange(home, 'north').depth,
    );
  });

  it('chooses the backdrop', () => {
    const { onBackdrop, group } = show();
    const backdrop = group.getByLabelText('Backdrop');
    expect(backdrop).toHaveValue('sky');
    expect(
      within(backdrop)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Sky', 'Studio, light', 'Studio, dark']);
    fireEvent.change(backdrop, { target: { value: 'studio-dark' } });
    expect(onBackdrop).toHaveBeenLastCalledWith('studio-dark');
  });

  it('"Save image" saves the view, and waits while one is being drawn', () => {
    const idle = show();
    fireEvent.click(idle.group.getByRole('button', { name: 'Save image' }));
    expect(idle.onSave).toHaveBeenCalledTimes(1);
    cleanup();
    const busy = show({ kind: 'cutaway', levelId: 'souterrain' }, true);
    expect(busy.group.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  });
});

describe('"Render" in the Views control', () => {
  const control = (onRender?: () => void, rendering = false) =>
    render(
      <ViewsControl
        scene={home}
        view={undefined}
        onView={vi.fn()}
        backdrop="sky"
        onBackdrop={vi.fn()}
        onSave={vi.fn()}
        saving={false}
        onRender={onRender}
        rendering={rendering}
      />,
    );

  it('is there only where render mode is offered', () => {
    control();
    expect(screen.queryByRole('button', { name: 'Render' })).toBeNull();
    cleanup();
  });

  it('turns render mode on and off, and shows which it is', () => {
    const onRender = vi.fn();
    control(onRender, true);
    const button = screen.getByRole('button', { name: 'Render' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(onRender).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
