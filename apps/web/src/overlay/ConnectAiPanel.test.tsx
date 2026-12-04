import { act, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConnectAiPanel } from './ConnectAiPanel';

describe('the Connect AI panel', () => {
  it('stays open when StrictMode runs its effects twice', async () => {
    const onClose = vi.fn();
    render(
      <StrictMode>
        <ConnectAiPanel onClose={onClose} />
      </StrictMode>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Connect AI' });
    await act(() => import('../connect-page/ConnectPage'));
    expect(dialog).toHaveProperty('open', true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('takes no notice of a close event that arrives while it is open again', () => {
    const onClose = vi.fn();
    render(<ConnectAiPanel onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Connect AI' });
    act(() => {
      dialog.dispatchEvent(new Event('close'));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog).toHaveProperty('open', true);
  });

  it('closes once from its Close button', () => {
    const onClose = vi.fn();
    render(<ConnectAiPanel onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Connect AI' });
    act(() => screen.getByRole('button', { name: 'Close' }).click());
    expect(dialog).toHaveProperty('open', false);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
