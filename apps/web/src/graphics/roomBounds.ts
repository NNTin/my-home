import { ShaderChunk, Vector3, type WebGLProgramParametersWithUniforms } from 'three';

export const ROOM_BOUNDS_FADE = 0.1;
export const ROOM_BOUNDS_MARGIN = 0.01;
export const ROOM_BOUNDS_SLOTS = 32;
export const INTERIOR_SLOTS = 32;
export const BAKE_CELL = 0.4;
export const MAP_TEXEL = 0.05;
export const MAP_REACH = 0.05;
const FAR = 1e6;

export interface RoomBounds {
  low: readonly [number, number, number];
  high: readonly [number, number, number];
}

export interface Beam {
  inner: number;
  outer: number;
  residual: number;
}

const NO_BEAM: [number, number, number] = [-1, 1, 1];

const slots = (value: number) =>
  Array.from({ length: ROOM_BOUNDS_SLOTS }, () => new Vector3().setScalar(value));

export const roomBoundsUniforms = {
  lampRoomLow: { value: slots(-FAR) },
  lampRoomHigh: { value: slots(FAR) },
  lampOpenLow: { value: slots(FAR) },
  lampOpenHigh: { value: slots(-FAR) },
  lampBeam: { value: slots(0).map((v) => v.set(...NO_BEAM)) },
};

export const beamCosines = (beam: Beam): [number, number, number] => [
  Math.cos(beam.outer),
  Math.cos(beam.inner),
  beam.residual,
];

export function beamShare(beam: Beam | undefined, down: number): number {
  if (!beam) return 1;
  const [outer, inner, residual] = beamCosines(beam);
  const t = Math.min(1, Math.max(0, (down - outer) / (inner - outer)));
  return residual + (1 - residual) * t * t * (3 - 2 * t);
}

function setBox(
  low: Vector3 | undefined,
  high: Vector3 | undefined,
  box: RoomBounds | undefined,
  none: number,
) {
  if (!low || !high) return;
  if (box) {
    low.set(...box.low);
    high.set(...box.high);
  } else {
    low.setScalar(-none);
    high.setScalar(none);
  }
}

export function setRoomBounds(slot: number, bounds: readonly RoomBounds[] | undefined): void {
  const u = roomBoundsUniforms;
  setBox(u.lampRoomLow.value[slot], u.lampRoomHigh.value[slot], bounds?.[0], FAR);
  setBox(u.lampOpenLow.value[slot], u.lampOpenHigh.value[slot], bounds?.[1], -FAR);
}

export function setLampBeam(slot: number, beam: Beam | undefined): void {
  const [outer, inner, residual] = beam ? beamCosines(beam) : NO_BEAM;
  roomBoundsUniforms.lampBeam.value[slot]?.set(outer, inner, residual);
}

export function clearRoomBounds(): void {
  for (let slot = 0; slot < ROOM_BOUNDS_SLOTS; slot += 1) {
    setRoomBounds(slot, undefined);
    setLampBeam(slot, undefined);
  }
}

const glsl = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

export const ROOM_BOUNDS_PARS = `
#define LAMP_ROOMS
#if NUM_POINT_LIGHTS > 0
uniform vec3 lampRoomLow[ NUM_POINT_LIGHTS ];
uniform vec3 lampRoomHigh[ NUM_POINT_LIGHTS ];
uniform vec3 lampOpenLow[ NUM_POINT_LIGHTS ];
uniform vec3 lampOpenHigh[ NUM_POINT_LIGHTS ];
uniform vec3 lampBeam[ NUM_POINT_LIGHTS ];
float lampBoxShare( vec3 world, vec3 low, vec3 high ) {
	vec3 beyond = max( low - world, 0.0 ) + max( world - high, 0.0 );
	return 1.0 - smoothstep( 0.0, ${glsl(ROOM_BOUNDS_FADE)}, max( max( beyond.x, beyond.y ), beyond.z ) );
}
float lampRoomShare( vec3 world, vec3 low, vec3 high, vec3 openLow, vec3 openHigh ) {
	return max( lampBoxShare( world, low, high ), lampBoxShare( world, openLow, openHigh ) );
}
float lampBeamShare( float down, vec3 beam ) {
	return mix( beam.z, 1.0, smoothstep( beam.x, beam.y, down ) );
}
#endif`;

const START = 'PointLight pointLight;';
const INFO = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
const WORLD = `
	#ifdef LAMP_ROOMS
	vec3 lampWorld = cameraPosition + geometryPosition * mat3( viewMatrix );
	#endif`;
const SHARE = `
		#ifdef LAMP_ROOMS
		directLight.color *= lampRoomShare( lampWorld, lampRoomLow[ i ], lampRoomHigh[ i ], lampOpenLow[ i ], lampOpenHigh[ i ] );
		directLight.color *= lampBeamShare( ( directLight.direction * mat3( viewMatrix ) ).y, lampBeam[ i ] );
		#endif`;

function once(text: string, anchor: string): void {
  const at = text.indexOf(anchor);
  if (at < 0 || text.indexOf(anchor, at + 1) >= 0)
    throw new Error(`three's lights_fragment_begin no longer holds one "${anchor}"`);
}

export function roomBoundsChunk(chunk: string): string {
  if (chunk.includes('lampRoomShare')) return chunk;
  once(chunk, START);
  once(chunk, INFO);
  return chunk.replace(START, () => START + WORLD).replace(INFO, () => INFO + SHARE);
}

type Shader = Pick<WebGLProgramParametersWithUniforms, 'uniforms' | 'fragmentShader'>;

export function patchRoomBounds(shader: Shader): void {
  ShaderChunk.lights_fragment_begin = roomBoundsChunk(ShaderChunk.lights_fragment_begin);
  Object.assign(shader.uniforms, roomBoundsUniforms);
  const include = '#include <common>';
  shader.fragmentShader = shader.fragmentShader.replace(
    include,
    () => `${include}\n${ROOM_BOUNDS_PARS}`,
  );
}
