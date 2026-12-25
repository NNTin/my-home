import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ask, forGood, NO_UNDO } from './ask';

const question = { title: 'Delete this photo for good?', detail: 'No undo.', confirm: 'Delete' };
const shown = () => screen.getByRole('alertdialog', { name: question.title });
const press = (name: string) => fireEvent.click(within(shown()).getByRole('button', { name }));

describe('a question on paper', () => {
  it('asks in a paper dialog, never in the browser box', async () => {
    const box = vi.spyOn(window, 'confirm');
    const answer = ask(question);
    expect(shown()).toHaveAttribute('open');
    expect(shown()).toHaveAccessibleDescription('No undo.');
    expect(shown().querySelector('sakuga-panel')).toHaveAttribute('kind', 'dialog');
    press('Delete');
    await expect(answer).resolves.toBe(true);
    expect(box).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('answers no on Cancel, and leaves nothing in the page', async () => {
    const answer = ask(question);
    press('Cancel');
    await expect(answer).resolves.toBe(false);
    expect(document.querySelector('.ask-dialog')).toBeNull();
  });

  it('answers no on Escape, and starts on the harmless button', async () => {
    const answer = ask({ ...question, cancel: 'Keep it' });
    expect(within(shown()).getByRole('button', { name: 'Keep it' })).toHaveFocus();
    fireEvent(shown(), new Event('cancel', { cancelable: true }));
    await expect(answer).resolves.toBe(false);
  });

  it('keeps its keys from the page under it', () => {
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard);
    const answer = ask(question);
    fireEvent.keyDown(within(shown()).getByRole('button', { name: 'Cancel' }), { key: 'r' });
    expect(heard).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', heard);
    press('Cancel');
    return answer;
  });
});

describe('an action behind a question', () => {
  it('runs on yes only, and a delete for good says there is no undo', async () => {
    const purge = vi.fn();
    forGood('this photo', purge);
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Delete this photo for good?');
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(NO_UNDO);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await Promise.resolve();
    expect(purge).not.toHaveBeenCalled();

    forGood('this photo', purge);
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await vi.waitFor(() => expect(purge).toHaveBeenCalledOnce());
  });
});
