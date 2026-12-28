import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { holdGeometryDraft } from '../editMode/geometryDraft';
import { ALL_SAVED, DRAFT_HELD, SAVING_WAY, SavingTag } from '../hud/SavingTag';
import { SaveStatus, saveStatusText } from './SaveStatus';
import { StatusBadge, stageStatusText, type StageStatus } from './StageTools';

const quiet: StageStatus = { loading: false, save: 'saved', edited: false, photosError: undefined };

afterEach(() => holdGeometryDraft(false));

describe('the saving status of the viewer', () => {
  it('says "Draft: review to save" only for a layout draft, never for furniture', () => {
    expect(stageStatusText({ ...quiet, geometryDraft: true })).toEqual({
      text: DRAFT_HELD,
      warn: false,
    });
    expect(saveStatusText('saved', true)).toBe(DRAFT_HELD);
    const furniture = [
      'saved',
      'pending',
      'saving',
      'offline',
      'signed-out',
      'rejected',
      'conflict',
    ] as const;
    for (const save of furniture) {
      expect(saveStatusText(save, false)).not.toBe(DRAFT_HELD);
      for (const edited of [true, false]) {
        expect(stageStatusText({ ...quiet, save, edited })?.text).not.toBe(DRAFT_HELD);
      }
    }
  });

  it('never says everything is saved while it holds a draft', () => {
    for (const edited of [true, false]) {
      const said = stageStatusText({ ...quiet, edited, geometryDraft: true });
      expect(said?.text).not.toMatch(/saved$/i);
    }
    expect(saveStatusText('saved', true)).not.toBe(ALL_SAVED);
    expect(saveStatusText('saved', false)).toBe(ALL_SAVED);
  });

  it('keeps a failure’s words over the draft label', () => {
    expect(stageStatusText({ ...quiet, save: 'rejected', geometryDraft: true })?.warn).toBe(true);
    expect(saveStatusText('offline', true)).toMatch(/^Offline/);
  });

  it('shows the layout draft in the status badge and the furniture panel as soon as it is held', () => {
    render(
      <>
        <StatusBadge status={quiet} />
        <SaveStatus status="saved" loading={false} editing />
      </>,
    );
    const panel = () => document.querySelector('.save-status');
    expect(panel()).toHaveTextContent(ALL_SAVED);
    expect(document.querySelector('.status-chip')).not.toHaveTextContent(DRAFT_HELD);

    act(() => holdGeometryDraft(true));
    expect(panel()).toHaveTextContent(DRAFT_HELD);
    expect(screen.getByRole('status', { name: 'Status' })).toHaveTextContent(DRAFT_HELD);

    act(() => holdGeometryDraft(false));
    expect(panel()).toHaveTextContent(ALL_SAVED);
  });
});

describe('the label of how a change is saved', () => {
  it('says at the furniture panel in Edit that furniture is saved at once, and is left out in view mode', () => {
    const { rerender } = render(<SaveStatus status="saved" loading={false} editing />);
    expect(screen.getByText(SAVING_WAY.undo)).toHaveAttribute('data-saving', 'undo');
    expect(screen.getByText('Saved at once, and History can undo it')).toBeInTheDocument();
    expect(screen.queryByText(SAVING_WAY.draft)).toBeNull();
    expect(screen.queryByText(/stays a draft/)).toBeNull();
    rerender(<SaveStatus status="saved" loading={false} editing={false} />);
    expect(screen.queryByText(SAVING_WAY.undo)).toBeNull();
  });

  it('has three ways, each with words of its own', () => {
    render(
      <>
        <SavingTag way="draft" />
        <SavingTag way="undo" />
        <SavingTag way="once" />
      </>,
    );
    expect(screen.getByText('A change here stays a draft until reviewed')).toBeInTheDocument();
    expect(screen.getByText('Saved at once, and History can undo it')).toBeInTheDocument();
    expect(screen.getByText('Saved at once, with no undo')).toBeInTheDocument();
    expect(new Set(Object.values(SAVING_WAY)).size).toBe(4);
  });
});
