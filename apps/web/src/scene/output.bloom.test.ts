import {
  PerspectiveCamera,
  Scene,
  Texture,
  type Mesh,
  type Object3D,
  type RawShaderMaterial,
  type Vector2,
  type WebGLExtensions,
  type WebGLRenderTarget,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { AmbientOcclusion } from '../beautiful/render-beautiful';
import { FrameOutput } from './output';
import { outputSwitches } from './outputSwitches';
import { NO_BLOOM } from './outputFragment';

type Renderer = ConstructorParameters<typeof FrameOutput>[0];

function rig({ floats = true, bloom = true, shadesMoving = false } = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const glow = new Texture();
  const bloomed: { frame: WebGLRenderTarget; exposure: number }[] = [];
  const shown: { strength: number; bloom: unknown }[] = [];
  const extensions: Partial<WebGLExtensions> = { has: () => floats };
  const context: Partial<WebGL2RenderingContext> = {};
  const fake: Partial<Renderer> = {
    autoClear: true,
    extensions: extensions as WebGLExtensions,
    getDrawingBufferSize: (size: Vector2) => size.set(64, 32),
    getContext: () => context as WebGL2RenderingContext,
    setClearColor: () => undefined,
    setRenderTarget: () => undefined,
    compileAsync: async (object: Object3D) => Promise.resolve(object),
    render: (object: Object3D) => {
      const material = (object as Mesh).material as RawShaderMaterial | undefined;
      if (material?.name !== 'my-home output') return;
      shown.push({
        strength: material.uniforms.bloomStrength?.value as number,
        bloom: material.uniforms.tBloom?.value,
      });
    },
  };
  const occlusion: AmbientOcclusion = {
    shades: true,
    shadesMoving,
    render: () => undefined,
    dispose: () => undefined,
    ...(bloom && {
      bloom: {
        strength: 0.06,
        render: (_renderer, frame, exposure) => {
          bloomed.push({ frame, exposure });
          return glow;
        },
        dispose: () => undefined,
      },
    }),
  };
  const output = new FrameOutput(fake as Renderer);
  output.setAmbientOcclusion(occlusion);
  return { output, scene, camera, glow, bloomed, shown };
}

afterEach(() => {
  outputSwitches.bloom = true;
});

describe('the bloom of the output', () => {
  it('adds the glow of a beautiful frame at its strength, at the exposure of the view', () => {
    const { output, scene, camera, glow, bloomed, shown } = rig();
    output.setExposure(1.5);
    output.render(scene, camera, 'beautiful');
    expect(bloomed).toHaveLength(1);
    expect(bloomed[0]?.exposure).toBeCloseTo(1.5);
    expect(shown.at(-1)).toEqual({ strength: 0.06, bloom: glow });
  });

  it('adds none to a fast frame', () => {
    const still = rig();
    still.output.render(still.scene, still.camera, 'fast');
    expect(still.bloomed).toHaveLength(0);
    expect(still.shown.at(-1)).toEqual({ strength: 0, bloom: NO_BLOOM });
  });

  it('adds none with no half-float frame to find the bright light in, with bloom off, or while switched off to measure', () => {
    for (const made of [rig({ floats: false }), rig({ bloom: false })]) {
      made.output.render(made.scene, made.camera, 'beautiful');
      expect(made.bloomed).toHaveLength(0);
      expect(made.shown.at(-1)).toEqual({ strength: 0, bloom: NO_BLOOM });
    }
    const measured = rig();
    outputSwitches.bloom = false;
    measured.output.render(measured.scene, measured.camera, 'beautiful');
    expect(measured.shown.at(-1)).toEqual({ strength: 0, bloom: NO_BLOOM });
    outputSwitches.bloom = true;
    measured.output.render(measured.scene, measured.camera, 'beautiful');
    expect(measured.shown.at(-1)?.strength).toBe(0.06);
  });

  it('draws the bloom once while the beautiful frame compiles, so its programs link ahead', async () => {
    const { output, scene, camera, bloomed } = rig();
    await output.compile(scene, camera);
    expect(bloomed).toHaveLength(1);
  });
});
