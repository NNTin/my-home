import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.resetModules());

describe("the piece page's one builder", () => {
  it('loads only its type: the registry answers that type and refuses another', async () => {
    vi.resetModules();
    const { pieces } = await import('../catalog/registry');
    const { loadPiece } = await import('./load-piece');
    const loading = loadPiece('furniture.bed');
    expect(loadPiece('furniture.bed')).toBe(loading);
    await loading;
    expect(pieces.get('furniture.bed')?.id).toBe('furniture.bed');
    expect(() => pieces.get('furniture.chair')).toThrow(/not loaded/);
    expect(() => pieces.all).toThrow(/not loaded/);
  });

  it('answers at once, already fulfilled, a type that is loaded', async () => {
    vi.resetModules();
    const { loadPiece } = await import('./load-piece');
    await loadPiece('window.casement');
    expect(loadPiece('window.casement')).toMatchObject({ status: 'fulfilled' });
    await (await import('../catalog/load')).loadPieces();
    expect(loadPiece('furniture.chair')).toMatchObject({ status: 'fulfilled' });
  });

  it('loads nothing for a type the catalogue does not have', async () => {
    vi.resetModules();
    const { loadPiece } = await import('./load-piece');
    await expect(loadPiece('furniture.throne')).resolves.toBeUndefined();
  });
});
