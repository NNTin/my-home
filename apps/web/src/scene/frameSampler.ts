import { useEffect, useMemo } from 'react';
import type { WebGLRenderer } from 'three';
import type { Tier } from '../quality/governor';
import type { AdaptationReadout } from './adaptation';
import { usePerfShown } from '../quality/perfSwitch';

export interface FrameReading {
  moving: boolean;
  tier: Tier;
  x: number;
  z: number;
  eye?: AdaptationReadout | undefined;
}

export interface FrameSample extends FrameReading {
  frame: number;
  at: number;
  luma: number;
  linear: number;
}

export interface FrameSamples {
  start(): void;
  stop(): void;
  samples(after?: number): FrameSample[];
}

export interface FrameScreen {
  size(): { width: number; height: number };
  read(width: number, height: number, into: Uint8Array): void;
}

declare global {
  interface Window {
    __myHomeFrames?: FrameSamples;
    __myHomeFrameSampling?: boolean;
  }
}

export const KEPT = 64;
export const EVERY = 2;

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const linearOf = (value: number) => LINEAR[value] ?? 0;

export function frameLuminance(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  every = EVERY,
): { luma: number; linear: number } {
  let [luma, linear, count] = [0, 0, 0];
  for (let y = 0; y < height; y += every)
    for (let x = 0; x < width; x += every) {
      const i = (y * width + x) * 4;
      const [r, g, b] = [rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0];
      luma += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      linear += 0.2126 * linearOf(r) + 0.7152 * linearOf(g) + 0.0722 * linearOf(b);
      count += 1;
    }
  return count === 0
    ? { luma: 0, linear: 0 }
    : { luma: luma / count / 255, linear: linear / count };
}

export function screenOf(gl: WebGLRenderer): FrameScreen {
  return {
    size() {
      const context = gl.getContext();
      return { width: context.drawingBufferWidth, height: context.drawingBufferHeight };
    },
    read(width, height, into) {
      const context = gl.getContext();
      gl.setRenderTarget(null);
      context.readPixels(0, 0, width, height, context.RGBA, context.UNSIGNED_BYTE, into);
    },
  };
}

export interface FrameSampler {
  readonly on: boolean;
  record(screen: FrameScreen, reading: FrameReading): void;
  readonly frames: FrameSamples;
}

export function createFrameSampler(kept = KEPT): FrameSampler {
  let on = false;
  let frame = 0;
  let pixels = new Uint8Array(0);
  const ring: FrameSample[] = [];
  return {
    get on() {
      return on;
    },
    record(screen, reading) {
      if (!on) return;
      const { width, height } = screen.size();
      if (pixels.length !== width * height * 4) pixels = new Uint8Array(width * height * 4);
      screen.read(width, height, pixels);
      frame += 1;
      ring.push({
        ...reading,
        frame,
        at: performance.now(),
        ...frameLuminance(pixels, width, height),
      });
      if (ring.length > kept) ring.splice(0, ring.length - kept);
    },
    frames: {
      start() {
        on = true;
      },
      stop() {
        on = false;
      },
      samples: (after = 0) => ring.filter((sample) => sample.frame > after),
    },
  };
}

export function useFrameSampler(): FrameSampler {
  const perf = usePerfShown();
  const sampler = useMemo(() => createFrameSampler(), []);
  useEffect(() => {
    if (!perf) return;
    const { frames } = sampler;
    if (window.__myHomeFrameSampling === true) frames.start();
    window.__myHomeFrames = frames;
    return () => {
      frames.stop();
      delete window.__myHomeFrames;
    };
  }, [perf, sampler]);
  return sampler;
}
