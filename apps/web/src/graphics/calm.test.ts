import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cameraCalm, useCalmCamera } from './calm';
import { setGraphics } from './settings';

function systemReduces(matches: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return (next: boolean) => {
    query.matches = next;
    for (const listener of listeners) listener();
  };
}

describe('the calm camera', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is calm with "Always calm" or the system asking for reduced motion', () => {
    expect(cameraCalm('system', false)).toBe(false);
    expect(cameraCalm('system', true)).toBe(true);
    expect(cameraCalm('calm', false)).toBe(true);
  });

  it('follows the setting and the system as they change', () => {
    const system = systemReduces(false);
    const { result } = renderHook(() => useCalmCamera());
    expect(result.current).toBe(false);
    act(() => system(true));
    expect(result.current).toBe(true);
    act(() => system(false));
    act(() => setGraphics('motion', 'calm'));
    expect(result.current).toBe(true);
  });
});
