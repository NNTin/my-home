import { DirectionalLight, PerspectiveCamera, Scene, Texture, WebGLRenderTarget } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AmbientOcclusion } from './render-beautiful';

interface FakePass {
  configuration: Record<string, unknown>;
  contact: number;
  renders: number;
  lights: unknown[];
}

const made = vi.hoisted(() => ({
  passes: [] as FakePass[],
  tufts: 0,
}));

vi.mock('n8ao', () => ({
  N8AOPass: class {
    configuration: Record<string, unknown> = {};
    beautyRenderTarget = { dispose: () => undefined };
    contact = 0;
    renders = 0;
    lights: unknown[] = [];
    constructor() {
      made.passes.push(this);
    }
    setSize() {}
    render() {
      this.renders += 1;
    }
  },
}));

vi.mock('./occlusion-shaders', () => ({
  shadeWithContact: (pass: FakePass, samples: number) => {
    pass.contact = samples;
    return { light: (_camera: unknown, light: unknown) => pass.lights.push(light) };
  },
}));

vi.mock('./tufts', () => ({
  createTufts: () => {
    made.tufts += 1;
    return { dispose: () => undefined };
  },
}));

const { createAmbientOcclusion, OCCLUSION_INTENSITY } = await import('./render-beautiful');

type Renderer = Parameters<AmbientOcclusion['render']>[0];

const renderer: Partial<Renderer> = {};

describe('the beautiful frame’s extras', () => {
  it('darken by the occlusion as measured, so a door frame in its niche’s corner keeps about 0.7 of its leaf, as in the passage’s photos', () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    createAmbientOcclusion(scene, camera, false);
    expect(made.passes.at(-1)?.configuration).toMatchObject({ intensity: OCCLUSION_INTENSITY });
    const frameOpen = 0.3 ** (1 / 3);
    const leafShare = (power: number) => frameOpen ** power;
    expect(leafShare(OCCLUSION_INTENSITY)).toBeGreaterThan(0.59);
    expect(leafShare(OCCLUSION_INTENSITY)).toBeLessThan(0.83);
  });

  it('shade with 32 and 8 contact samples by default, 48 and 12 at ultra, 12 and 4 at half resolution when low, and not at all when off', () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    expect(createAmbientOcclusion(scene, camera, false).shades).toBe(true);
    expect(made.passes.at(-1)).toMatchObject({
      configuration: { aoSamples: 32, halfRes: false },
      contact: 8,
    });
    createAmbientOcclusion(scene, camera, false, { occlusion: 'ultra', tufts: true });
    expect(made.passes.at(-1)).toMatchObject({
      configuration: { aoSamples: 48, denoiseSamples: 16, halfRes: false },
      contact: 12,
    });
    createAmbientOcclusion(scene, camera, false, { occlusion: 'low', tufts: true });
    expect(made.passes.at(-1)).toMatchObject({
      configuration: { aoSamples: 12, halfRes: true },
      contact: 4,
    });
    const off = createAmbientOcclusion(scene, camera, false, { occlusion: 'off', tufts: true });
    expect(off.shades).toBe(false);
  });

  it('shade a desktop’s moving frames at high and ultra with a second pass at half resolution, made when first asked for', () => {
    const scene = new Scene();
    scene.environment = new Texture();
    scene.environmentIntensity = 0.3;
    const camera = new PerspectiveCamera();
    const sun = new DirectionalLight();
    const target = new WebGLRenderTarget(4, 4);
    const occlusion = createAmbientOcclusion(scene, camera, false);
    expect(occlusion.shadesMoving).toBe(true);
    const still = made.passes.length;
    const draw = (moving: boolean) =>
      occlusion.render(renderer as Renderer, scene, camera, target, target, { sun, moving });
    draw(false);
    expect(made.passes).toHaveLength(still);
    draw(true);
    draw(true);
    expect(made.passes).toHaveLength(still + 1);
    const moving = made.passes.at(-1);
    expect(moving).toMatchObject({ configuration: { aoSamples: 32, halfRes: true }, renders: 2 });
    expect(made.passes[still - 1]).toMatchObject({ renders: 1, lights: [{ sun, ambient: 0.3 }] });
  });

  it('never shade a moving frame on a phone, at low or when off, and count no ambient light without an environment', () => {
    const scene = new Scene();
    scene.environmentIntensity = 0.3;
    const camera = new PerspectiveCamera();
    expect(createAmbientOcclusion(scene, camera, true).shadesMoving).toBe(false);
    const low = createAmbientOcclusion(scene, camera, false, { occlusion: 'low', tufts: true });
    const lowPass = made.passes.at(-1);
    expect(low.shadesMoving).toBe(false);
    const off = createAmbientOcclusion(scene, camera, false, { occlusion: 'off', tufts: true });
    expect(off.shadesMoving).toBe(false);
    const before = made.passes.length;
    const target = new WebGLRenderTarget(4, 4);
    low.render(renderer as Renderer, scene, camera, target, target, {
      sun: undefined,
      moving: true,
    });
    expect(made.passes).toHaveLength(before);
    expect(lowPass?.lights).toEqual([{ sun: undefined, ambient: 0 }]);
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

  it('bloom only when bloom is on, and let the bloom go with the rest', () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    expect(createAmbientOcclusion(scene, camera, false).bloom).toBeUndefined();
    const bloomed = createAmbientOcclusion(scene, camera, false, {
      occlusion: 'off',
      tufts: false,
      bloom: true,
    });
    expect(bloomed.bloom?.strength).toBeGreaterThan(0);
    expect(() => bloomed.dispose()).not.toThrow();
  });
});
