import { MeshStandardMaterial, ShaderChunk, ShaderLib } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { patchRoomBounds } from '../graphics/roomBounds';
import { setBakedLamps } from '../finishes/bakedSurface';
import { patchSurface, surfaceOf } from '../finishes/surface';
import { installContactChunks } from '../lighting/contactShadow';
import { type Glslang, glslang, resolvedIncludes } from '../test/glslang';

interface Lights {
  points: number;
  pointShadows: number;
  shadows: 'PCF' | 'BASIC' | 'none';
}

const PRECISION = [
  'float',
  'int',
  'sampler2D',
  'samplerCube',
  'sampler3D',
  'sampler2DArray',
  'sampler2DShadow',
  'samplerCubeShadow',
  'sampler2DArrayShadow',
].map((type) => `precision highp ${type};`);

const FRAGMENT_PREFIX = [
  '#define varying in',
  'layout(location = 0) out highp vec4 pc_fragColor;',
  '#define gl_FragColor pc_fragColor',
  '#define gl_FragDepthEXT gl_FragDepth',
  '#define texture2D texture',
  '#define textureCube texture',
  '#define texture2DProj textureProj',
  '#define texture2DLodEXT textureLod',
  '#define texture2DProjLodEXT textureProjLod',
  '#define textureCubeLodEXT textureLod',
  '#define texture2DGradEXT textureGrad',
  '#define texture2DProjGradEXT textureProjGrad',
  '#define textureCubeGradEXT textureGrad',
  ...PRECISION,
  '#define HIGH_PRECISION',
  '#define average threeAverage',
];

const unrolled = (source: string): string =>
  source.replace(
    /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g,
    (_, start: string, end: string, body: string) =>
      Array.from({ length: Number(end) - Number(start) }, (__, k) =>
        body
          .replace(/\[\s*i\s*\]/g, `[ ${Number(start) + k} ]`)
          .replace(/UNROLLED_LOOP_INDEX/g, String(Number(start) + k)),
      ).join(''),
  );

function lightNums(source: string, { points, pointShadows, shadows }: Lights): string {
  const sun = shadows === 'none' ? 0 : 1;
  const counts: [string, number][] = [
    ['NUM_SUN_LIGHTS', 0],
    ['NUM_DIR_LIGHTS', 1],
    ['NUM_SPOT_LIGHTS', 0],
    ['NUM_SPOT_LIGHT_MAPS', 0],
    ['NUM_SPOT_LIGHT_COORDS', 0],
    ['NUM_RECT_AREA_LIGHTS', 0],
    ['NUM_POINT_LIGHTS', points],
    ['NUM_HEMI_LIGHTS', 0],
    ['NUM_SUN_LIGHT_SHADOWS', 0],
    ['NUM_DIR_LIGHT_SHADOWS', sun],
    ['NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS', 0],
    ['NUM_SPOT_LIGHT_SHADOWS', 0],
    ['NUM_POINT_LIGHT_SHADOWS', shadows === 'none' ? 0 : pointShadows],
    ['NUM_LIGHT_PROBE_GRIDS', 0],
    ['NUM_CLIPPING_PLANES', 0],
    ['UNION_CLIPPING_PLANES', 0],
  ];
  return counts.reduce((text, [name, n]) => text.replaceAll(name, String(n)), source);
}

function fragment(
  patched: boolean,
  lights: Lights,
  defines: readonly string[],
  lambert = false,
): string {
  const lib = lambert ? ShaderLib.lambert : ShaderLib.physical;
  const shader = {
    uniforms: {},
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
  };
  if (patched) {
    patchSurface(shader, surfaceOf(new MeshStandardMaterial()));
    patchRoomBounds(shader);
  }
  const prefix = [
    ...FRAGMENT_PREFIX,
    ...defines.map((name) => `#define ${name}`),
    ...(lights.shadows === 'none'
      ? []
      : ['#define USE_SHADOWMAP', `#define SHADOWMAP_TYPE_${lights.shadows}`]),
    'uniform mat4 viewMatrix;',
    'uniform vec3 cameraPosition;',
    'uniform bool isOrthographic;',
    ShaderChunk.colorspace_pars_fragment,
    'vec4 linearToOutputTexel( vec4 value ) { return value; }',
    'float luminance( const in vec3 rgb ) { return dot( vec3( 0.2126, 0.7152, 0.0722 ), rgb ); }',
  ].join('\n');
  const body = unrolled(lightNums(resolvedIncludes(shader.fragmentShader), lights));
  return `#version 300 es\n${prefix}\n${body}`;
}

let validator: Glslang;
const compiles = (source: string, name: string): string =>
  validator.compiles(source, `${name}.frag`);

beforeAll(() => {
  validator = glslang();
  installContactChunks();
});

const PHONE: Lights = { points: 6, pointShadows: 0, shadows: 'PCF' };
const DESKTOP: Lights = { points: 12, pointShadows: 4, shadows: 'PCF' };
const LIGHTS: [string, Lights][] = [
  ['phone', PHONE],
  ['desktop', DESKTOP],
  ['contact', { points: 12, pointShadows: 4, shadows: 'BASIC' }],
  ['no lamps', { points: 0, pointShadows: 0, shadows: 'PCF' }],
  ['no shadows', { points: 6, pointShadows: 0, shadows: 'none' }],
];
const STANDARD = ['STANDARD'];
const ENVIRONMENT = [
  'STANDARD',
  'USE_ENVMAP',
  'ENVMAP_TYPE_PMREM',
  'ENVMAP_MODE_REFLECTION',
  'ENVMAP_BLENDING_NONE',
  'ENVMAP_MAX_LOD 8.0',
  'ENVMAP_SIZE 256.0',
];
const ACTOR = ['LAMBERT', 'USE_MAP', ...ENVIRONMENT.slice(1)];
const MATERIALS: [string, string[]][] = [
  ['standard', STANDARD],
  ['standard with a map', ['STANDARD', 'USE_MAP']],
  ['standard with the environment', ENVIRONMENT],
  ['physical', ['STANDARD', 'PHYSICAL']],
];

describe('the standard shader as three compiles it for WebGL 2, checked by glslang', () => {
  it('compiles unpatched, so the assembly is three’s', () => {
    expect(compiles(fragment(false, DESKTOP, STANDARD), 'three')).toBe('');
  });

  it.each(LIGHTS)('compiles with the surface and room-bound patches, %s', (name, lights) => {
    for (const [material, defines] of MATERIALS) {
      const source = fragment(true, lights, defines);
      expect(source).toContain('#define LAMP_ROOMS');
      expect(compiles(source, `${name}-${material}`), `${name}, ${material}`).toBe('');
    }
  });

  it('reports a broken shader, so a pass means the patch is valid', () => {
    const broken = fragment(true, PHONE, STANDARD).replace(
      'lampRoomShare( lampWorld,',
      'lampRoomShare( lampWorldTypo,',
    );
    expect(compiles(broken, 'broken')).toMatch(/undeclared identifier/);
  });

  it('compiles the room reflection with the environment, so its block is checked too', () => {
    const broken = fragment(true, PHONE, ENVIRONMENT).replace(
      'reflectionWeight > 0.0',
      'reflectionWeightTypo > 0.0',
    );
    expect(broken).toContain('reflectionWeightTypo');
    expect(compiles(broken, 'broken-reflection')).toMatch(/undeclared identifier/);
  });

  it('compiles the room probe with the environment, so its block is checked too', () => {
    const broken = fragment(true, PHONE, ENVIRONMENT).replace(
      'texelFetch( probeSh1, ivec2( i, 0 ), 0 )',
      'texelFetch( probeShTypo, ivec2( i, 0 ), 0 )',
    );
    expect(broken).toContain('probeShTypo');
    expect(compiles(broken, 'broken-probe')).toMatch(/undeclared identifier/);
  });

  it.each<[string, Lights]>([
    ['no lamps', { points: 0, pointShadows: 0, shadows: 'PCF' }],
    ['shadow lamps', { points: 4, pointShadows: 4, shadows: 'PCF' }],
  ])('compiles with the baked lamps, %s, and checks their block', (name, lights) => {
    setBakedLamps(true);
    try {
      for (const [material, defines] of MATERIALS) {
        const source = fragment(true, lights, defines);
        expect(source).toContain('#define BAKED_LAMPS');
        expect(compiles(source, `baked-${name}-${material}`), `${name}, ${material}`).toBe('');
      }
      const broken = fragment(true, lights, STANDARD).replace(
        'bakedAt( interiorRoom,',
        'bakedAtTypo( interiorRoom,',
      );
      expect(broken).toContain('bakedAtTypo');
      expect(compiles(broken, `broken-baked-${name}`)).toMatch(
        /no matching overloaded function|undeclared identifier/,
      );
      const rooms = fragment(true, lights, ENVIRONMENT);
      expect(compiles(rooms, `baked-rooms-${name}`)).toBe('');
      const unlinked = rooms.replace(
        'roomReflected( roomReflection1,',
        'roomReflectedTypo( roomReflection1,',
      );
      expect(unlinked).toContain('roomReflectedTypo');
      expect(compiles(unlinked, `broken-rooms-${name}`)).toMatch(
        /no matching overloaded function|undeclared identifier/,
      );
    } finally {
      setBakedLamps(false);
    }
  });

  it.each([false, true])(
    'compiles the actors’ Lambert with the patches, its map and the environment, baked %s',
    (baked) => {
      setBakedLamps(baked);
      try {
        for (const [name, lights] of LIGHTS) {
          const source = fragment(true, lights, ACTOR, true);
          expect(source).toContain('interiorRoomAt()');
          expect(compiles(source, `actor-${String(baked)}-${name}`), name).toBe('');
        }
        const broken = fragment(true, PHONE, ACTOR, true).replace(
          'iblIrradiance *= interiorScale',
          'iblIrradianceTypo *= interiorScale',
        );
        expect(broken).toContain('iblIrradianceTypo');
        expect(compiles(broken, `broken-actor-${String(baked)}`)).toMatch(/undeclared identifier/);
      } finally {
        setBakedLamps(false);
      }
    },
  );
});
