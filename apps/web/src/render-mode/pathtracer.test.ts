import { describe, expect, it, vi } from 'vitest';
import { WebGPURenderer } from 'three/webgpu';
import { createPathTracer, withoutDenoiser } from './pathtracer';

const library = vi.hoisted(() => ({ upgraded: false }));

vi.mock('three-gpu-pathtracer/webgpu', () => {
  class WebGPUPathTracer {
    _denoiser: unknown = null;
    constructor() {
      if (!library.upgraded) Object.assign(this, { useMegakernel: () => undefined });
      else Reflect.deleteProperty(this, '_denoiser');
    }
  }
  return { WebGPUPathTracer };
});

vi.mock('three/webgpu', () => ({ WebGPURenderer: class {} }));

const renderer = new WebGPURenderer();

describe('the path tracer of render mode', () => {
  it('reaches the megakernel switch and the denoiser slot of this version', () => {
    library.upgraded = false;
    const tracer = createPathTracer(renderer);
    expect(typeof tracer.useMegakernel).toBe('function');
    expect(tracer._denoiser).toBeNull();
  });

  it('fails with the module to adapt when an upgrade removes them', () => {
    library.upgraded = true;
    expect(() => createPathTracer(renderer)).toThrow(
      /no longer has useMegakernel\(\) and _denoiser.*render-mode\/pathtracer\.ts/,
    );
  });

  it('renders without the denoiser and puts it back, also when the render throws', () => {
    library.upgraded = false;
    const tracer = createPathTracer(renderer);
    const denoiser = tracer._denoiser;
    const seen: unknown[] = [];
    withoutDenoiser(tracer, () => seen.push(tracer._denoiser));
    expect(seen).toEqual([null]);
    expect(tracer._denoiser).toBe(denoiser);
    expect(() =>
      withoutDenoiser(tracer, () => {
        throw new Error('lost');
      }),
    ).toThrow('lost');
    expect(tracer._denoiser).toBe(denoiser);
  });
});
