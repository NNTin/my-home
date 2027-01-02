import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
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
  ShaderChunk,
  ShaderLib,
  Texture,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { backlightUniforms, SURFACE_BACKLIGHT } from './backlightSurface';
import { FinishMaterials } from './materials';
import { INTERIOR_SLOTS } from '../graphics/roomBounds';
import { bakeUniforms, roomCubeUniforms } from './bakedSurface';
import {
  bakeLampLight,
  fitSurfaceRoughness,
  interiorUniforms,
  noiseAmplitude,
  noiseSurface,
  noiseTint,
  patchSurface,
  PROBE_SATURATION,
  probeUniforms,
  reflectionUniforms,
  shadeSurface,
  shareSurface,
  surfaceOf,
  surfaceSwitches,
  surfaceUniforms,
  type SurfaceUniforms,
} from './surface';
import { FinishTextures } from './textures';
import { SURFACE_NOISE, surfaceNoiseData, surfaceNoiseTexture } from './surfaceNoise';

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

const threeBuild = readFileSync(
  join(dirname(createRequire(import.meta.url).resolve('three')), 'three.module.js'),
  'utf8',
);

const withIncludes = (source: string): string =>
  source.replace(/^[ \t]*#include +<(\w+)>/gm, (_, name: string) => {
    const chunk: unknown = Reflect.get(ShaderChunk, name);
    if (typeof chunk !== 'string') throw new Error(`three has the chunk ${name}`);
    return withIncludes(chunk);
  });

const COMPARE: Record<string, (left: number, right: number) => boolean> = {
  '<': (left, right) => left < right,
  '>': (left, right) => left > right,
  '<=': (left, right) => left <= right,
  '>=': (left, right) => left >= right,
  '==': (left, right) => left === right,
  '!=': (left, right) => left !== right,
};

const holds = (expression: string, defines: Map<string, string>): boolean => {
  const tokens = expression.match(/&&|\|\||[<>=!]=|[()!<>]|\w+/g) ?? [];
  let at = 0;
  const next = () => tokens[at++] ?? '';
  const named = () => {
    const open = tokens[at] === '(';
    if (open) next();
    const name = next();
    if (open) next();
    return defines.has(name) ? 1 : 0;
  };
  const primary = (): number => {
    const token = next();
    if (token === '!') return primary() ? 0 : 1;
    if (token === 'defined') return named();
    if (token !== '(') return Number(defines.get(token) ?? token) || 0;
    const inner = either();
    next();
    return inner;
  };
  const compared = () => {
    const left = primary();
    const compare = COMPARE[tokens[at] ?? ''];
    if (!compare) return left;
    next();
    return compare(left, primary()) ? 1 : 0;
  };
  const both = () => {
    let value = compared();
    while (tokens[at] === '&&') {
      next();
      value = compared() && value;
    }
    return value;
  };
  function either(): number {
    let value = both();
    while (tokens[at] === '||') {
      next();
      value = both() || value;
    }
    return value;
  }
  return either() !== 0;
};

interface Branch {
  on: boolean;
  taken: boolean;
  outer: boolean;
}

interface Preprocessing {
  defines: Map<string, string>;
  branches: Branch[];
  active: boolean;
}

type Directive = (state: Preprocessing, rest: string) => void;

const opening =
  (condition: (defines: Map<string, string>, rest: string) => boolean): Directive =>
  (state, rest) => {
    const on = state.active && condition(state.defines, rest);
    state.branches.push({ on, taken: on, outer: state.active });
  };

const alternative =
  (condition: (defines: Map<string, string>, rest: string) => boolean): Directive =>
  (state, rest) => {
    const branch = state.branches.at(-1);
    if (!branch) throw new Error('an alternative follows an #if');
    branch.on = branch.outer && !branch.taken && condition(state.defines, rest);
    branch.taken ||= branch.on;
  };

const defining =
  (change: (defines: Map<string, string>, name: string, value: string) => void): Directive =>
  (state, rest) => {
    const [name = '', value = ''] = rest.split(/\s+(.*)/);
    if (state.active) change(state.defines, name, value);
  };

const DIRECTIVES: Record<string, Directive> = {
  if: opening((defines, rest) => holds(rest, defines)),
  ifdef: opening((defines, rest) => defines.has(rest)),
  ifndef: opening((defines, rest) => !defines.has(rest)),
  elif: alternative((defines, rest) => holds(rest, defines)),
  else: alternative(() => true),
  endif: (state) => void state.branches.pop(),
  define: defining((defines, name, value) => defines.set(name, value)),
  undef: defining((defines, name) => defines.delete(name)),
};

const preprocessed = (source: string, defined: Iterable<string>): string => {
  const state: Preprocessing = {
    defines: new Map([...defined].map((name) => [name, ''])),
    branches: [],
    active: true,
  };
  const kept: string[] = [];
  for (const line of withIncludes(source).split('\n')) {
    const [, name = '', rest = ''] = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line) ?? [];
    const directive = DIRECTIVES[name];
    if (directive) directive(state, rest);
    else if (state.active) kept.push(line);
    state.active = state.branches.at(-1)?.on ?? true;
  }
  return kept.join('\n');
};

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

  it('scales the diffuse light inside the first room box that holds the fragment, before the room probe, and nowhere outside', () => {
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    patchSurface(shader, uniformsOf(shaded(true)));
    const source = shader.fragmentShader;
    expect(source).toContain(`uniform vec4 interiorScale[ ${INTERIOR_SLOTS / 4} ];`);
    expect(source).toContain('if ( i >= interiorRooms ) break;');
    expect(source.split('interiorRoomAt()')).toHaveLength(3);
    const scaled = source
      .split('\n')
      .filter((line) => line.includes('iblIrradiance *= interiorScale'));
    expect(scaled).toEqual([
      'if ( interiorRoom >= 0 ) iblIrradiance *= interiorScale[ interiorRoom / 4 ][ interiorRoom % 4 ];',
    ]);
    expect(source.indexOf('int interiorRoom = interiorRoomAt();')).toBeLessThan(
      source.indexOf('iblIrradiance *= interiorScale'),
    );
    expect(source.indexOf('iblIrradiance *= interiorScale')).toBeLessThan(
      source.indexOf('vec3 probeLight'),
    );
    expect(interiorUniforms.interiorRooms.value).toBe(0);
    expect(interiorUniforms.interiorScale.value).toHaveLength(INTERIOR_SLOTS / 4);
  });

  it('replaces the studio’s diffuse light with the room’s at the probe’s weight, its intensity scaling only the room’s, its colour kept at 0.7 of its saturation', () => {
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    patchSurface(shader, uniformsOf(shaded(true)));
    const lines = shader.fragmentShader.split('\n');
    const probed = lines.filter((line) => line.includes('iblIrradiance') && line.includes('probe'));
    expect(PROBE_SATURATION).toBe(0.7);
    expect(probed).toEqual(
      ['x', 'y'].map(
        (weight) =>
          `iblIrradiance = mix( iblIrradiance, mix( vec3( dot( probeLight, vec3( 0.2126729, 0.7151522, 0.072175 ) ) ), probeLight, 0.7 ) * probeIntensity, probeWeight.${weight} );`,
      ),
    );
    expect(lines.filter((line) => line.startsWith('vec3 probeLight'))).toEqual(
      ['x', 'y'].map(
        () => 'vec3 probeLight = max( probeIrradianceAt( probeNormal, probeSh ), vec3( 0.0 ) );',
      ),
    );
    expect(shader.fragmentShader).not.toMatch(/iblIrradiance\s*\+=[^;]*probe/);
  });

  it('adds its uniforms, and its code once after the chunk it follows', () => {
    const uniforms = uniformsOf(shaded(true, SURFACE_NOISE.amplitude, SURFACE_NOISE.tint));
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    patchSurface(shader, uniforms);
    const shared = {
      ...reflectionUniforms,
      ...probeUniforms,
      ...interiorUniforms,
      ...backlightUniforms,
      ...bakeUniforms,
      ...roomCubeUniforms,
    };
    expect(shader.uniforms).toEqual({ ...uniforms, ...shared });
    for (const [name, uniform] of Object.entries(shared))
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
    after(shader.fragmentShader, 'common', 'uniform float surfaceVertexTint;');
    after(
      shader.fragmentShader,
      'color_fragment',
      'diffuseColor.rgb = mix( surfaceUntinted, diffuseColor.rgb, surfaceVertexTint );',
    );
    expect(shader.fragmentShader.indexOf('vec3 surfaceUntinted = diffuseColor.rgb;')).toBeLessThan(
      shader.fragmentShader.indexOf(include('color_fragment')),
    );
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
    after(shader.fragmentShader, 'common', 'uniform sampler2D probeSh0;');
    after(
      shader.fragmentShader,
      'lights_fragment_maps',
      'texelFetch( probeSh1, ivec2( i, 0 ), 0 )',
    );
    expect(shader.fragmentShader.indexOf('iblIrradiance = mix( iblIrradiance,')).toBeLessThan(
      shader.fragmentShader.indexOf('radiance = mix( radiance,'),
    );
    expect(shader.fragmentShader).toContain(
      `dot( sampledDiffuseColor.rgb, vec3( ${LUMINANCE_WEIGHTS.join(', ')} ) )`,
    );
  });

  it('adds the daylight a backlit surface lets through to its diffuse light, after the room’s, and only under its define', () => {
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    patchSurface(shader, uniformsOf(shaded(true)));
    const material = Object.keys(new MeshStandardMaterial().defines ?? {});
    const backlit = preprocessed(shader.fragmentShader, [...material, SURFACE_BACKLIGHT]);
    const added = 'irradiance += vBacklight * surfaceDaylight;';
    expect(backlit.split(added)).toHaveLength(2);
    expect(backlit).toContain('uniform vec3 surfaceDaylight;');
    expect(backlit.indexOf(added)).toBeGreaterThan(
      backlit.indexOf('irradiance += iblIrradiance - iblIrradianceOfMaps;'),
    );
    expect(backlit.indexOf(added)).toBeLessThan(backlit.indexOf('RE_IndirectDiffuse( irradiance,'));
    const vertex = preprocessed(shader.vertexShader, [...material, SURFACE_BACKLIGHT]);
    expect(vertex).toContain('attribute float backlight;');
    expect(vertex.indexOf('vBacklight = backlight;')).toBeGreaterThan(
      vertex.indexOf('vReflectionWorld = surfaceAt.xyz;'),
    );
    expect(preprocessed(shader.fragmentShader, material)).not.toContain('vBacklight');
    expect(preprocessed(shader.vertexShader, material)).not.toContain('backlight');
  });

  it('keeps the room reflection and the room probe under the defines three gives a material lit by a PMREM cube', () => {
    const pmrem = /envMapTypeDefine = parameters\.envMapPMREM === true \? '(\w+)' : '(\w+)'/.exec(
      threeBuild,
    );
    const [, pmremType = '', cubeType = ''] = pmrem ?? [];
    expect(pmremType).toBe('ENVMAP_TYPE_PMREM');
    for (const line of [
      "parameters.envMap ? '#define USE_ENVMAP' : ''",
      "parameters.envMap ? '#define ' + envMapTypeDefine : ''",
      "parameters.envMapPMREM ? '#define ENVMAP_MAX_LOD ' + parameters.envMapMaxLod + '.0' : ''",
      'HAS_PMREM = HAS_ENVMAP && envMap.isPMREMTexture === true',
      'envMapMaxLod: HAS_PMREM ? envMapMipmaps.length - 1 : null',
    ])
      expect(threeBuild, line).toContain(line);
    const shader = {
      uniforms: {},
      vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
    };
    patchSurface(shader, uniformsOf(shaded(true)));
    const material = Object.keys(new MeshStandardMaterial().defines ?? {});
    const compiled = (type: string) =>
      preprocessed(shader.fragmentShader, [...material, 'USE_ENVMAP', type]);
    const reflection = [
      'uniform samplerCube reflectionMap;',
      'textureLod( reflectionMap,',
      'radiance = mix( radiance, reflected * reflectionIntensity, reflectionWeight );',
      'uniform sampler2D probeSh0;',
      'texelFetch( probeSh0, ivec2( i, 0 ), 0 )',
      'texelFetch( probeSh1, ivec2( i, 0 ), 0 )',
    ];
    const lit = compiled(pmremType);
    expect(lit).toContain('radiance += iblRadiance;');
    expect(lit.indexOf(reflection[2] ?? '')).toBeGreaterThan(
      lit.indexOf('radiance += iblRadiance;'),
    );
    const joined = 'irradiance += iblIrradiance - iblIrradianceOfMaps;';
    expect(lit.indexOf(reflection[4] ?? '')).toBeGreaterThan(
      lit.indexOf('irradiance += getIBLIrradiance( geometryNormal );'),
    );
    expect(lit.indexOf(joined)).toBeGreaterThan(lit.indexOf(reflection[4] ?? ''));
    expect(lit.indexOf(joined)).toBeLessThan(lit.indexOf('RE_IndirectDiffuse( irradiance,'));
    for (const code of reflection) expect(lit, code).toContain(code);
    const cube = compiled(cubeType);
    for (const code of reflection) expect(cube, code).not.toContain(code);
    expect(preprocessed(shader.fragmentShader, material)).not.toContain(reflection[2]);
  });

  it('compiles the baked lamps only into their own program, and relinks every patched material when they switch', () => {
    const material = shaded(true);
    const key = material.customProgramCacheKey();
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    Reflect.apply(material.onBeforeCompile, material, [shader]);
    expect(shader.fragmentShader).not.toContain('#define BAKED_LAMPS');
    expect(shader.fragmentShader).toContain(
      '#if defined( BAKED_LAMPS ) && defined( RE_IndirectDiffuse )',
    );
    const version = material.version;
    try {
      expect(bakeLampLight(true)).toBe(true);
      expect(bakeLampLight(true)).toBe(false);
      expect(material.version).toBe(version + 1);
      expect(material.customProgramCacheKey()).not.toBe(key);
      const baked = { uniforms: {}, vertexShader, fragmentShader };
      patchSurface(baked, uniformsOf(material));
      expect(baked.fragmentShader.indexOf('#define BAKED_LAMPS')).toBeLessThan(
        baked.fragmentShader.indexOf('uniform highp sampler3D bakeVolume;'),
      );
      expect(baked.fragmentShader.indexOf('irradiance += max( bakeLight')).toBeLessThan(
        baked.fragmentShader.indexOf('iblIrradiance *= interiorScale'),
      );
    } finally {
      bakeLampLight(false);
    }
    expect(material.customProgramCacheKey()).toBe(key);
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

  it('compiles a backlit material, on a phone as on a desktop, with the backlight and no other', () => {
    for (const device of ['phone', 'desktop'] as const) {
      const { materials } = make(device);
      const lit = materials.material('fabric.weave', { doubleSided: true, backlit: true });
      const plain = materials.material('fabric.weave', { doubleSided: true });
      expect(lit.defines?.[SURFACE_BACKLIGHT], device).toBe('');
      expect(plain.defines?.[SURFACE_BACKLIGHT], device).toBeUndefined();
      expect(lit).not.toBe(plain);
    }
  });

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
