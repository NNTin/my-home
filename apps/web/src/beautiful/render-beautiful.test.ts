import { Scene, PerspectiveCamera } from 'three';
import { describe, expect, it, vi } from 'vitest';

const made = vi.hoisted(() => ({
  passes: [] as { configuration: Record<string, unknown> }[],
  tufts: 0,
}));

vi.mock('n8ao', () => ({
  N8AOPass: class {
    configuration: Record<string, unknown> = {};
    beautyRenderTarget = { dispose: () => undefined };
    constructor() {
      made.passes.push(this);
    }
  },
}));

vi.mock('./tufts', () => ({
  createTufts: () => {
    made.tufts += 1;
    return { dispose: () => undefined };
  },
}));

const { createAmbientOcclusion } = await import('./render-beautiful');

describe('the beautiful frame’s extras', () => {
  it('shade with 32 samples by default, 12 at half resolution when low, and not at all when off', () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    expect(createAmbientOcclusion(scene, camera, false).shades).toBe(true);
    expect(made.passes.at(-1)?.configuration).toMatchObject({ aoSamples: 32, halfRes: false });
    createAmbientOcclusion(scene, camera, false, { occlusion: 'low', tufts: true });
    expect(made.passes.at(-1)?.configuration).toMatchObject({ aoSamples: 12, halfRes: true });
    const off = createAmbientOcclusion(scene, camera, false, { occlusion: 'off', tufts: true });
    expect(off.shades).toBe(false);
  });

  it('grow the lawn’s tufts only when they are on', () => {
    const before = made.tufts;
    createAmbientOcclusion(new Scene(), new PerspectiveCamera(), true, {
      occlusion: 'high',
      tufts: false,
    });
    expect(made.tufts).toBe(before);
    createAmbientOcclusion(new Scene(), new PerspectiveCamera(), true);
    expect(made.tufts).toBe(before + 1);
  });
});
