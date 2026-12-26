import { afterEach, describe, expect, it, vi } from 'vitest';
import { furniture } from './furniture';

afterEach(() => vi.restoreAllMocks());

describe('resolving a furniture type', () => {
  it('reads the same params object once, without writing it out again', () => {
    const params = { width: 1.4 };
    const first = furniture.resolve('furniture.bed', params);
    expect(first).toBeDefined();
    const written = vi.spyOn(JSON, 'stringify');
    expect(furniture.resolve('furniture.bed', params)).toBe(first);
    expect(written).not.toHaveBeenCalled();
  });

  it('shares the result between equal params objects', () => {
    const first = furniture.resolve('furniture.bed', { width: 1.6 });
    expect(furniture.resolve('furniture.bed', { width: 1.6 })).toBe(first);
    expect(furniture.resolve('furniture.bed', { width: 1.8 })).not.toBe(first);
  });

  it('keeps types apart that share one params object', () => {
    const params = {};
    const bed = furniture.resolve('furniture.bed', params);
    const sofa = furniture.resolve('furniture.sofa', params);
    expect(bed?.id).toBe('furniture.bed');
    expect(sofa?.id).toBe('furniture.sofa');
    expect(furniture.resolve('furniture.bed', params)).toBe(bed);
    expect(furniture.resolve('furniture.nowhere', params)).toBeUndefined();
  });
});
