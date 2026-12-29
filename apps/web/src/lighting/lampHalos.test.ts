import { describe, expect, it } from 'vitest';
import { graphicsDefaults } from '../graphics/settings';
import { halosShown } from '../scene/LampHalos';
import { HALO_STRENGTH, haloMesh } from './lampHalos';
import type { Emitter } from './lamps';

const lens = (id: string, beam: boolean): Emitter => ({
  id,
  position: [1, 2.3, 2],
  color: '#ffffff',
  intensity: 65,
  range: 6,
  ...(beam && { beam: { inner: 0.5, outer: 1.2, residual: 0.05 } }),
});

describe('the halos at the lit lenses', () => {
  it('draws one halo a lit lens, in its colour, facing down for a downlight', () => {
    const mesh = haloMesh([lens('down', true), lens('bulb', false)]);
    expect(mesh.geometry.instanceCount).toBe(2);
    expect([...mesh.geometry.getAttribute('haloDown').array]).toEqual([1, 0]);
    expect(mesh.geometry.getAttribute('haloColor').getX(0)).toBeCloseTo(HALO_STRENGTH);
    expect(mesh.material.depthWrite).toBe(false);
    expect(mesh.frustumCulled).toBe(false);
  });

  it('shows only with baked lamp light and without bloom', () => {
    const desktop = graphicsDefaults(false);
    expect(halosShown(desktop)).toBe(false);
    expect(halosShown({ ...desktop, lampLight: 'baked' })).toBe(false);
    expect(halosShown({ ...desktop, lampLight: 'baked', bloom: false })).toBe(true);
    expect(halosShown(undefined)).toBe(false);
  });
});
