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
  MeshStandardMaterial,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  Material,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { INTERIOR_SLOTS, patchRoomBounds } from '../graphics/roomBounds';
import * as backlight from './backlightSurface';
import {
  BAKED,
  BAKED_REFLECTION,
  BAKED_DEFINE,
  BAKED_PARS,
  bakedLampsOn,
  bakeUniforms,
  roomCubeUniforms,
  setBakedLamps,
} from './bakedSurface';

export const SURFACE_NOISE = {
  size: 256,
  metres: 4,
  amplitude: 0.08,
  tint: 0.12,
  cells: [4, 8, 16, 32],
} as const;

export const surfaceSwitches = { noise: true };

const LARGE_SURFACES: ReadonlySet<FinishSurface> = new Set(['floor', 'wall', 'ground']);

export const noiseAmplitude = (finish: Finish | undefined): number =>
  finish?.surfaces.some((surface) => LARGE_SURFACES.has(surface)) ? SURFACE_NOISE.amplitude : 0;

export const noiseTint = (finish: Finish | undefined): number =>
  finish?.surfaces[0] === 'ground' ? SURFACE_NOISE.tint : 0;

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
varying vec2 vSurfaceNoiseUv;
varying vec3 vReflectionWorld;
${backlight.BACKLIGHT_VERTEX_PARS}`;

const VERTEX = `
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
vReflectionWorld = surfaceAt.xyz;
${backlight.BACKLIGHT_VERTEX}`;

export const REFLECTION_EDGE = 0.05;
export const PROBE_SATURATION = 0.7;

const inBox = (min: string, max: string) =>
  `all( greaterThan( vReflectionWorld, ${min} - ${glsl(REFLECTION_EDGE)} ) ) && all( lessThan( vReflectionWorld, ${max} + ${glsl(REFLECTION_EDGE)} ) )`;

const FRAGMENT_PARS = `
${backlight.BACKLIGHT_FRAGMENT_PARS}
uniform vec3 surfaceRoughness;
uniform sampler2D surfaceNoise;
uniform float surfaceNoiseAmplitude;
uniform float surfaceNoiseTint;
uniform float surfaceVertexTint;
varying vec2 vSurfaceNoiseUv;
varying vec3 vReflectionWorld;
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
vec3 probeIrradianceAt( in vec3 normal, in vec3 sh[ 9 ] ) {
float x = normal.x, y = normal.y, z = normal.z;
vec3 result = sh[ 0 ] * 0.886227;
result += sh[ 1 ] * 2.0 * 0.511664 * y;
result += sh[ 2 ] * 2.0 * 0.511664 * z;
result += sh[ 3 ] * 2.0 * 0.511664 * x;
result += sh[ 4 ] * 2.0 * 0.429043 * x * y;
result += sh[ 5 ] * 2.0 * 0.429043 * y * z;
result += sh[ 6 ] * ( 0.743125 * z * z - 0.247708 );
result += sh[ 7 ] * 2.0 * 0.429043 * x * z;
result += sh[ 8 ] * 0.429043 * ( x * x - y * y );
return result;
}
uniform samplerCube reflectionMap;
uniform float reflectionWeight;
uniform float reflectionIntensity;
uniform float reflectionMaxLod;
uniform float reflectionBox;
uniform vec3 reflectionMin;
uniform vec3 reflectionMax;
uniform vec3 reflectionAt;
#ifndef BAKED_LAMPS
uniform sampler2D probeSh0;
uniform sampler2D probeSh1;
#endif
uniform vec3 probeMin[ 2 ];
uniform vec3 probeMax[ 2 ];
uniform vec2 probeWeight;
uniform float probeIntensity;
uniform vec4 interiorScale[ ${INTERIOR_SLOTS / 4} ];
#endif
uniform vec3 interiorMin[ ${INTERIOR_SLOTS} ];
uniform vec3 interiorMax[ ${INTERIOR_SLOTS} ];
uniform int interiorRooms;
int interiorRoomAt() {
for ( int i = 0; i < ${INTERIOR_SLOTS}; i ++ ) {
if ( i >= interiorRooms ) break;
if ( ${inBox('interiorMin[ i ]', 'interiorMax[ i ]')} ) return i;
}
return -1;
}`;

const probeSlot = (slot: 0 | 1, weight: 'x' | 'y') => `
probeWeight.${weight} > 0.0 && ${inBox(`probeMin[ ${slot} ]`, `probeMax[ ${slot} ]`)} ) {
for ( int i = 0; i < 9; i ++ ) probeSh[ i ] = texelFetch( probeSh${slot}, ivec2( i, 0 ), 0 ).rgb;
vec3 probeLight = max( probeIrradianceAt( probeNormal, probeSh ), vec3( 0.0 ) );
iblIrradiance = mix( iblIrradiance, mix( vec3( dot( probeLight, ${LUMINANCE} ) ), probeLight, ${glsl(PROBE_SATURATION)} ) * probeIntensity, probeWeight.${weight} );
}`;

const BEFORE_MAPS = `
#if defined( RE_IndirectDiffuse )
vec3 irradianceBeforeMaps = irradiance;
#endif`;

const IBL_SPLIT = `
#if defined( RE_IndirectDiffuse )
vec3 iblIrradiance = irradiance - irradianceBeforeMaps;
vec3 iblIrradianceOfMaps = iblIrradiance;
#endif`;

const IBL_JOIN = `
#if defined( RE_IndirectDiffuse )
irradiance += iblIrradiance - iblIrradianceOfMaps;
#endif`;

const ROOM = `
#if defined( RE_IndirectDiffuse )
int interiorRoom = interiorRoomAt();
#endif`;

const INTERIOR = `
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
if ( interiorRoom >= 0 ) iblIrradiance *= interiorScale[ interiorRoom / 4 ][ interiorRoom % 4 ];
#endif`;

const PROBE = `
#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM ) && !defined( BAKED_LAMPS )
if ( probeWeight.x + probeWeight.y > 0.0 ) {
vec3 probeNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
vec3 probeSh[ 9 ];
if (${probeSlot(0, 'x')} else if (${probeSlot(1, 'y')}
}
#endif`;

const REFLECTION = `
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && defined( ENVMAP_TYPE_PMREM ) && !defined( BAKED_LAMPS )
if ( reflectionWeight > 0.0 && ${inBox('reflectionMin', 'reflectionMax')} ) {
vec3 reflectionDir = normalize( mix( reflect( - geometryViewDir, geometryNormal ), geometryNormal, pow4( material.roughness ) ) );
reflectionDir = transformDirectionByInverseViewMatrix( reflectionDir, viewMatrix );
if ( reflectionBox > 0.0 ) {
vec3 reflectionStep = reflectionDir + vec3( equal( reflectionDir, vec3( 0.0 ) ) ) * 1e-5;
vec3 reflectionWall = ( mix( reflectionMin, reflectionMax, step( 0.0, reflectionStep ) ) - vReflectionWorld ) / reflectionStep;
float reflectionReach = max( min( min( reflectionWall.x, reflectionWall.y ), reflectionWall.z ), 0.0 );
reflectionDir = vReflectionWorld + reflectionDir * reflectionReach - reflectionAt;
}
float reflectionRough = clamp( material.roughness, 0.0, 1.0 );
vec3 reflected = textureLod( reflectionMap, reflectionDir, reflectionMaxLod * reflectionRough * ( 2.0 - reflectionRough ) ).rgb;
radiance = mix( radiance, reflected * reflectionIntensity, reflectionWeight );
}
#endif`;

export interface ReflectionUniforms {
  reflectionMap: { value: Texture | null };
  reflectionWeight: { value: number };
  reflectionIntensity: { value: number };
  reflectionMaxLod: { value: number };
  reflectionBox: { value: number };
  reflectionMin: { value: Vector3 };
  reflectionMax: { value: Vector3 };
  reflectionAt: { value: Vector3 };
}

export const reflectionUniforms: ReflectionUniforms = {
  reflectionMap: { value: null },
  reflectionWeight: { value: 0 },
  reflectionIntensity: { value: 1 },
  reflectionMaxLod: { value: 0 },
  reflectionBox: { value: 0 },
  reflectionMin: { value: new Vector3() },
  reflectionMax: { value: new Vector3() },
  reflectionAt: { value: new Vector3() },
};

export interface ProbeUniforms {
  probeSh0: { value: Texture | null };
  probeSh1: { value: Texture | null };
  probeMin: { value: Vector3[] };
  probeMax: { value: Vector3[] };
  probeWeight: { value: Vector2 };
  probeIntensity: { value: number };
  probeRevision: { value: number };
}

const vectors = (count: number) => Array.from({ length: count }, () => new Vector3());

export const probeUniforms: ProbeUniforms = {
  probeSh0: { value: null },
  probeSh1: { value: null },
  probeMin: { value: vectors(2) },
  probeMax: { value: vectors(2) },
  probeWeight: { value: new Vector2() },
  probeIntensity: { value: 1 },
  probeRevision: { value: 0 },
};

export interface InteriorUniforms {
  interiorMin: { value: Vector3[] };
  interiorMax: { value: Vector3[] };
  interiorScale: { value: Vector4[] };
  interiorRooms: { value: number };
}

export const interiorUniforms: InteriorUniforms = {
  interiorMin: { value: vectors(INTERIOR_SLOTS) },
  interiorMax: { value: vectors(INTERIOR_SLOTS) },
  interiorScale: {
    value: Array.from({ length: INTERIOR_SLOTS / 4 }, () => new Vector4(1, 1, 1, 1)),
  },
  interiorRooms: { value: 0 },
};

const FRAGMENT = `
#ifdef USE_MAP
roughnessFactor *= clamp( surfaceRoughness.x + surfaceRoughness.y * dot( sampledDiffuseColor.rgb, ${LUMINANCE} ), 0.0, surfaceRoughness.z );
#endif
if ( surfaceNoiseAmplitude > 0.0 || surfaceNoiseTint > 0.0 ) {
  float surfaceGrain = 2.0 * texture2D( surfaceNoise, vSurfaceNoiseUv ).r - 1.0;
  roughnessFactor = clamp( roughnessFactor + surfaceNoiseAmplitude * surfaceGrain, 0.0, 1.0 );
  diffuseColor.rgb *= 1.0 + surfaceNoiseTint * surfaceGrain;
}`;

const BEFORE_TINT = `
vec3 surfaceUntinted = diffuseColor.rgb;`;

const AFTER_TINT = `
diffuseColor.rgb = mix( surfaceUntinted, diffuseColor.rgb, surfaceVertexTint );`;

export interface SurfaceUniforms {
  surfaceRoughness: { value: Vector3 };
  surfaceNoise: { value: DataTexture | null };
  surfaceNoiseAmplitude: { value: number };
  surfaceNoiseTint: { value: number };
  surfaceVertexTint: { value: number };
}

type Shader = Pick<
  WebGLProgramParametersWithUniforms,
  'uniforms' | 'vertexShader' | 'fragmentShader'
>;

const after = (source: string, chunk: string, code: string) => {
  const include = `#include <${chunk}>`;
  return source.replace(include, () => `${include}\n${code}`);
};

const before = (source: string, chunk: string, code: string) => {
  const include = `#include <${chunk}>`;
  return source.replace(include, () => `${code}\n${include}`);
};

export function patchSurface(shader: Shader, uniforms: SurfaceUniforms): void {
  Object.assign(shader.uniforms, uniforms, reflectionUniforms, probeUniforms, interiorUniforms);
  Object.assign(shader.uniforms, backlight.backlightUniforms, bakeUniforms, roomCubeUniforms);
  const pars = `${bakedLampsOn() ? BAKED_DEFINE : ''}\n${FRAGMENT_PARS}\n${BAKED_PARS}`;
  shader.vertexShader = after(
    after(shader.vertexShader, 'common', VERTEX_PARS),
    'worldpos_vertex',
    VERTEX,
  );
  const tinted = after(
    before(after(shader.fragmentShader, 'common', pars), 'color_fragment', BEFORE_TINT),
    'color_fragment',
    AFTER_TINT,
  );
  shader.fragmentShader = after(
    before(after(tinted, 'roughnessmap_fragment', FRAGMENT), 'lights_fragment_maps', BEFORE_MAPS),
    'lights_fragment_maps',
    `${IBL_SPLIT}\n${ROOM}\n${BAKED}\n${INTERIOR}\n${PROBE}\n${IBL_JOIN}\n${backlight.BACKLIGHT}\n${REFLECTION}\n${BAKED_REFLECTION}`,
  );
}

const flat = (): SurfaceUniforms => ({
  surfaceRoughness: { value: new Vector3(1, 0, 1) },
  surfaceNoise: { value: null },
  surfaceNoiseAmplitude: { value: 0 },
  surfaceNoiseTint: { value: 0 },
  surfaceVertexTint: { value: 1 },
});

const shaded = new WeakMap<Material, SurfaceUniforms>();
const amplitudes = new WeakMap<Material, number>();
const tints = new WeakMap<Material, number>();

export const surfaceUniforms = (material: Material): SurfaceUniforms | undefined =>
  shaded.get(material);

export const surfaceOf = (material: Material): SurfaceUniforms => shaded.get(material) ?? flat();

const patched = new WeakSet<Material>();
const relinked = new Set<WeakRef<Material>>();

MeshStandardMaterial.prototype.onBeforeCompile = function (this: Material, shader) {
  patchSurface(shader, surfaceOf(this));
  patchRoomBounds(shader);
  if (patched.has(this)) return;
  patched.add(this);
  relinked.add(new WeakRef(this));
};

export function bakeLampLight(on: boolean): boolean {
  if (!setBakedLamps(on)) return false;
  for (const ref of relinked) {
    const material = ref.deref();
    if (material) material.needsUpdate = true;
    else relinked.delete(ref);
  }
  return true;
}

const programKey = Material.prototype.customProgramCacheKey;
MeshStandardMaterial.prototype.customProgramCacheKey = function (this: Material) {
  return `${programKey.call(this)}${bakedLampsOn() ? '|baked' : ''}`;
};

export interface Surface {
  noise: boolean;
  amplitude: number;
  tint: number;
}

export function shadeSurface(material: Material, surface: Surface): void {
  shaded.set(material, flat());
  amplitudes.set(material, surface.amplitude);
  tints.set(material, surface.tint);
  noiseSurface(material, surface.noise);
}

export function shareSurface(from: Material, to: Material): void {
  const uniforms = shaded.get(from);
  if (!uniforms) return;
  shaded.set(to, uniforms);
  amplitudes.set(to, amplitudes.get(from) ?? 0);
  tints.set(to, tints.get(from) ?? 0);
}

export function noiseSurface(material: Material, on: boolean): void {
  const uniforms = shaded.get(material);
  if (!uniforms) return;
  const amplitude = on ? (amplitudes.get(material) ?? 0) : 0;
  const tint = on ? (tints.get(material) ?? 0) : 0;
  uniforms.surfaceNoiseAmplitude.value = amplitude;
  uniforms.surfaceNoiseTint.value = tint;
  uniforms.surfaceNoise.value = amplitude > 0 || tint > 0 ? surfaceNoiseTexture() : null;
}

export const untinted = (material: Material): boolean =>
  shaded.get(material)?.surfaceVertexTint.value === 0;

export function untintSurface(material: Material): void {
  const uniforms = shaded.get(material);
  if (uniforms) uniforms.surfaceVertexTint.value = 0;
}

export function fitSurfaceRoughness(material: Material, fit?: MeasuredRoughness): void {
  const value = shaded.get(material)?.surfaceRoughness.value;
  if (!value) return;
  if (fit) value.set(fit.base / fit.mean, fit.perLuminance / fit.mean, 1 / fit.mean);
  else value.set(1, 0, 1);
}
