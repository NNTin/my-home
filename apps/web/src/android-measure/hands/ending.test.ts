import { describe, expect, it, vi } from 'vitest';
import { createScope } from '../../scope/scope';
import { sessionEnding } from './ending';

describe('ending an AR session', () => {
  it('ends it from the button once, and says so', async () => {
    const end = vi.fn(async () => undefined);
    const button = document.createElement('button');
    const ending = sessionEnding({ end }, button, createScope());
    button.click();
    button.click();
    await Promise.resolve();
    expect(end).toHaveBeenCalledTimes(1);
    expect(ending.endedBy()).toBe('the End button');
  });

  it('leaves the shared button alone once detached', () => {
    const first = vi.fn(async () => undefined);
    const second = vi.fn(async () => undefined);
    const button = document.createElement('button');
    sessionEnding({ end: first }, button, createScope()).detach();
    const next = sessionEnding({ end: second }, button, createScope());
    button.click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    next.detach();
  });

  it('ends the session when the page ends, and lets go of the button', () => {
    const end = vi.fn(async () => undefined);
    const button = document.createElement('button');
    const page = createScope();
    const ending = sessionEnding({ end }, button, page);
    page.end();
    button.click();
    expect(end).toHaveBeenCalledTimes(1);
    expect(ending.endedBy()).toBe('the page');
  });

  it('leaves a session alone that was stopped or detached before the page ends', async () => {
    const end = vi.fn(async () => undefined);
    const page = createScope();
    await sessionEnding({ end }, undefined, page).stop('the limit');
    sessionEnding({ end }, undefined, page).detach();
    page.end();
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('swallows the refusal of a session that has already ended', async () => {
    const end = vi.fn(async () => {
      throw new DOMException('ended', 'InvalidStateError');
    });
    const ending = sessionEnding({ end }, document.createElement('button'), createScope());
    await expect(ending.stop('the 8 min limit')).resolves.toBeUndefined();
    expect(ending.endedBy()).toBe('the 8 min limit');
  });
});
