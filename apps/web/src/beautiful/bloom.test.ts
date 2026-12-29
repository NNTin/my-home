import {
  CustomBlending,
  NoBlending,
  WebGLRenderTarget,
  type Camera,
  type Mesh,
  type Object3D,
  type RawShaderMaterial,
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  BLOOM,
  createBloom,
  DOWN_FRAGMENT,
  mipSizes,
  PREFILTER_FRAGMENT,
  UP_FRAGMENT,
  type Bloom,
} from './bloom';

type Renderer = Parameters<Bloom['render']>[0];

interface Drawn {
  into: WebGLRenderTarget | null;
  fragment: string;
  source: unknown;
  blending: number;
  autoClear: boolean;
  threshold: number;
}

function fakeRenderer() {
  const drawn: Drawn[] = [];
  let into: WebGLRenderTarget | null = null;
  const renderer: Partial<Renderer> = {
    autoClear: true,
    setRenderTarget: (target: WebGLRenderTarget | null) => void (into = target),
    render: (object: Object3D, _camera: Camera) => {
      const material = (object as Mesh).material as RawShaderMaterial;
      drawn.push({
        into,
        fragment: material.fragmentShader,
        source: material.uniforms.tSource?.value,
        blending: material.blending,
        autoClear: renderer.autoClear === true,
        threshold: material.uniforms.threshold?.value as number,
      });
    },
  };
  return { renderer: renderer as Renderer, drawn };
}

describe('the bloom of the beautiful frame', () => {
  it('blurs 5 mips from half the frame’s size, each half the one before, none under a pixel', () => {
    expect(mipSizes(1920, 1080).map((s) => [s.x, s.y])).toEqual([
      [960, 540],
      [480, 270],
      [240, 135],
      [120, 68],
      [60, 34],
    ]);
    expect(mipSizes(3, 1).map((s) => [s.x, s.y])).toEqual([
      [2, 1],
      [1, 1],
      [1, 1],
      [1, 1],
      [1, 1],
    ]);
  });

  it('keeps what is brighter than its threshold from the frame, then halves it down the mips and adds each back on the way up', () => {
    const { renderer, drawn } = fakeRenderer();
    const bloom = createBloom();
    const frame = new WebGLRenderTarget(64, 32);
    const texture = bloom.render(renderer, frame, 1);
    expect(drawn.map((d) => d.fragment)).toEqual([
      PREFILTER_FRAGMENT,
      ...Array<string>(BLOOM.mips - 1).fill(DOWN_FRAGMENT),
      ...Array<string>(BLOOM.mips - 1).fill(UP_FRAGMENT),
    ]);
    const mips = drawn.slice(0, BLOOM.mips).map((d) => d.into);
    expect(drawn[0]?.source).toBe(frame.texture);
    drawn.slice(1, BLOOM.mips).forEach((d, i) => expect(d.source).toBe(mips[i]?.texture));
    drawn.slice(BLOOM.mips).forEach((d, i) => {
      expect(d.into).toBe(mips[BLOOM.mips - 2 - i]);
      expect(d.source).toBe(mips[BLOOM.mips - 1 - i]?.texture);
    });
    expect(texture).toBe(mips[0]?.texture);
    expect(mips.map((m) => [m?.width, m?.height])).toEqual(mipSizes(64, 32).map((s) => [s.x, s.y]));
  });

  it('adds on the way up and replaces on the way down, never clearing a mip, and leaves the renderer’s clearing as it was', () => {
    const { renderer, drawn } = fakeRenderer();
    const bloom = createBloom();
    bloom.render(renderer, new WebGLRenderTarget(64, 32), 1);
    expect(drawn.every((d) => !d.autoClear)).toBe(true);
    expect(renderer.autoClear).toBe(true);
    expect(drawn.slice(0, BLOOM.mips).every((d) => d.blending === NoBlending)).toBe(true);
    expect(drawn.slice(BLOOM.mips).every((d) => d.blending === CustomBlending)).toBe(true);
  });

  it('keeps the threshold in exposed light: a view exposed twice as bright blooms from half the light', () => {
    const { renderer, drawn } = fakeRenderer();
    const bloom = createBloom();
    bloom.render(renderer, new WebGLRenderTarget(64, 32), 1);
    bloom.render(renderer, new WebGLRenderTarget(64, 32), 2);
    const thresholds = drawn
      .filter((d) => d.fragment === PREFILTER_FRAGMENT)
      .map((d) => d.threshold);
    expect(thresholds).toEqual([BLOOM.threshold, BLOOM.threshold / 2]);
  });

  it('keeps its mips while the frame keeps its size, follows it when it changes, and lets them go', () => {
    const { renderer, drawn } = fakeRenderer();
    const bloom = createBloom();
    bloom.render(renderer, new WebGLRenderTarget(64, 32), 1);
    const first = drawn[0]?.into;
    bloom.render(renderer, new WebGLRenderTarget(64, 32), 1);
    expect(drawn[BLOOM.mips * 2 - 1]?.into).toBe(first);
    bloom.render(renderer, new WebGLRenderTarget(128, 64), 1);
    expect(drawn.at(-(BLOOM.mips * 2 - 1))?.into).toBe(first);
    expect([first?.width, first?.height]).toEqual([64, 32]);
    let disposed = 0;
    first?.addEventListener('dispose', () => (disposed += 1));
    bloom.dispose();
    expect(disposed).toBe(1);
  });

  it('is subtle and the same every frame: a small strength, and no time or noise in its shaders', () => {
    expect(BLOOM.strength).toBeLessThanOrEqual(0.1);
    for (const shader of [PREFILTER_FRAGMENT, DOWN_FRAGMENT, UP_FRAGMENT])
      expect(shader).not.toMatch(/time|random|noise|gl_FragCoord/i);
  });
});
