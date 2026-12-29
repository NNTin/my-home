import {
  finishes,
  LUMINANCE_WEIGHTS,
  measuredRoughness,
  type DeviceClass,
  type MeasuredRoughness,
} from '@my-home/shared';
import {
  LinearMipmapLinearFilter,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  ShaderLib,
  Texture,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { FinishMaterials } from './materials';
import {
  fitSurfaceRoughness,
  noiseAmplitude,
  noiseSurface,
  noiseTint,
  patchSurface,
  reflectionUniforms,
  shadeSurface,
  shareSurface,
  SURFACE_NOISE,
  surfaceNoiseData,
  surfaceOf,
  surfaceNoiseTexture,
  surfaceSwitches,
  surfaceUniforms,
  type SurfaceUniforms,
} from './surface';
import { FinishTextures } from './textures';

const finish = (id: string) => {
  const found = finishes.get(id);
  if (!found) throw new Error(`the library has ${id}`);
  return found;
};

const measured = (set: string): MeasuredRoughness => {
  const found = measuredRoughness[set];
  if (!found) throw new Error(`${set} has a measured roughness`);
  return found;
};

const uniformsOf = (material: MeshStandardMaterial): SurfaceUniforms => {
  const found = surfaceUniforms(material);
  if (!found) throw new Error(`${material.name} is shaded`);
  return found;
};

const shaded = (noise: boolean, amplitude = 0, tint = 0) => {
  const material = new MeshStandardMaterial();
  shadeSurface(material, { noise, amplitude, tint });
  return material;
};

const clamped = (value: number, top = 1) => Math.min(Math.max(value, 0), top);

describe('the surface noise', () => {
  const { size } = SURFACE_NOISE;
  const data = surfaceNoiseData();
  const at = (x: number, y: number) => data[(y % size) * size + (x % size)] ?? 0;

  it('is the same bytes on every visit, one per texel', () => {
    expect(data).toHaveLength(size * size);
    expect(surfaceNoiseData()).toEqual(data);
  });

  it('centres on the middle of its range and reaches an end, so it moves roughness either way by at most its amplitude', () => {
    const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
    const low = data.reduce((least, value) => Math.min(least, value), 255);
    const high = data.reduce((most, value) => Math.max(most, value), 0);
    expect(Math.abs(mean - 127.5)).toBeLessThan(1);
    expect(low === 0 || high === 255).toBe(true);
    expect(high - low).toBeGreaterThan(160);
  });

  it('tiles: its opposite edges meet as smoothly as any two neighbours inside it', () => {
    let inside = 0;
    let seam = 0;
    for (let i = 0; i < size; i += 1) {
      for (let j = 0; j + 1 < size; j += 1)
        inside = Math.max(
          inside,
          Math.abs(at(j + 1, i) - at(j, i)),
          Math.abs(at(i, j + 1) - at(i, j)),
        );
      seam = Math.max(
        seam,
        Math.abs(at(0, i) - at(size - 1, i)),
        Math.abs(at(i, 0) - at(i, size - 1)),
      );
    }
    expect(seam).toBeGreaterThan(0);
    expect(seam).toBeLessThanOrEqual(inside);
  });

  it('is one texture for every finish: a byte per texel, repeating, mipmapped and not a colour', () => {
    const texture = surfaceNoiseTexture();
    expect(surfaceNoiseTexture()).toBe(texture);
    const image = texture.image as { width: number; height: number };
    expect([image.width, image.height]).toEqual([size, size]);
    expect(texture.format).toBe(RedFormat);
    expect([texture.wrapS, texture.wrapT]).toEqual([RepeatWrapping, RepeatWrapping]);
    expect(texture.minFilter).toBe(LinearMipmapLinearFilter);
    expect(texture.generateMipmaps).toBe(true);
    expect(texture.colorSpace).toBe(NoColorSpace);
  });

  const GROUND = [
    'grass.lawn',
    'soil.plain',
    'paving.concrete-slab',
    'gravel.fine',
    'asphalt.plain',
    'stone.rubble',
  ];

  it('varies the finishes of floors, walls and the ground, and no other', () => {
    const large = ['tile.oak-look', 'tile.light-60', 'tile.light-20x50', 'paint.plain', ...GROUND];
    for (const id of [...large, 'plaster.fine', 'brick.red', 'floor.neutral', 'shell.neutral'])
      expect(noiseAmplitude(finish(id)), id).toBe(SURFACE_NOISE.amplitude);
    for (const id of [
      'plastic.matt',
      'wood.veneer',
      'metal.brushed',
      'glass.clear',
      'fabric.weave',
    ])
      expect(noiseAmplitude(finish(id)), id).toBe(0);
    for (const id of ['render.facade', 'roof.clay-tile', 'cut.dark'])
      expect(noiseAmplitude(finish(id)), id).toBe(0);
    expect(noiseAmplitude(undefined)).toBe(0);
  });

  it('varies the colour of a finish made for the ground, not of a floor that may lie outside', () => {
    for (const id of GROUND) expect(noiseTint(finish(id)), id).toBe(SURFACE_NOISE.tint);
    for (const id of ['concrete.screed', 'tile.oak-look', 'paint.plain', 'render.facade'])
      expect(noiseTint(finish(id)), id).toBe(0);
    expect(noiseTint(undefined)).toBe(0);
  });
});

describe('the patch of the standard shader', () => {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const include = (chunk: string) => `#include <${chunk}>`;

  it('follows chunks three’s standard shader has once, after the values it reads', () => {
    for (const chunk of ['common', 'defaultnormal_vertex', 'worldpos_vertex'])
      expect(vertexShader.split(include(chunk)), chunk).toHaveLength(2);
    for (const chunk of ['common', 'map_fragment', 'roughnessmap_fragment'])
      expect(fragmentShader.split(include(chunk)), chunk).toHaveLength(2);
    expect(vertexShader.indexOf(include('defaultnormal_vertex'))).toBeLessThan(
      vertexShader.indexOf(include('worldpos_vertex')),
    );
    expect(fragmentShader.indexOf(include('map_fragment'))).toBeLessThan(
      fragmentShader.indexOf(include('roughnessmap_fragment')),
    );
  });

  it('adds its uniforms, and its code once after the chunk it follows', () => {
    const uniforms = uniformsOf(shaded(true, SURFACE_NOISE.amplitude, SURFACE_NOISE.tint));
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    patchSurface(shader, uniforms);
    expect(shader.uniforms).toEqual({ ...uniforms, ...reflectionUniforms });
    for (const [name, uniform] of Object.entries(reflectionUniforms))
      expect((shader.uniforms as Record<string, unknown>)[name], name).toBe(uniform);
    const after = (source: string, chunk: string, code: string) => {
      expect(source.split(code), code).toHaveLength(2);
      expect(source.indexOf(code), code).toBeGreaterThan(source.indexOf(include(chunk)));
    };
    after(shader.vertexShader, 'common', 'varying vec2 vSurfaceNoiseUv;');
    after(shader.vertexShader, 'worldpos_vertex', 'vSurfaceNoiseUv = surfacePlane / 4.0;');
    after(shader.fragmentShader, 'common', 'uniform vec3 surfaceRoughness;');
    after(shader.fragmentShader, 'roughnessmap_fragment', 'roughnessFactor *= clamp(');
    after(shader.fragmentShader, 'common', 'uniform float surfaceNoiseTint;');
    after(
      shader.fragmentShader,
      'roughnessmap_fragment',
      'diffuseColor.rgb *= 1.0 + surfaceNoiseTint * surfaceGrain;',
    );
    after(shader.vertexShader, 'worldpos_vertex', 'vReflectionWorld = surfaceAt.xyz;');
    after(shader.fragmentShader, 'common', 'uniform samplerCube reflectionMap;');
    after(
      shader.fragmentShader,
      'lights_fragment_maps',
      'radiance = mix( radiance, reflected * reflectionIntensity, reflectionWeight );',
    );
    expect(shader.fragmentShader).toContain(
      `dot( sampledDiffuseColor.rgb, vec3( ${LUMINANCE_WEIGHTS.join(', ')} ) )`,
    );
  });

  it('gives every standard material one program, shaded or not, and a noise switch keeps it', () => {
    const material = shaded(false, SURFACE_NOISE.amplitude);
    const key = new MeshStandardMaterial().customProgramCacheKey();
    for (const other of [material, shaded(true), material.clone(), new MeshPhysicalMaterial()])
      expect(other.customProgramCacheKey()).toBe(key);
    expect(material.defines).toEqual({ STANDARD: '' });
    const version = material.version;
    noiseSurface(material, true);
    expect(uniformsOf(material).surfaceNoiseAmplitude.value).toBe(SURFACE_NOISE.amplitude);
    expect(uniformsOf(material).surfaceNoise.value).toBe(surfaceNoiseTexture());
    noiseSurface(material, false);
    expect(uniformsOf(material).surfaceNoiseAmplitude.value).toBe(0);
    expect(uniformsOf(material).surfaceNoise.value).toBeNull();
    expect(material.defines).toEqual({ STANDARD: '' });
    expect(material.version).toBe(version);
  });

  it('draws a material it does not shade as three does: no spread and no noise', () => {
    const plain = surfaceOf(new MeshStandardMaterial());
    expect(plain.surfaceRoughness.value.toArray()).toEqual([1, 0, 1]);
    expect(plain.surfaceNoiseAmplitude.value).toBe(0);
    expect(plain.surfaceNoise.value).toBeNull();
  });

  it('varies a ground’s colour with the noise, and its clone’s, until the switch turns it off', () => {
    const ground = shaded(true, SURFACE_NOISE.amplitude, SURFACE_NOISE.tint);
    const tintOnly = shaded(true, 0, SURFACE_NOISE.tint);
    expect(uniformsOf(ground).surfaceNoiseTint.value).toBe(SURFACE_NOISE.tint);
    expect(uniformsOf(tintOnly).surfaceNoise.value).toBe(surfaceNoiseTexture());
    const clone = ground.clone();
    shareSurface(ground, clone);
    noiseSurface(clone, false);
    expect(uniformsOf(ground).surfaceNoiseTint.value).toBe(0);
    noiseSurface(clone, true);
    expect(uniformsOf(ground).surfaceNoiseTint.value).toBe(SURFACE_NOISE.tint);
    expect(surfaceOf(new MeshStandardMaterial()).surfaceNoiseTint.value).toBe(0);
  });

  it('gives a clone its source’s values, so the clone draws the same and follows a switch', () => {
    const source = shaded(true, SURFACE_NOISE.amplitude);
    const clone = source.clone();
    expect(clone.customProgramCacheKey()).toBe(source.customProgramCacheKey());
    expect(clone.defines).toEqual(source.defines);
    expect(surfaceUniforms(clone)).toBeUndefined();
    shareSurface(source, clone);
    expect(uniformsOf(clone)).toBe(uniformsOf(source));
    const version = clone.version;
    noiseSurface(source, false);
    expect(uniformsOf(clone).surfaceNoiseAmplitude.value).toBe(0);
    expect(clone.version).toBe(version);
  });

  it('gives a set’s measured mean the spread its roughness map has along the colour’s luminance', () => {
    const material = shaded(false);
    const fit = measured('tile-oak-look');
    fitSurfaceRoughness(material, fit);
    const { x, y, z } = uniformsOf(material).surfaceRoughness.value;
    for (const luminance of [0, 0.1, 0.25, 0.5, 0.75, 1])
      expect(fit.mean * clamped(x + y * luminance, z), String(luminance)).toBeCloseTo(
        clamped(fit.base + fit.perLuminance * luminance),
        12,
      );
    fitSurfaceRoughness(material);
    expect(uniformsOf(material).surfaceRoughness.value.toArray()).toEqual([1, 0, 1]);
  });
});

describe('the surfaces of the finish materials', () => {
  afterEach(() => {
    surfaceSwitches.noise = true;
  });

  const make = (device: DeviceClass) => {
    const waiting = new Map<string, (texture: Texture) => void>();
    const textures = new FinishTextures(
      device,
      (url) => new Promise((resolve) => waiting.set(url, resolve)),
      (path) => `/assets/${path}`,
      1000,
    );
    const arrive = async (path: string) => {
      waiting.get(`/assets/${path}`)?.(new Texture());
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    };
    return { textures, arrive, materials: new FinishMaterials(textures) };
  };

  it('a phone draws a set’s measured mean, then spreads it by the colour map once that arrives', async () => {
    const { materials, textures, arrive } = make('phone');
    const fit = measured('tile-oak-look');
    const material = materials.material('tile.oak-look');
    expect(material.roughness).toBeCloseTo(finish('tile.oak-look').roughness * fit.mean, 12);
    expect(material.defines).toEqual({ STANDARD: '' });
    expect(uniformsOf(material).surfaceRoughness.value.toArray()).toEqual([1, 0, 1]);
    textures.request('tile.oak-look');
    await arrive('tile-oak-look/color-512.webp');
    expect(uniformsOf(material).surfaceRoughness.value.x).toBeCloseTo(fit.base / fit.mean, 12);
  });

  it('a phone spreads nothing for a set without a roughness map, and a desktop draws its roughness map', async () => {
    const phone = make('phone');
    const brick = phone.materials.material('brick.red');
    phone.textures.request('brick.red');
    await phone.arrive('brick-red/color-512.webp');
    expect(brick.roughness).toBe(finish('brick.red').roughness);
    expect(uniformsOf(brick).surfaceRoughness.value.toArray()).toEqual([1, 0, 1]);
    const paint = phone.materials.material('paint.plain');
    expect(uniformsOf(paint).surfaceRoughness.value.toArray()).toEqual([1, 0, 1]);
    const desktop = make('desktop');
    const oak = desktop.materials.material('tile.oak-look');
    desktop.textures.request('tile.oak-look');
    const placeholder = oak.map;
    await desktop.arrive('tile-oak-look/color-1024.webp');
    expect(oak.map).not.toBe(placeholder);
    expect(oak.roughness).toBe(finish('tile.oak-look').roughness);
    expect(uniformsOf(oak).surfaceRoughness.value.toArray()).toEqual([1, 0, 1]);
  });

  it('varies the floors and walls of a desktop, not of a phone, and switches every material at once', () => {
    const { materials } = make('desktop');
    const floor = materials.material('tile.oak-look');
    const part = materials.material('plastic.matt');
    const paint = materials.material('paint.plain');
    expect(uniformsOf(floor).surfaceNoiseAmplitude.value).toBe(SURFACE_NOISE.amplitude);
    expect(uniformsOf(paint).surfaceNoiseAmplitude.value).toBe(SURFACE_NOISE.amplitude);
    expect(uniformsOf(part).surfaceNoiseAmplitude.value).toBe(0);
    const versions = [floor, part, paint].map((material) => material.version);
    expect(materials.setSurfaceNoise(true)).toBe(false);
    expect(materials.setSurfaceNoise(false)).toBe(true);
    expect(materials.setSurfaceNoise(false)).toBe(false);
    for (const material of [floor, part, paint])
      expect(uniformsOf(material).surfaceNoiseAmplitude.value, material.name).toBe(0);
    expect([floor, part, paint].map((material) => material.version)).toEqual(versions);
    const phone = make('phone').materials.material('tile.oak-look');
    expect(uniformsOf(phone).surfaceNoiseAmplitude.value).toBe(0);
  });

  it('turns the noise off for the measure page’s what-if while the setting stays on', () => {
    const { materials } = make('desktop');
    const floor = materials.material('tile.oak-look');
    surfaceSwitches.noise = false;
    expect(materials.setSurfaceNoise(true)).toBe(true);
    expect(uniformsOf(floor).surfaceNoiseAmplitude.value).toBe(0);
    surfaceSwitches.noise = true;
    expect(materials.setSurfaceNoise(true)).toBe(true);
    expect(uniformsOf(floor).surfaceNoiseAmplitude.value).toBe(SURFACE_NOISE.amplitude);
  });
});
