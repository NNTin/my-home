import {
  LUMINANCE_WEIGHTS,
  randomFrom,
  type Finish,
  type FinishSurface,
  type MeasuredRoughness,
} from '@my-home/shared';
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  UnsignedByteType,
  Vector3,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';

export const SURFACE_NOISE = {
  size: 256,
  metres: 4,
  amplitude: 0.08,
  cells: [4, 8, 16, 32],
} as const;

export const surfaceSwitches = { noise: true };

const LARGE_SURFACES: ReadonlySet<FinishSurface> = new Set(['floor', 'wall']);

export const noiseAmplitude = (finish: Finish | undefined): number =>
  finish?.surfaces.some((surface) => LARGE_SURFACES.has(surface)) ? SURFACE_NOISE.amplitude : 0;

const smooth = (t: number) => t * t * (3 - 2 * t);

function octave(size: number, cells: number, random: () => number): Float32Array {
  const lattice = Float32Array.from({ length: cells * cells }, () => random());
  const at = (x: number, y: number) => lattice[(y % cells) * cells + (x % cells)] ?? 0;
  const step = size / cells;
  const layer = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const row = Math.floor(y / step);
    const down = smooth(y / step - row);
    for (let x = 0; x < size; x += 1) {
      const column = Math.floor(x / step);
      const across = smooth(x / step - column);
      const top = at(column, row) + (at(column + 1, row) - at(column, row)) * across;
      const bottom = at(column, row + 1) + (at(column + 1, row + 1) - at(column, row + 1)) * across;
      layer[y * size + x] = top + (bottom - top) * down;
    }
  }
  return layer;
}

export function surfaceNoiseData(size: number = SURFACE_NOISE.size): Uint8Array {
  const random = randomFrom('surface-noise');
  const sum = new Float32Array(size * size);
  SURFACE_NOISE.cells.forEach((cells, i) => {
    const layer = octave(size, cells, random);
    for (let p = 0; p < sum.length; p += 1) sum[p] = (sum[p] ?? 0) + (layer[p] ?? 0) / 2 ** i;
  });
  const mean = sum.reduce((total, value) => total + value, 0) / sum.length;
  const most = sum.reduce((top, value) => Math.max(top, Math.abs(value - mean)), 0) || 1;
  return Uint8Array.from(sum, (value) => Math.round(127.5 + (127.5 * (value - mean)) / most));
}

let noise: DataTexture | undefined;

export function surfaceNoiseTexture(): DataTexture {
  if (noise) return noise;
  const { size } = SURFACE_NOISE;
  const texture = new DataTexture(surfaceNoiseData(size), size, size, RedFormat, UnsignedByteType);
  texture.name = 'surface noise';
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;
  noise = texture;
  return texture;
}

const glsl = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

const LUMINANCE = `vec3( ${LUMINANCE_WEIGHTS.map(glsl).join(', ')} )`;

const VERTEX_PARS = `
#ifdef SURFACE_NOISE
varying vec2 vSurfaceNoiseUv;
#endif`;

const VERTEX = `
#ifdef SURFACE_NOISE
vec4 surfaceAt = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
surfaceAt = batchingMatrix * surfaceAt;
#endif
#ifdef USE_INSTANCING
surfaceAt = instanceMatrix * surfaceAt;
#endif
surfaceAt = modelMatrix * surfaceAt;
vec3 surfaceFacing = abs( transformDirectionByInverseViewMatrix( transformedNormal, viewMatrix ) );
vec2 surfacePlane = surfaceFacing.y >= max( surfaceFacing.x, surfaceFacing.z ) ? surfaceAt.xz : surfaceFacing.x >= surfaceFacing.z ? surfaceAt.zy : surfaceAt.xy;
vSurfaceNoiseUv = surfacePlane / ${glsl(SURFACE_NOISE.metres)};
#endif`;

const FRAGMENT_PARS = `
#ifdef SURFACE_ROUGHNESS_FROM_COLOR
uniform vec3 surfaceRoughness;
#endif
#ifdef SURFACE_NOISE
uniform sampler2D surfaceNoise;
uniform float surfaceNoiseAmplitude;
varying vec2 vSurfaceNoiseUv;
#endif`;

const FRAGMENT = `
#if defined( SURFACE_ROUGHNESS_FROM_COLOR ) && defined( USE_MAP )
roughnessFactor *= clamp( surfaceRoughness.x + surfaceRoughness.y * dot( sampledDiffuseColor.rgb, ${LUMINANCE} ), 0.0, surfaceRoughness.z );
#endif
#ifdef SURFACE_NOISE
if ( surfaceNoiseAmplitude > 0.0 ) roughnessFactor = clamp( roughnessFactor + surfaceNoiseAmplitude * ( 2.0 * texture2D( surfaceNoise, vSurfaceNoiseUv ).r - 1.0 ), 0.0, 1.0 );
#endif`;

export interface SurfaceUniforms {
  surfaceRoughness: { value: Vector3 };
  surfaceNoise: { value: DataTexture | null };
  surfaceNoiseAmplitude: { value: number };
}

type Shader = Pick<
  WebGLProgramParametersWithUniforms,
  'uniforms' | 'vertexShader' | 'fragmentShader'
>;

const after = (source: string, chunk: string, code: string) => {
  const include = `#include <${chunk}>`;
  return source.replace(include, () => `${include}\n${code}`);
};

export function patchSurface(shader: Shader, uniforms: SurfaceUniforms): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = after(
    after(shader.vertexShader, 'common', VERTEX_PARS),
    'worldpos_vertex',
    VERTEX,
  );
  shader.fragmentShader = after(
    after(shader.fragmentShader, 'common', FRAGMENT_PARS),
    'roughnessmap_fragment',
    FRAGMENT,
  );
}

const shaded = new WeakMap<Material, SurfaceUniforms>();

export const surfaceUniforms = (material: Material): SurfaceUniforms | undefined =>
  shaded.get(material);

function define(material: Material, name: string, on: boolean) {
  const others = Object.entries(material.defines ?? {}).filter(([key]) => key !== name);
  material.defines = Object.fromEntries(on ? [...others, [name, '']] : others);
}

export interface Surface {
  fromColor: boolean;
  noise: boolean;
  amplitude: number;
}

export function shadeSurface(material: Material, surface: Surface): void {
  const uniforms: SurfaceUniforms = {
    surfaceRoughness: { value: new Vector3(1, 0, 1) },
    surfaceNoise: { value: null },
    surfaceNoiseAmplitude: { value: surface.amplitude },
  };
  shaded.set(material, uniforms);
  material.onBeforeCompile = (shader) => patchSurface(shader, uniforms);
  material.customProgramCacheKey = () => 'surface';
  define(material, 'SURFACE_ROUGHNESS_FROM_COLOR', surface.fromColor);
  noiseSurface(material, surface.noise);
}

const sameDefines = (a: Material['defines'], b: Material['defines']) => {
  const keys = Object.keys(a ?? {});
  return keys.length === Object.keys(b ?? {}).length && keys.every((key) => a?.[key] === b?.[key]);
};

export function shareSurface(from: Material, to: Material): void {
  const uniforms = shaded.get(from);
  if (!uniforms) return;
  if (to.onBeforeCompile === from.onBeforeCompile && sameDefines(to.defines, from.defines)) return;
  shaded.set(to, uniforms);
  to.onBeforeCompile = from.onBeforeCompile;
  to.customProgramCacheKey = from.customProgramCacheKey;
  to.defines = { ...from.defines };
  to.needsUpdate = true;
}

export function noiseSurface(material: Material, on: boolean): void {
  const uniforms = shaded.get(material);
  if (!uniforms) return;
  define(material, 'SURFACE_NOISE', on);
  uniforms.surfaceNoise.value = on ? surfaceNoiseTexture() : null;
  material.needsUpdate = true;
}

export function fitSurfaceRoughness(material: Material, fit?: MeasuredRoughness): void {
  const value = shaded.get(material)?.surfaceRoughness.value;
  if (!value) return;
  if (fit) value.set(fit.base / fit.mean, fit.perLuminance / fit.mean, 1 / fit.mean);
  else value.set(1, 0, 1);
}
