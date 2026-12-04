import type { WebGPURenderer } from 'three/webgpu';
import { WebGPUPathTracer, type OIDNDenoiser } from 'three-gpu-pathtracer/webgpu';

interface Unpublished {
  useMegakernel(on: boolean): void;
  _denoiser: OIDNDenoiser | null;
}

export type PathTracer = WebGPUPathTracer & Unpublished;

const reachable = (tracer: WebGPUPathTracer): tracer is PathTracer =>
  '_denoiser' in tracer && 'useMegakernel' in tracer && typeof tracer.useMegakernel === 'function';

export function createPathTracer(renderer: WebGPURenderer): PathTracer {
  const tracer = new WebGPUPathTracer(renderer);
  if (!reachable(tracer))
    throw new Error(
      'three-gpu-pathtracer no longer has useMegakernel() and _denoiser, which render mode uses ' +
        'for the megakernel and the raw capture: adapt render-mode/pathtracer.ts to the new version.',
    );
  return tracer;
}

export function withoutDenoiser(tracer: PathTracer, render: () => void): void {
  const denoiser = tracer._denoiser;
  tracer._denoiser = null;
  try {
    render();
  } finally {
    tracer._denoiser = denoiser;
  }
}
