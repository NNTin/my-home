import {
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  type BufferGeometry,
  type Camera,
  type Material,
  type Mesh,
  type Object3D,
  type Vector2,
  type WebGLExtensions,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { AmbientOcclusion } from '../beautiful/render-beautiful';
import { stillReport } from '../quality/stillReport';
import { ADAPTATION_NAME } from './adaptation';
import { FrameOutput, type Antialiasing } from './output';
import { MOVING_SCALE, outputSwitches } from './outputSwitches';
import { STILL_JITTER, STILL_SAMPLES, STILL_SAMPLES_PER_FRAME } from './still';

const STILL_FRAMES = STILL_SAMPLES / STILL_SAMPLES_PER_FRAME;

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
  const shown = { frames: 0 };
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
      if ((object as Mesh<BufferGeometry, Material>).material?.name === ADAPTATION_NAME) return;
      const autoClear = fake.autoClear === true;
      if (object === scene) {
        projections.push([...seen.projectionMatrix.elements]);
        clears.scene.push(autoClear);
      } else if (into !== null) {
        sums.push(into);
        clears.sum.push(autoClear);
      } else shown.frames += 1;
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
  const asked = { frames: 0 };
  const invalidate = () => void (asked.frames += 1);
  const frame = (tier: 'fast' | 'beautiful', still = false) =>
    output.render(scene, camera, tier, { sun, moving: governor, still, invalidate });
  return {
    output,
    camera,
    projection,
    projections,
    sums,
    clears,
    fake,
    governor,
    frame,
    shown,
    asked,
  };
}

afterEach(() => {
  outputSwitches.scale = 1;
  outputSwitches.movingScale = MOVING_SCALE;
});

describe('the supersampled still', () => {
  it('is owed once a beautiful frame rests, and sums 16 jittered frames, a few each frame', () => {
    const { output, camera, projection, projections, sums, clears, fake, frame, shown, asked } =
      rig('supersampled');
    expect(output.owesStill()).toBe(false);
    frame('beautiful');
    expect(projections).toHaveLength(1);
    expect(shown.frames).toBe(1);
    expect(output.owesStill()).toBe(true);
    for (let i = 1; i <= STILL_FRAMES; i++) {
      frame('beautiful');
      expect(projections).toHaveLength(1 + i * STILL_SAMPLES_PER_FRAME);
      expect(output.stillPending()).toBe(i < STILL_FRAMES);
      expect(output.owesStill()).toBe(i < STILL_FRAMES);
      expect(shown.frames).toBe(i < STILL_FRAMES ? 1 : 2);
      expect(asked.frames).toBe(Math.min(i, STILL_FRAMES - 1));
    }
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

  it('never queues a moving frame behind it: movement drops a pending still, and the next frame is the moving one', () => {
    const { output, projections, governor, frame, shown } = rig('supersampled');
    frame('beautiful');
    output.owesStill();
    frame('beautiful');
    frame('beautiful');
    expect(output.stillPending()).toBe(true);
    const before = { projections: projections.length, shown: shown.frames };
    governor.moving = true;
    frame('fast');
    expect(projections.length - before.projections).toBe(1);
    expect(shown.frames - before.shown).toBe(1);
    expect(output.stillPending()).toBe(false);
    governor.moving = false;
    expect(output.owesStill()).toBe(false);
    frame('beautiful');
    expect(output.owesStill()).toBe(true);
    frame('beautiful');
    expect(projections.length - before.projections).toBe(2 + STILL_SAMPLES_PER_FRAME);
    expect(output.stillPending()).toBe(true);
  });

  it('asks the GPU for at most a few samples a frame while it sums', () => {
    const { output, projections, frame } = rig('supersampled');
    frame('beautiful');
    output.owesStill();
    let last = projections.length;
    for (let i = 0; i < STILL_FRAMES; i++) {
      frame('beautiful');
      expect(projections.length - last).toBeLessThanOrEqual(STILL_SAMPLES_PER_FRAME);
      last = projections.length;
    }
    expect(STILL_SAMPLES_PER_FRAME).toBeLessThanOrEqual(2);
  });

  it('starts again when the view changes while it sums', () => {
    const { output, camera, projections, frame, shown } = rig('supersampled');
    frame('beautiful');
    output.owesStill();
    frame('beautiful');
    camera.position.x += 1;
    camera.updateMatrixWorld();
    for (let i = 0; i < STILL_FRAMES - 1; i++) frame('beautiful');
    expect(output.stillPending()).toBe(true);
    expect(shown.frames).toBe(1);
    frame('beautiful');
    expect(output.stillPending()).toBe(false);
    expect(shown.frames).toBe(2);
    expect(projections).toHaveLength(1 + STILL_SAMPLES_PER_FRAME + STILL_SAMPLES);
  });

  it('draws a still that is asked for whole, even while one is summing', () => {
    const { output, projections, frame, shown } = rig('supersampled');
    frame('beautiful');
    output.owesStill();
    frame('beautiful');
    frame('beautiful', true);
    expect(projections).toHaveLength(1 + STILL_SAMPLES_PER_FRAME + STILL_SAMPLES);
    expect(shown.frames).toBe(2);
    expect(output.stillPending()).toBe(false);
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

  it('draws a moving frame at 0.75 by default and the settled frame whole, reallocating once a change', () => {
    const { output, governor, frame } = rig('best');
    const pixels = () => output.target('fast').width * output.target('fast').height;
    frame('fast');
    const whole = pixels();
    const target = output.target('fast');
    let reallocated = 0;
    target.addEventListener('dispose', () => void (reallocated += 1));
    governor.moving = true;
    frame('fast');
    frame('fast');
    frame('fast');
    expect(pixels() / whole).toBeCloseTo(0.5625, 4);
    expect(reallocated).toBe(1);
    expect(output.owesSettle()).toBe(true);
    governor.moving = false;
    frame('fast');
    frame('fast');
    expect(pixels()).toBe(whole);
    expect(reallocated).toBe(2);
    expect(output.owesSettle()).toBe(false);
    expect(output.target('fast')).toBe(target);
  });

  it('settles a beautiful view at its full size after moving frames drawn small', () => {
    const { output, governor, frame } = rig('best');
    governor.moving = true;
    frame('fast');
    expect(output.target('fast').width).toBe(48);
    expect(output.owesSettle()).toBe(true);
    governor.moving = false;
    frame('beautiful');
    expect([output.target('beautiful').width, output.target('beautiful').height]).toEqual([64, 32]);
    expect(output.owesSettle()).toBe(false);
  });

  it('owes no settle while moving frames are drawn whole', () => {
    const { output, governor, frame } = rig('best');
    outputSwitches.movingScale = 1;
    governor.moving = true;
    frame('fast');
    expect(output.owesSettle()).toBe(false);
    expect(output.target('fast').width).toBe(64);
  });
});
