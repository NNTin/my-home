import { act, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

  it('stays open under StrictMode when the close event comes later, as in a browser', () => {
    const queued: (() => void)[] = [];
    const flush = () => act(() => queued.splice(0).forEach((run) => run()));
    const close = vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (
      this: HTMLDialogElement,
    ) {
      if (!this.open) return;
      this.open = false;
      queued.push(() => this.dispatchEvent(new Event('close')));
    });
    try {
      const onClose = vi.fn();
      render(
        <StrictMode>
          <ConnectAiPanel onClose={onClose} />
        </StrictMode>,
      );
      const dialog = screen.getByRole('dialog', { name: 'Connect AI' });
      flush();
      expect(dialog).toHaveProperty('open', true);
      expect(onClose).not.toHaveBeenCalled();

      act(() => screen.getByRole('button', { name: 'Close Connect AI' }).click());
      flush();
      expect(dialog).toHaveProperty('open', false);
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      close.mockRestore();
    }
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
    act(() => screen.getByRole('button', { name: 'Close Connect AI' }).click());
    expect(dialog).toHaveProperty('open', false);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps one height across its steps and tabs, so its buttons do not move', () => {
    const styles = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8');
    const rules = [...styles.matchAll(/^([^\n{}]*\.connect-panel[^\n{}]*)\{([^}]*)\}/gm)].map(
      ([, selector = '', body = '']) => ({ selector: selector.trim(), body }),
    );
    const panel = rules.find(({ selector }) => selector === '.connect-panel');
    expect(panel?.body).toMatch(/^\s*height:\s*min\(\d+rem, 100%\);/m);
    for (const { selector, body } of rules) {
      expect(body, selector).not.toMatch(/(^|\s)(height|min-height):\s*(auto|fit-content)/m);
      if (selector !== '.connect-panel') expect(body, selector).not.toMatch(/(^|\s)height:/m);
    }
  });
});
