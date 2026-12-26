import { effectiveParams } from '@my-home/shared';
import { describe, expect, it, vi } from 'vitest';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { editorItem, mockHome } from '../test/fixtures';
import { flaggedItems } from './inspectorItems';

vi.mock('@my-home/shared', async (original) => {
  const shared = await original<typeof import('@my-home/shared')>();
  return { ...shared, effectiveParams: vi.fn(shared.effectiveParams) };
});

const ctx = createContext(mockHome, furniture);

describe('the flagged items', () => {
  it('names the params a type ignores', () => {
    const items = [editorItem({ id: 'odd', params: { nonsense: 1 } }), editorItem({ id: 'fine' })];
    const flagged = flaggedItems(ctx, items, false).find((f) => f.id === 'odd');
    expect(flagged?.problems).toContain('ignored: nonsense');
  });

  it('reads the params of an item once, however often it is asked', () => {
    const params = { nonsense: 2 };
    const items = [editorItem({ id: 'a', params }), editorItem({ id: 'b', params })];
    const read = vi.mocked(effectiveParams);
    const count = () => read.mock.calls.filter(([, overrides]) => overrides === params).length;
    const first = flaggedItems(ctx, items, false);
    const once = count();
    expect(once).toBeGreaterThan(0);
    expect(flaggedItems(ctx, items, false)).toEqual(first);
    const moved = items.map((item) => ({ ...item, position: { x: 0, z: 0 } }));
    flaggedItems(ctx, moved, false);
    expect(count()).toBe(once);
  });

  it('reads the params again for another type', () => {
    const params = { nonsense: 3 };
    const read = vi.mocked(effectiveParams);
    const count = () => read.mock.calls.filter(([, overrides]) => overrides === params).length;
    flaggedItems(ctx, [editorItem({ id: 'a', params })], false);
    const once = count();
    flaggedItems(ctx, [editorItem({ id: 'a', params, typeId: 'furniture.sofa' })], false);
    expect(count()).toBe(2 * once);
  });
});
