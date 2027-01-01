import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROBE_PATH, resetSessionForTests, sessionAnswered } from '../api/session';
import { PageBoundary } from './PageFailed';

const TECHNICAL = /dynamically imported|assets\/|\.js|fetch|CORS/;

function ChunkThatFailed(): never {
  throw new TypeError(
    'Failed to fetch dynamically imported module: https://example.test/assets/PiecePage-x.js',
  );
}

const answering = (type: 'basic' | 'opaqueredirect') => {
  const fetched = vi.fn(async () => ({
    type,
    ok: type === 'basic',
    status: type === 'basic' ? 200 : 0,
  }));
  vi.stubGlobal('fetch', fetched);
  return fetched;
};

const shown = (reload = vi.fn()) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(
    <PageBoundary at="/catalog/outdoor/garden.parasol" reload={reload}>
      <ChunkThatFailed />
    </PageBoundary>,
  );
  return reload;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetSessionForTests();
});

describe('a page whose code did not load', () => {
  it('says so in one sentence with a Reload button, and nothing technical, instead of a blank page', async () => {
    const fetched = answering('basic');
    const reload = shown();
    const alert = await screen.findByRole('alert', { name: 'Not loaded' });
    expect(alert).toHaveTextContent('This page didn’t load');
    expect(alert).toHaveTextContent('The connection may have dropped. Reload to try again.');
    expect(alert).not.toHaveTextContent(TECHNICAL);
    within(alert).getByRole('button', { name: 'Reload' }).click();
    expect(reload).toHaveBeenCalledOnce();
    expect(fetched).toHaveBeenCalledWith(
      PROBE_PATH,
      expect.objectContaining({ redirect: 'manual' }),
    );
  });

  it('when the sign-in has ended, leaves the word to the signed-out notice and reloads once signed in again', async () => {
    answering('opaqueredirect');
    const reload = shown();
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Not loaded' })).toBeNull());
    expect(reload).not.toHaveBeenCalled();
    act(() => sessionAnswered(true));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('is forgotten once the address changes, so a page that loaded shows again after Back', async () => {
    answering('basic');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <PageBoundary at="/catalog/outdoor/garden.parasol">
        <ChunkThatFailed />
      </PageBoundary>,
    );
    await screen.findByRole('alert', { name: 'Not loaded' });
    rerender(
      <PageBoundary at="/">
        <main>the viewer</main>
      </PageBoundary>,
    );
    expect(screen.queryByRole('alert', { name: 'Not loaded' })).toBeNull();
    expect(screen.getByText('the viewer')).toBeInTheDocument();
    rerender(
      <PageBoundary at="/catalog/outdoor/garden.parasol">
        <ChunkThatFailed />
      </PageBoundary>,
    );
    expect(await screen.findByRole('alert', { name: 'Not loaded' })).toBeInTheDocument();
  });
});
