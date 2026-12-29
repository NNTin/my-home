import {
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  type Camera,
  type Object3D,
  type Vector2,
  type WebGLExtensions,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { AmbientOcclusion } from '../beautiful/render-beautiful';
import { stillReport } from '../quality/stillReport';
import { FrameOutput, outputSwitches, type Antialiasing } from './output';
import { STILL_JITTER, STILL_SAMPLES } from './still';

type Renderer = ConstructorParameters<typeof FrameOutput>[0];
type Bound = Parameters<Renderer['setRenderTarget']>[0];

function rig(antialiasing: Antialiasing, floats = true) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 2, 0.1, 100);
  camera.updateProjectionMatrix();
  const projection = camera.projectionMatrix.clone();
  const sun = new DirectionalLight();
  const projections: number[][] = [];
  const sums: Bound[] = [];
  const clears: { scene: boolean[]; sum: boolean[] } = { scene: [], sum: [] };
  let into: Bound = null;
  const extensions: Partial<WebGLExtensions> = { has: () => floats };
  const context: Partial<WebGL2RenderingContext> = {};
  const fake: Partial<Renderer> = {
    autoClear: true,
    extensions: extensions as WebGLExtensions,
    getDrawingBufferSize: (size: Vector2) => size.set(64, 32),
    getContext: () => context as WebGL2RenderingContext,
    setClearColor: () => undefined,
    clear: () => undefined,
    setRenderTarget: (target) => void (into = target),
    render: (object: Object3D, seen: Camera) => {
      const autoClear = fake.autoClear === true;
      if (object === scene) {
        projections.push([...seen.projectionMatrix.elements]);
        clears.scene.push(autoClear);
      } else if (into !== null) {
        sums.push(into);
        clears.sum.push(autoClear);
      }
    },
  };
  const occlusion: AmbientOcclusion = {
    shades: true,
    shadesMoving: false,
    render: () => undefined,
    dispose: () => undefined,
  };
  const output = new FrameOutput(fake as Renderer);
  output.setAmbientOcclusion(occlusion);
  output.setAntialiasing(antialiasing);
  const governor = { moving: false, shadesMoving: false, movingShaded: () => undefined };
  const frame = (tier: 'fast' | 'beautiful', still = false) =>
    output.render(scene, camera, tier, { sun, moving: governor, still });
  return { output, camera, projection, projections, sums, clears, fake, governor, frame };
}

afterEach(() => {
  outputSwitches.scale = 1;
});

describe('the supersampled still', () => {
  it('is owed once a beautiful frame rests, and draws the next one from 16 jittered frames', () => {
    const { output, camera, projection, projections, sums, clears, fake, frame } =
      rig('supersampled');
    expect(output.owesStill()).toBe(false);
    frame('beautiful');
    expect(projections).toHaveLength(1);
    expect(output.owesStill()).toBe(true);
    frame('beautiful');
    expect(projections).toHaveLength(1 + STILL_SAMPLES);
    const jittered = projections.slice(1);
    expect(new Set(jittered.map((m) => m.join())).size).toBe(STILL_SAMPLES);
    for (const m of jittered) {
      expect(m.filter((_, i) => i !== 8 && i !== 9)).toEqual(
        projection.elements.filter((_, i) => i !== 8 && i !== 9),
      );
    }
    expect(camera.projectionMatrix.equals(projection)).toBe(true);
    expect(new Set(sums.slice(0, STILL_SAMPLES)).size).toBe(1);
    expect(clears.sum).toEqual(Array.from({ length: STILL_SAMPLES }, () => false));
    expect(clears.scene).toEqual(Array.from({ length: 1 + STILL_SAMPLES }, () => true));
    expect(fake.autoClear).toBe(true);
    expect(output.owesStill()).toBe(false);
    frame('beautiful');
    expect(projections).toHaveLength(2 + STILL_SAMPLES);
    expect(output.owesStill()).toBe(true);
  });

  it('is not drawn when the view moves again before the owed frame', () => {
    const { output, projections, governor, frame } = rig('supersampled');
    frame('beautiful');
    expect(output.owesStill()).toBe(true);
    governor.moving = true;
    frame('beautiful');
    expect(projections).toHaveLength(2);
    governor.moving = false;
    expect(output.owesStill()).toBe(true);
  });

  it('is drawn for a still that is asked for, an export, without being owed', () => {
    const { projections, frame } = rig('supersampled');
    frame('beautiful', true);
    expect(projections).toHaveLength(STILL_SAMPLES);
  });

  it('is never owed after a fast frame, with best, or without a float target', () => {
    const fast = rig('supersampled');
    fast.frame('fast');
    expect(fast.output.owesStill()).toBe(false);
    for (const plain of [rig('best'), rig('supersampled', false)]) {
      plain.frame('beautiful');
      expect(plain.output.owesStill()).toBe(false);
      plain.frame('beautiful', true);
      expect(plain.projections).toHaveLength(2);
    }
  });

  it('reports what it took once the GPU has drawn it', async () => {
    const before = stillReport().stills;
    rig('supersampled').frame('beautiful', true);
    await Promise.resolve();
    expect(stillReport()).toMatchObject({ stills: before + 1, stillSamples: STILL_SAMPLES });
    expect(stillReport().stillMs).toBeGreaterThanOrEqual(0);
  });

  it('jitters by a fixed sequence inside the pixel, centred on it', () => {
    expect(STILL_JITTER).toHaveLength(STILL_SAMPLES);
    for (const axis of [0, 1] as const) {
      const values = STILL_JITTER.map((point) => point[axis]);
      expect(values.reduce((sum, v) => sum + v, 0)).toBeCloseTo(0, 12);
      for (const v of values) expect(Math.abs(v)).toBeLessThan(0.5);
    }
  });
});

describe('the render scale', () => {
  it('draws every target at the scale of the drawing buffer, and the what-if scales it again', () => {
    const { output } = rig('best');
    expect(output.setRenderScale(1)).toBe(false);
    expect(output.target('beautiful').width).toBe(64);
    expect(output.setRenderScale(0.5)).toBe(true);
    expect([output.target('beautiful').width, output.target('beautiful').height]).toEqual([32, 16]);
    expect([output.target('fast').width, output.target('fast').height]).toEqual([32, 16]);
    outputSwitches.scale = 0.75;
    expect([output.target('fast').width, output.target('fast').height]).toEqual([24, 12]);
  });
});
