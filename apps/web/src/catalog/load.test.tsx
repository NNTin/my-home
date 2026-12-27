import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, homeSummary } from '../test/fakeApi';

vi.mock('../scene/Scene', () => ({ Scene: () => <div data-testid="scene" /> }));

afterEach(() => {
  vi.doUnmock('./load');
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe('the piece builders, a chunk of their own', () => {
  it('are refused before the chunk is in, and all there once loadPieces() answers', async () => {
    vi.resetModules();
    const { pieces } = await import('./registry');
    expect(() => pieces.get('furniture.bed')).toThrow(/not loaded: await loadPieces\(\)/);
    expect(() => pieces.all).toThrow(/not loaded/);

    const { loadPieces } = await import('./load');
    const { catalog } = await import('@my-home/shared');
    const loading = loadPieces();
    expect(loadPieces()).toBe(loading);
    await loading;
    expect(pieces.all.map((p) => p.id)).toEqual(catalog.types.map((t) => t.id));
    expect(pieces.get('nothing.known')).toBeUndefined();
  });

  it('lists the furniture types without the builders, and builds one with them', async () => {
    vi.resetModules();
    const { furniture } = await import('./furniture');
    expect(furniture.categories.length).toBeGreaterThan(0);
    expect(furniture.get('furniture.bed')?.name).toBeTruthy();
    expect(() => furniture.resolve('furniture.bed')).toThrow(/not loaded/);

    await (await import('./load')).loadPieces();
    expect(furniture.resolve('furniture.bed')?.parts.length).toBeGreaterThan(0);
  });
});

describe('the viewer and the piece builders', () => {
  function withPieces() {
    let arrive!: () => void;
    let fail!: (error: Error) => void;
    const loading = new Promise<void>((resolve, reject) => {
      arrive = resolve;
      fail = reject;
    });
    vi.doMock('./load', () => ({ loadPieces: () => loading, loadTypes: () => Promise.resolve() }));
    return { arrive, fail };
  }

  async function open() {
    const api = fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
    const { App } = await import('../App');
    render(<App />);
    return api;
  }

  it('asks for them with the home, and draws the home only once they are in', async () => {
    const { arrive } = withPieces();
    const api = await open();
    await vi.waitFor(() =>
      expect(api.fetch.mock.calls.some(([url]) => String(url).startsWith('/api/bootstrap'))).toBe(
        true,
      ),
    );
    await expect(
      vi.waitFor(() => expect(screen.queryByTestId('scene')).not.toBeNull(), { timeout: 200 }),
    ).rejects.toThrow();

    await import('../catalog-pieces/builders');
    await act(async () => arrive());
    expect(await screen.findByTestId('scene')).toBeInTheDocument();
  });

  it('shows the error when they cannot be fetched', async () => {
    const { fail } = withPieces();
    const api = await open();
    await vi.waitFor(() => expect(api.fetch).toHaveBeenCalled());
    await act(async () => fail(new Error('Failed to fetch dynamically imported module')));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^The home could not be loaded\./);
    expect(screen.getByText(/Failed to fetch dynamically imported module/)).not.toBeVisible();
    expect(screen.queryByTestId('scene')).toBeNull();
  });
});
