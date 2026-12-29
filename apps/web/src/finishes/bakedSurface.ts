import {
  Vector2,
  Vector3,
  Vector4,
  type Data3DTexture,
  type DataTexture,
  type Texture,
} from 'three';
import { INTERIOR_SLOTS, MAP_REACH, MAP_TEXEL } from '../graphics/roomBounds';

export const ROOM_REFLECTION_SLOTS = 3;

const glsl = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

let baked = false;

export const bakedLampsOn = (): boolean => baked;

export function setBakedLamps(on: boolean): boolean {
  if (on === baked) return false;
  baked = on;
  return true;
}

const inBox = (min: string, max: string) =>
  `all( greaterThan( vReflectionWorld, ${min} - 0.05 ) ) && all( lessThan( vReflectionWorld, ${max} + 0.05 ) )`;

export const BAKED_DEFINE = '#define BAKED_LAMPS';

export const BAKED_PARS = `
#ifdef BAKED_LAMPS
uniform highp sampler3D bakeVolume;
uniform sampler2D bakeMap;
uniform vec3 bakeVolumeSize;
uniform vec2 bakeMapSize;
uniform vec4 bakeSlab[ ${INTERIOR_SLOTS} ];
uniform vec4 bakeTile[ ${INTERIOR_SLOTS} ];
uniform float bakeIntensity;
uniform vec3 bakeSky;
vec3 bakedAt( int i, vec3 world, vec3 n ) {
vec3 low = interiorMin[ i ];
vec3 high = interiorMax[ i ];
bool onFloor = n.y > 0.9 && abs( world.y - low.y ) < ${glsl(MAP_REACH)};
bool onCeiling = n.y < -0.9 && abs( world.y - high.y ) < ${glsl(MAP_REACH)};
if ( onFloor || onCeiling ) {
vec4 tile = bakeTile[ i ];
vec2 texel = clamp( ( world.xz - low.xz ) / ${glsl(MAP_TEXEL)} - 0.5, vec2( 0.0 ), tile.zw - 1.0 ) + 0.5 + tile.xy;
if ( onCeiling ) texel.x += tile.z;
vec4 mapped = texture( bakeMap, texel / bakeMapSize );
return mapped.rgb * bakeIntensity + mapped.a * bakeSky;
}
vec4 slab = bakeSlab[ i ];
vec3 node = clamp( ( world - low ) / ( high - low ) * ( slab.yzw - 1.0 ), vec3( 0.0 ), slab.yzw - 1.0 ) + 0.5;
node.y += slab.x;
vec3 quarter = vec3( bakeVolumeSize.x / 4.0, 0.0, 0.0 );
vec4 facing = vec4( 1.0, n );
vec3 light = vec3(
dot( texture( bakeVolume, node / bakeVolumeSize ), facing ),
dot( texture( bakeVolume, ( node + quarter ) / bakeVolumeSize ), facing ),
dot( texture( bakeVolume, ( node + 2.0 * quarter ) / bakeVolumeSize ), facing ) );
float sky = dot( texture( bakeVolume, ( node + 3.0 * quarter ) / bakeVolumeSize ), facing );
return max( light, vec3( 0.0 ) ) * bakeIntensity + max( sky, 0.0 ) * bakeSky;
}
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
uniform samplerCube roomReflection0;
uniform samplerCube roomReflection1;
uniform samplerCube roomReflection2;
uniform vec3 roomReflectionMin[ ${ROOM_REFLECTION_SLOTS} ];
uniform vec3 roomReflectionMax[ ${ROOM_REFLECTION_SLOTS} ];
uniform vec3 roomReflectionAt[ ${ROOM_REFLECTION_SLOTS} ];
uniform float roomReflectionLod[ ${ROOM_REFLECTION_SLOTS} ];
uniform int roomReflections;
bool inRoomReflection( int i ) {
return i < roomReflections && ${inBox('roomReflectionMin[ i ]', 'roomReflectionMax[ i ]')};
}
vec3 roomReflected( samplerCube map, int i, vec3 dir, float level ) {
if ( reflectionBox > 0.0 ) {
vec3 roomStep = dir + vec3( equal( dir, vec3( 0.0 ) ) ) * 1e-5;
vec3 roomWall = ( mix( roomReflectionMin[ i ], roomReflectionMax[ i ], step( 0.0, roomStep ) ) - vReflectionWorld ) / roomStep;
float roomReach = max( min( min( roomWall.x, roomWall.y ), roomWall.z ), 0.0 );
dir = vReflectionWorld + dir * roomReach - roomReflectionAt[ i ];
}
return textureLod( map, dir, roomReflectionLod[ i ] * level ).rgb * reflectionIntensity;
}
#endif
#endif`;

export const BAKED = `
#if defined( BAKED_LAMPS ) && defined( RE_IndirectDiffuse )
{
vec3 bakeNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
vec3 bakeLight = vec3( 0.0 );
bool bakeInside = false;
for ( int i = 0; i < ${INTERIOR_SLOTS}; i ++ ) {
if ( i >= interiorRooms ) break;
if ( ${inBox('interiorMin[ i ]', 'interiorMax[ i ]')} ) {
bakeLight = bakedAt( i, vReflectionWorld, bakeNormal );
bakeInside = true;
break;
}
}
#if NUM_POINT_LIGHTS > 0 && defined( LAMP_ROOMS )
if ( bakeInside ) {
vec3 bakeWorld = cameraPosition + geometryPosition * mat3( viewMatrix );
IncidentLight bakeDirect;
for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
getPointLightInfo( pointLights[ i ], geometryPosition, bakeDirect );
float bakeShare = lampRoomShare( bakeWorld, lampRoomLow[ i ], lampRoomHigh[ i ], lampOpenLow[ i ], lampOpenHigh[ i ] );
bakeShare *= lampBeamShare( ( bakeDirect.direction * mat3( viewMatrix ) ).y, lampBeam[ i ] );
bakeLight -= saturate( dot( geometryNormal, bakeDirect.direction ) ) * bakeDirect.color * bakeShare;
}
}
#endif
irradiance += max( bakeLight, vec3( 0.0 ) );
}
#endif`;

export const BAKED_REFLECTION = `
#if defined( BAKED_LAMPS ) && defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && defined( ENVMAP_TYPE_PMREM )
if ( roomReflections > 0 ) {
vec3 roomDir = normalize( mix( reflect( - geometryViewDir, geometryNormal ), geometryNormal, pow4( material.roughness ) ) );
roomDir = transformDirectionByInverseViewMatrix( roomDir, viewMatrix );
float roomRough = clamp( material.roughness, 0.0, 1.0 );
float roomLevel = roomRough * ( 2.0 - roomRough );
if ( inRoomReflection( 0 ) ) radiance = roomReflected( roomReflection0, 0, roomDir, roomLevel );
else if ( inRoomReflection( 1 ) ) radiance = roomReflected( roomReflection1, 1, roomDir, roomLevel );
else if ( inRoomReflection( 2 ) ) radiance = roomReflected( roomReflection2, 2, roomDir, roomLevel );
}
#endif`;

export interface BakeUniforms {
  bakeVolume: { value: Data3DTexture | null };
  bakeMap: { value: DataTexture | null };
  bakeVolumeSize: { value: Vector3 };
  bakeMapSize: { value: Vector2 };
  bakeSlab: { value: Vector4[] };
  bakeTile: { value: Vector4[] };
  bakeIntensity: { value: number };
  bakeSky: { value: Vector3 };
}

const slots = (make: () => Vector3) => Array.from({ length: ROOM_REFLECTION_SLOTS }, make);

export interface RoomCubeUniforms {
  roomReflection0: { value: Texture | null };
  roomReflection1: { value: Texture | null };
  roomReflection2: { value: Texture | null };
  roomReflectionMin: { value: Vector3[] };
  roomReflectionMax: { value: Vector3[] };
  roomReflectionAt: { value: Vector3[] };
  roomReflectionLod: { value: number[] };
  roomReflections: { value: number };
}

export const roomCubeUniforms: RoomCubeUniforms = {
  roomReflection0: { value: null },
  roomReflection1: { value: null },
  roomReflection2: { value: null },
  roomReflectionMin: { value: slots(() => new Vector3()) },
  roomReflectionMax: { value: slots(() => new Vector3()) },
  roomReflectionAt: { value: slots(() => new Vector3()) },
  roomReflectionLod: { value: Array.from({ length: ROOM_REFLECTION_SLOTS }, () => 0) },
  roomReflections: { value: 0 },
};

const quads = () => Array.from({ length: INTERIOR_SLOTS }, () => new Vector4(0, 2, 2, 2));

export const bakeUniforms: BakeUniforms = {
  bakeVolume: { value: null },
  bakeMap: { value: null },
  bakeVolumeSize: { value: new Vector3(1, 1, 1) },
  bakeMapSize: { value: new Vector2(1, 1) },
  bakeSlab: { value: quads() },
  bakeTile: { value: quads() },
  bakeIntensity: { value: 0 },
  bakeSky: { value: new Vector3() },
};
