import {
  DirectionalLight,
  PerspectiveCamera,
  Scene,
  type Object3D,
  type Vector2,
  type WebGLExtensions,
  type WebGLRenderTarget,
} from 'three';
import { describe, expect, it } from 'vitest';
import type { AmbientOcclusion, OcclusionFrame } from '../beautiful/render-beautiful';
import { FrameOutput } from './output';

type Renderer = ConstructorParameters<typeof FrameOutput>[0];
type Bound = Parameters<Renderer['setRenderTarget']>[0];

function rig(shadesMoving: boolean) {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const sun = new DirectionalLight();
  const drawn: Bound[] = [];
  let into: Bound = null;
  const extensions: Partial<WebGLExtensions> = { has: () => true };
  const context: Partial<WebGLRenderingContext> = {};
  const fake: Partial<Renderer> = {
    extensions: extensions as WebGLExtensions,
    getContext: () => context as WebGLRenderingContext,
    getDrawingBufferSize: (size: Vector2) => size.set(64, 32),
    setClearColor: () => undefined,
    setRenderTarget: (target) => void (into = target),
    render: (object: Object3D) => void (object === scene && drawn.push(into)),
  };
  const shaded: { into: WebGLRenderTarget; frame: OcclusionFrame }[] = [];
  const occlusion: AmbientOcclusion = {
    shades: true,
    shadesMoving,
    render: (_renderer, _scene, _camera, beauty, _into, frame) =>
      void shaded.push({ into: beauty, frame }),
    dispose: () => undefined,
  };
  const output = new FrameOutput(fake as Renderer);
  output.setAmbientOcclusion(occlusion);
  const reported: boolean[] = [];
  const frame = (tier: 'fast' | 'beautiful', moving: boolean) =>
    output.render(scene, camera, tier, {
      sun,
      moving: { shadesMoving: moving, movingShaded: (done) => void reported.push(done) },
    });
  return { output, frame, drawn, shaded, sun, reported, bound: () => into };
}

describe('moving frames with ambient occlusion', () => {
  it('stay fast frames without it until a refined frame has warmed the moving pass', () => {
    const { output, frame, drawn, shaded, sun, reported, bound } = rig(true);
    frame('fast', true);
    expect(shaded).toEqual([]);
    expect(drawn.at(-1)).toBe(output.target('fast'));
    frame('beautiful', true);
    expect(bound()).toBeNull();
    expect(shaded.map(({ frame }) => frame)).toEqual([
      { sun, moving: false },
      { sun, moving: true },
    ]);
    expect(shaded.map(({ into }) => into)).toEqual([
      output.target('beautiful'),
      output.target('moving'),
    ]);
    frame('fast', true);
    expect(shaded.at(-1)).toEqual({ into: output.target('moving'), frame: { sun, moving: true } });
    frame('fast', false);
    expect(shaded).toHaveLength(3);
    expect(drawn.at(-1)).toBe(output.target('fast'));
    expect(reported).toEqual([false, false, true, false]);
  });

  it('draw into a target of their own, with a depth texture and without samples', () => {
    const { output } = rig(true);
    const moving = output.target('moving');
    expect(moving.depthTexture).not.toBeNull();
    expect(moving.samples).toBe(0);
    expect(output.target('fast').depthTexture).toBeNull();
    expect(output.target('beautiful').samples).toBe(4);
  });

  it('are never shaded where the occlusion cannot shade them, as on a phone', () => {
    const { frame, shaded, reported } = rig(false);
    frame('beautiful', true);
    frame('fast', true);
    frame('fast', true);
    expect(shaded.map(({ frame }) => frame.moving)).toEqual([false]);
    expect(reported).toEqual([false, false, false]);
  });
});
