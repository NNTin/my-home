import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useRequestMarkerProbe } from './useRequestMarkerProbe';

describe('the probe of the request cameras', () => {
  it('names how many cameras the scene draws, follows the count and leaves with the scene', () => {
    const probe = renderHook(({ count }) => useRequestMarkerProbe(count), {
      initialProps: { count: 0 },
    });
    expect(window.__myHomeRequestMarkers).toBe(0);
    probe.rerender({ count: 2 });
    expect(window.__myHomeRequestMarkers).toBe(2);
    probe.unmount();
    expect(window.__myHomeRequestMarkers).toBeUndefined();
  });
});
